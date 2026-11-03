import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { loadImage } from './color'

export interface Point2 {
  x: number
  y: number
}

export const ALPHA_SOLID_THRESHOLD = 24

/** Longest-side sample resolution for silhouette masks. */
export function silhouetteSampleSize(widthMm: number, heightMm: number): {
  gridW: number
  gridH: number
} {
  const longest = Math.max(widthMm, heightMm, 0.001)
  const target = Math.max(48, Math.min(256, Math.round(longest * 16)))
  if (widthMm >= heightMm) {
    return {
      gridW: target,
      gridH: Math.max(8, Math.round(target * (heightMm / longest))),
    }
  }
  return {
    gridW: Math.max(8, Math.round(target * (widthMm / longest))),
    gridH: target,
  }
}

/** Alpha channel → solid mask (1 = keep, 0 = empty). Row-major, top-left origin. */
export function maskFromRgba(
  data: ArrayLike<number>,
  pixelCount: number,
  threshold = ALPHA_SOLID_THRESHOLD,
): Uint8Array {
  const mask = new Uint8Array(pixelCount)
  for (let i = 0; i < pixelCount; i++) {
    mask[i] = data[i * 4 + 3] >= threshold ? 1 : 0
  }
  return mask
}

/** Build a mask where `indices[i] === region` (and not transparent). */
export function maskFromIndices(indices: ArrayLike<number>, region: number): Uint8Array {
  const mask = new Uint8Array(indices.length)
  for (let i = 0; i < indices.length; i++) {
    mask[i] = indices[i] === region ? 1 : 0
  }
  return mask
}

function pointKey(p: Point2, quant = 1): string {
  // Pixel-boundary vertices are on the integer grid.
  return `${Math.round(p.x * quant)},${Math.round(p.y * quant)}`
}

function isSolid(mask: Uint8Array, w: number, h: number, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= w || y >= h) return false
  return mask[y * w + x] === 1
}

/**
 * Extract closed contours in pixel space (x right, y down) from a binary mask.
 * Solid pixels are unit squares; shared edges with empty/outside become boundary.
 * Chaikin smoothing later rounds the stair-steps into printable curves.
 */
export function contoursFromMask(mask: Uint8Array, w: number, h: number): Point2[][] {
  if (w < 1 || h < 1) return []

  // Directed edges along the solid boundary (CCW around solid → positive area with y-down becomes CW in y-down space; we fix winding later in local space).
  const outs = new Map<string, Point2[]>()
  const addEdge = (ax: number, ay: number, bx: number, by: number) => {
    const a = { x: ax, y: ay }
    const k = pointKey(a)
    const list = outs.get(k) ?? []
    list.push({ x: bx, y: by })
    outs.set(k, list)
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isSolid(mask, w, h, x, y)) continue
      // Top edge (toward -y): left→right if empty above
      if (!isSolid(mask, w, h, x, y - 1)) addEdge(x, y, x + 1, y)
      // Right edge: top→bottom if empty right
      if (!isSolid(mask, w, h, x + 1, y)) addEdge(x + 1, y, x + 1, y + 1)
      // Bottom edge: right→left if empty below
      if (!isSolid(mask, w, h, x, y + 1)) addEdge(x + 1, y + 1, x, y + 1)
      // Left edge: bottom→top if empty left
      if (!isSolid(mask, w, h, x - 1, y)) addEdge(x, y + 1, x, y)
    }
  }

  if (outs.size === 0) return []

  const used = new Set<string>()
  const dirKey = (a: Point2, b: Point2) => `${pointKey(a)}>${pointKey(b)}`

  const contours: Point2[][] = []
  for (const [startKey, startNexts] of outs) {
    for (const first of startNexts) {
      const start = {
        x: Number(startKey.split(',')[0]),
        y: Number(startKey.split(',')[1]),
      }
      if (used.has(dirKey(start, first))) continue

      const ring: Point2[] = [start]
      let curr = start
      let next = first
      let guard = w * h * 8
      while (guard-- > 0) {
        used.add(dirKey(curr, next))
        ring.push(next)
        if (pointKey(next) === pointKey(start)) break
        const options = outs.get(pointKey(next)) ?? []
        // Prefer the turn that continues the boundary (exactly one unused out for a clean manifold).
        let chosen: Point2 | null = null
        for (const cand of options) {
          if (!used.has(dirKey(next, cand))) {
            chosen = cand
            break
          }
        }
        if (!chosen) break
        curr = next
        next = chosen
      }

      if (ring.length >= 4) contours.push(ring)
    }
  }

  return contours
}

export function signedArea(points: Point2[]): number {
  let a = 0
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    const q = points[(i + 1) % points.length]
    a += p.x * q.y - q.x * p.y
  }
  return a / 2
}

/** Ramer–Douglas–Peucker simplification in-place style (returns new array). */
export function simplifyRdp(points: Point2[], epsilon: number): Point2[] {
  if (points.length < 3) return points.slice()
  // Drop duplicate closing vertex for processing
  const closed =
    pointKey(points[0]) === pointKey(points[points.length - 1])
      ? points.slice(0, -1)
      : points.slice()
  if (closed.length < 3) return points.slice()

  const sq = (p: Point2, a: Point2, b: Point2) => {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len2 = dx * dx + dy * dy
    if (len2 < 1e-12) {
      const ex = p.x - a.x
      const ey = p.y - a.y
      return ex * ex + ey * ey
    }
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2
    t = Math.max(0, Math.min(1, t))
    const px = a.x + t * dx - p.x
    const py = a.y + t * dy - p.y
    return px * px + py * py
  }

  const keep = new Uint8Array(closed.length)
  keep[0] = 1
  keep[closed.length - 1] = 1
  const stack: Array<[number, number]> = [[0, closed.length - 1]]
  const eps2 = epsilon * epsilon
  while (stack.length) {
    const [start, end] = stack.pop()!
    let maxD = 0
    let maxI = -1
    for (let i = start + 1; i < end; i++) {
      const d = sq(closed[i], closed[start], closed[end])
      if (d > maxD) {
        maxD = d
        maxI = i
      }
    }
    if (maxD > eps2 && maxI >= 0) {
      keep[maxI] = 1
      stack.push([start, maxI], [maxI, end])
    }
  }
  const out: Point2[] = []
  for (let i = 0; i < closed.length; i++) if (keep[i]) out.push(closed[i])
  if (out.length && pointKey(out[0]) !== pointKey(out[out.length - 1])) {
    out.push({ ...out[0] })
  }
  return out
}

/** One Chaikin corner-cutting pass (open or closed ring). */
export function chaikinSmooth(points: Point2[], closed = true): Point2[] {
  const pts =
    closed && pointKey(points[0]) === pointKey(points[points.length - 1])
      ? points.slice(0, -1)
      : points.slice()
  if (pts.length < 3) return points.slice()
  const out: Point2[] = []
  const n = pts.length
  const lim = closed ? n : n - 1
  for (let i = 0; i < lim; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % n]
    out.push(
      { x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y },
      { x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y },
    )
  }
  if (!closed) {
    out.unshift(pts[0])
    out.push(pts[n - 1])
  } else if (out.length) {
    out.push({ ...out[0] })
  }
  return out
}

function pointInPoly(p: Point2, ring: Point2[]): boolean {
  // Ray cast; ring may be closed
  const pts =
    pointKey(ring[0]) === pointKey(ring[ring.length - 1]) ? ring.slice(0, -1) : ring
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x
    const yi = pts[i].y
    const xj = pts[j].x
    const yj = pts[j].y
    const denom = yj - yi
    const hit =
      yi > p.y !== yj > p.y &&
      denom !== 0 &&
      p.x < ((xj - xi) * (p.y - yi)) / denom + xi
    if (hit) inside = !inside
  }
  return inside
}

function ringCentroid(ring: Point2[]): Point2 {
  const pts =
    pointKey(ring[0]) === pointKey(ring[ring.length - 1]) ? ring.slice(0, -1) : ring
  let x = 0
  let y = 0
  for (const p of pts) {
    x += p.x
    y += p.y
  }
  const n = Math.max(1, pts.length)
  return { x: x / n, y: y / n }
}

/** Map pixel-space point (y down) → sticker local mm (y up, centered). */
export function pixelToLocal(
  p: Point2,
  gridW: number,
  gridH: number,
  widthMm: number,
  heightMm: number,
): Point2 {
  return {
    x: (p.x / gridW - 0.5) * widthMm,
    y: (0.5 - p.y / gridH) * heightMm,
  }
}

function ensureWinding(points: Point2[], wantCcw: boolean): Point2[] {
  const area = signedArea(points)
  const isCcw = area > 0
  if (isCcw === wantCcw) return points
  return points.slice().reverse()
}

export interface ContourStyle {
  /** RDP epsilon in sticker mm. Default ~0.04. */
  simplifyMm?: number
  /** Chaikin passes for rounded outlines (0 keeps stair-steps). */
  smoothPasses?: number
}

/**
 * Nest contour rings into THREE.Shape list (outers + holes).
 * Input contours are in sticker-local mm coordinates.
 */
export function shapesFromLocalContours(
  contours: Point2[][],
  style: ContourStyle = {},
): THREE.Shape[] {
  if (contours.length === 0) return []

  const simplifyMm = style.simplifyMm ?? 0.04
  const smoothPasses = style.smoothPasses ?? 2

  const rings = contours
    .map((c) => {
      let pts = simplifyRdp(c, simplifyMm)
      for (let i = 0; i < smoothPasses; i++) pts = chaikinSmooth(pts, true)
      if (smoothPasses > 0) pts = simplifyRdp(pts, simplifyMm * 0.75)
      return pts
    })
    .filter((c) => c.length >= 4 && Math.abs(signedArea(c)) > 1e-6)
    .map((c) => ({
      points: c,
      absArea: Math.abs(signedArea(c)),
    }))
    .sort((a, b) => b.absArea - a.absArea)

  if (rings.length === 0) return []

  const parent = new Array(rings.length).fill(-1)
  for (let i = 0; i < rings.length; i++) {
    const c = ringCentroid(rings[i].points)
    let best = -1
    let bestArea = Infinity
    for (let j = 0; j < rings.length; j++) {
      if (i === j) continue
      if (rings[j].absArea <= rings[i].absArea) continue
      if (!pointInPoly(c, rings[j].points)) continue
      if (rings[j].absArea < bestArea) {
        bestArea = rings[j].absArea
        best = j
      }
    }
    parent[i] = best
  }

  // Odd depth from outermost → hole; even → outer
  const depthOf = (i: number): number => {
    let d = 0
    let p = parent[i]
    const seen = new Set<number>()
    while (p >= 0 && !seen.has(p)) {
      seen.add(p)
      d++
      p = parent[p]
    }
    return d
  }

  const shapes: THREE.Shape[] = []
  const shapeIndexByRing = new Map<number, number>()

  for (let i = 0; i < rings.length; i++) {
    if (depthOf(i) % 2 !== 0) continue
    const outer = ensureWinding(rings[i].points, true)
    const shape = new THREE.Shape(outer.map((p) => new THREE.Vector2(p.x, p.y)))
    shapeIndexByRing.set(i, shapes.length)
    shapes.push(shape)
  }

  for (let i = 0; i < rings.length; i++) {
    if (depthOf(i) % 2 === 0) continue
    const p = parent[i]
    if (p < 0) continue
    const si = shapeIndexByRing.get(p)
    if (si === undefined) continue
    const hole = ensureWinding(rings[i].points, false)
    shapes[si].holes.push(new THREE.Path(hole.map((pt) => new THREE.Vector2(pt.x, pt.y))))
  }

  return shapes
}

/** Extrude shapes along +Z; center the slab so mid-plane sits at zCenter. */
export function extrudeShapes(
  shapes: THREE.Shape[],
  depthMm: number,
  zCenter: number,
): THREE.BufferGeometry | null {
  if (shapes.length === 0) return null
  const depth = Math.max(0.05, depthMm)
  const geoms: THREE.BufferGeometry[] = []
  for (const shape of shapes) {
    const g = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: false,
      curveSegments: 1,
    })
    // ExtrudeGeometry spans z=0..depth; shift so center is zCenter
    g.translate(0, 0, zCenter - depth / 2)
    geoms.push(g)
  }
  if (geoms.length === 1) return geoms[0]
  const merged = mergeGeometries(geoms, false)
  for (const g of geoms) g.dispose()
  return merged
}

function localContoursFromMask(
  mask: Uint8Array,
  gridW: number,
  gridH: number,
  widthMm: number,
  heightMm: number,
): Point2[][] {
  return contoursFromMask(mask, gridW, gridH).map((ring) =>
    ring.map((p) => pixelToLocal(p, gridW, gridH, widthMm, heightMm)),
  )
}

export function geometryFromMask(
  mask: Uint8Array,
  gridW: number,
  gridH: number,
  widthMm: number,
  heightMm: number,
  depthMm: number,
  zCenter: number,
  style: ContourStyle = {},
): THREE.BufferGeometry | null {
  const local = localContoursFromMask(mask, gridW, gridH, widthMm, heightMm)
  const pixelMm = Math.max(widthMm / gridW, heightMm / gridH)
  const shapes = shapesFromLocalContours(local, {
    simplifyMm: style.simplifyMm ?? Math.max(0.02, pixelMm * 0.55),
    smoothPasses: style.smoothPasses,
  })
  return extrudeShapes(shapes, depthMm, zCenter)
}

async function sampleImageRgba(
  imageDataUrl: string,
  gridW: number,
  gridH: number,
): Promise<ImageData> {
  const img = await loadImage(imageDataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = gridW
  canvas.height = gridH
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(img, 0, 0, gridW, gridH)
  return ctx.getImageData(0, 0, gridW, gridH)
}

/** Extrude opaque alpha regions of an image into a sticker-local slab. */
export async function extrudeAlphaSilhouette(
  imageDataUrl: string,
  widthMm: number,
  heightMm: number,
  depthMm: number,
  zCenter: number,
): Promise<THREE.BufferGeometry | null> {
  const { gridW, gridH } = silhouetteSampleSize(widthMm, heightMm)
  const imageData = await sampleImageRgba(imageDataUrl, gridW, gridH)
  const mask = maskFromRgba(imageData.data, gridW * gridH)
  if (!mask.some((v) => v)) return null
  return geometryFromMask(mask, gridW, gridH, widthMm, heightMm, depthMm, zCenter)
}

/**
 * Extrude each palette-index region into its own geometry (smooth outlines, holes OK).
 * `indices` uses -1 for transparent.
 */
export function geometriesFromIndexGrid(
  indices: ArrayLike<number>,
  gridW: number,
  gridH: number,
  widthMm: number,
  heightMm: number,
  depthMm: number,
  zCenter: number,
  style: ContourStyle = {},
): Map<number, THREE.BufferGeometry> {
  const present = new Set<number>()
  for (let i = 0; i < indices.length; i++) {
    if (indices[i] >= 0) present.add(indices[i])
  }
  const result = new Map<number, THREE.BufferGeometry>()
  // Default: no Chaikin between color regions — keeps neighboring mixes flush.
  const regionStyle: ContourStyle = { smoothPasses: 0, ...style }
  for (const region of present) {
    const mask = maskFromIndices(indices, region)
    const geo = geometryFromMask(
      mask,
      gridW,
      gridH,
      widthMm,
      heightMm,
      depthMm,
      zCenter,
      regionStyle,
    )
    if (geo) result.set(region, geo)
  }
  return result
}
