/**
 * Sticker preview via geometry-central's discrete logarithmic map (WASM).
 *
 * Pipeline:
 *   1. Weld STL verts
 *   2. Extract a local manifold face neighborhood around a face/vertex seed
 *   3. AffineLocal → AffineAdaptive → VectorHeat log map
 *   4. Rotate chart into the sticker frame and paint source triangles
 *      gated by geodesic UV radius (soft wrap), not planar punch depth
 *
 * Returns null when the local patch is not manifold / WASM fails —
 * callers then fall back to the BVH projection field.
 */
import * as THREE from 'three'
import type { Sticker } from '../types'
import {
  barycentricInWeldedFace,
  closestWeldedVertex,
  weldTriangleMesh,
  type WeldedMesh,
} from './meshWeld'
import {
  euclideanFaceBall,
  geodesicFaceBall,
  isManifoldWithBoundary,
  logmapRadiusForSticker,
  peelToManifold,
  preferFaceSeed,
  type LogmapSubmesh,
} from './logmapNeighborhood'
import {
  computeLogMapXY,
  logmapCoverage,
  LOGMAP_AFFINE_ADAPTIVE,
  LOGMAP_AFFINE_LOCAL,
  LOGMAP_VECTOR_HEAT,
  type LogmapStrategy,
} from './logmapWasm'
import {
  ensureBoundsTree,
  measureProjectorHalfDepth,
  projectionFrame,
  stickerWrapDeg,
  type ProjectedHit,
  type ProjectionField,
  type ProjectionFrame,
  type ProjectionTarget,
} from './stickerProjection'

const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _c = new THREE.Vector3()
const _ab = new THREE.Vector3()
const _ac = new THREE.Vector3()
const _n = new THREE.Vector3()
const _closest = {
  point: new THREE.Vector3(),
  distance: 0,
  faceIndex: 0,
}

const weldCache = new WeakMap<THREE.BufferGeometry, WeldedMesh>()

function weldedFor(geometry: THREE.BufferGeometry): WeldedMesh {
  let w = weldCache.get(geometry)
  if (!w) {
    w = weldTriangleMesh(geometry)
    weldCache.set(geometry, w)
  }
  return w
}

function tryPeel(
  welded: WeldedMesh,
  sub: LogmapSubmesh | null,
  seedVert: number,
  seedFaceWelded: number,
  seedBary: [number, number, number],
): LogmapSubmesh | null {
  if (!sub) return null
  if (isManifoldWithBoundary(sub) && sub.nFaces >= 8) return sub
  // Recover welded face list from submesh via keep-map reverse is awkward —
  // re-run geodesic at same radius then peel.
  const kept: number[] = []
  for (let wi = 0; wi < welded.nFaces; wi++) {
    const a = welded.faces[wi * 3]
    const b = welded.faces[wi * 3 + 1]
    const c = welded.faces[wi * 3 + 2]
    if (sub.keep[a] >= 0 && sub.keep[b] >= 0 && sub.keep[c] >= 0) kept.push(wi)
  }
  return peelToManifold(welded, kept, seedVert, seedFaceWelded, seedBary)
}

function pickNeighborhood(
  welded: WeldedMesh,
  seed: number,
  radius: number,
  seedFaceWelded = -1,
  seedBary: [number, number, number] = [1, 0, 0],
): LogmapSubmesh | null {
  const geo = geodesicFaceBall(welded, seed, radius, seedFaceWelded, seedBary)
  const geoOk = tryPeel(welded, geo, seed, seedFaceWelded, seedBary)
  if (geoOk) return geoOk

  const euc = euclideanFaceBall(welded, seed, radius, seedFaceWelded, seedBary)
  const eucOk = tryPeel(welded, euc, seed, seedFaceWelded, seedBary)
  if (eucOk) return eucOk

  // Shrink until manifold — hollow shells often pinch past doorways.
  // Also shrink oversized patches so WASM SparseLU stays in-bounds (~500 verts).
  const MAX_VERTS = 480
  for (const scale of [0.9, 0.75, 0.6, 0.45, 0.35]) {
    const r = radius * scale
    const g2 = geodesicFaceBall(welded, seed, r, seedFaceWelded, seedBary)
    const g2ok = tryPeel(welded, g2, seed, seedFaceWelded, seedBary)
    if (g2ok && g2ok.nVerts <= MAX_VERTS) return g2ok
    const e2 = euclideanFaceBall(welded, seed, r, seedFaceWelded, seedBary)
    const e2ok = tryPeel(welded, e2, seed, seedFaceWelded, seedBary)
    if (e2ok && e2ok.nVerts <= MAX_VERTS) return e2ok
  }
  // Last resort: accept a raw face-ball even if peel failed — solveLogmap /
  // Decal fallbacks may still recover. (geoOk/eucOk already returned above.)
  return geo && geo.nFaces >= 8 ? geo : euc
}

/**
 * Align arbitrary log-map axes to the sticker frame with a 2D Procrustes
 * rotation (and optional reflection) fit on near-seed, near-plane vertices.
 */
export function alignLogmapToFrame(
  xy: Float64Array,
  sub: LogmapSubmesh,
  frame: ProjectionFrame,
): { cos: number; sin: number; flip: number } {
  const { positions, nVerts, seed } = sub
  const sx = positions[seed * 3]
  const sy = positions[seed * 3 + 1]
  const sz = positions[seed * 3 + 2]

  // Covariance between logmap (lx,ly) and planar (px,py).
  let a = 0
  let b = 0
  let c = 0
  let d = 0
  let n = 0
  const maxR = Math.max(frame.width, frame.height) * 0.55
  const minR = Math.max(frame.width, frame.height) * 0.05
  // Prefer near-surface verts so deep groove walls don't bias the chart.
  const depthBand = Math.max(frame.width, frame.height) * 0.35

  for (let i = 0; i < nVerts; i++) {
    const lx = xy[i * 2]
    const ly = xy[i * 2 + 1]
    if (!Number.isFinite(lx) || !Number.isFinite(ly)) continue
    const lr = Math.hypot(lx, ly)
    if (lr < minR || lr > maxR) continue
    const dx = positions[i * 3] - sx
    const dy = positions[i * 3 + 1] - sy
    const dz = positions[i * 3 + 2] - sz
    const depth = -(
      (positions[i * 3] - frame.origin.x) * frame.z.x +
      (positions[i * 3 + 1] - frame.origin.y) * frame.z.y +
      (positions[i * 3 + 2] - frame.origin.z) * frame.z.z
    )
    if (Math.abs(depth) > depthBand) continue
    const px = dx * frame.x.x + dy * frame.x.y + dz * frame.x.z
    const py = dx * frame.y.x + dy * frame.y.y + dz * frame.y.z
    a += lx * px
    b += lx * py
    c += ly * px
    d += ly * py
    n++
  }

  // Retry without depth band when the near-plane ring is too sparse.
  if (n < 3) {
    a = b = c = d = n = 0
    for (let i = 0; i < nVerts; i++) {
      const lx = xy[i * 2]
      const ly = xy[i * 2 + 1]
      if (!Number.isFinite(lx) || !Number.isFinite(ly)) continue
      const lr = Math.hypot(lx, ly)
      if (lr < minR || lr > maxR) continue
      const dx = positions[i * 3] - sx
      const dy = positions[i * 3 + 1] - sy
      const dz = positions[i * 3 + 2] - sz
      const px = dx * frame.x.x + dy * frame.x.y + dz * frame.x.z
      const py = dx * frame.y.x + dy * frame.y.y + dz * frame.y.z
      a += lx * px
      b += lx * py
      c += ly * px
      d += ly * py
      n++
    }
  }

  if (n < 3) {
    return { cos: 1, sin: 0, flip: 1 }
  }

  // Polar decomposition of 2x2 M = [[a,b],[c,d]] ≈ R S.
  const det = a * d - b * c
  const flip = det < 0 ? -1 : 1
  const aa = a
  const bb = b
  const cc = flip * c
  const dd = flip * d
  const x = aa + dd
  const y = cc - bb
  const len = Math.hypot(x, y)
  if (len < 1e-12) return { cos: 1, sin: 0, flip: 1 }
  return { cos: x / len, sin: y / len, flip }
}

function logmapToStickerUV(
  lx: number,
  ly: number,
  align: { cos: number; sin: number; flip: number },
  frame: ProjectionFrame,
): { u: number; v: number } {
  const x = align.cos * lx + align.sin * ly
  const y = align.flip * (-align.sin * lx + align.cos * ly)
  return {
    u: x / frame.width + 0.5,
    v: 0.5 - y / frame.height,
  }
}

export type LogmapSeedInfo = {
  seedVert: number
  seedFaceWelded: number
  seedBary: [number, number, number]
}

function seedForSticker(
  geometry: THREE.BufferGeometry,
  welded: WeldedMesh,
  frame: ProjectionFrame,
): LogmapSeedInfo {
  const bvh = ensureBoundsTree(geometry)
  const snap = bvh.closestPointToPoint(frame.origin, _closest, 0, 12)
  const point = snap?.point ?? frame.origin
  const seedVert = closestWeldedVertex(welded, point)
  let seedFaceWelded = -1
  let seedBary: [number, number, number] = [1, 0, 0]
  let seed = seedVert
  if (snap && Number.isFinite(snap.faceIndex)) {
    const wfi = welded.origToWeldedFace[snap.faceIndex] ?? -1
    if (wfi >= 0) {
      seedFaceWelded = wfi
      seedBary = barycentricInWeldedFace(welded, wfi, point)
      // Dominant corner as vertex fallback / Procrustes origin.
      let best = 0
      if (seedBary[1] > seedBary[best]) best = 1
      if (seedBary[2] > seedBary[best]) best = 2
      seed = welded.faces[wfi * 3 + best]
    }
  }
  return { seedVert: seed, seedFaceWelded, seedBary }
}

async function solveLogmap(
  sub: LogmapSubmesh,
  radius: number,
): Promise<{ xy: Float64Array; strategy: LogmapStrategy } | null> {
  const useFace = preferFaceSeed(sub.nVerts) && sub.seedFace >= 0
  const strategies: LogmapStrategy[] =
    sub.nVerts > 400
      ? [LOGMAP_AFFINE_LOCAL]
      : [LOGMAP_AFFINE_LOCAL, LOGMAP_AFFINE_ADAPTIVE, LOGMAP_VECTOR_HEAT]
  const seed = {
    seedVertex: sub.seed,
    seedFace: useFace ? sub.seedFace : -1,
    seedBary: sub.seedBary,
  }
  let best: { xy: Float64Array; strategy: LogmapStrategy; cov: number } | null =
    null
  for (const strategy of strategies) {
    // Adaptive / VectorHeat are heavier — skip face blend (3×) for them.
    const attemptSeed =
      strategy === LOGMAP_AFFINE_LOCAL
        ? seed
        : { ...seed, seedFace: -1 as number }
    let result
    try {
      result = await computeLogMapXY(
        sub.positions,
        sub.faces,
        sub.nVerts,
        sub.nFaces,
        { ...attemptSeed, strategy },
      )
    } catch {
      continue
    }
    if (!result.ok) {
      // OOB / abort — further strategies on this patch are unlikely to help.
      if (result.error?.includes('memory access')) break
      continue
    }
    const cov = logmapCoverage(result.xy, radius * 1.05)
    if (!best || cov > best.cov) {
      best = { xy: result.xy, strategy, cov }
    }
    // Good enough — don't spend Adaptive / VectorHeat when Local covers.
    if (cov >= 0.55 && strategy === LOGMAP_AFFINE_LOCAL) break
    if (cov >= 0.45) break
  }
  return best
}

/** Shared chart used by preview paint and export field fills. */
export type LogmapChart = {
  welded: WeldedMesh
  sub: LogmapSubmesh
  xy: Float64Array
  align: { cos: number; sin: number; flip: number }
  frame: ProjectionFrame
  /** Per welded-global sticker UV (NaN outside chart). */
  globalUV: Float32Array
  strategy: LogmapStrategy
}

/**
 * Compute an aligned log-map UV chart for a sticker placement.
 */
export async function computeLogmapChart(
  baseGeometry: THREE.BufferGeometry,
  sticker: ProjectionTarget & Pick<Sticker, 'width' | 'height'>,
): Promise<LogmapChart | null> {
  const frame = projectionFrame(sticker)
  // BVH may install an index buffer — weld MUST see the same indexing that
  // closestPointToPoint faceIndex refers to, or seeds jump to the wrong side.
  ensureBoundsTree(baseGeometry)
  const welded = weldedFor(baseGeometry)
  const { seedVert, seedFaceWelded, seedBary } = seedForSticker(
    baseGeometry,
    welded,
    frame,
  )
  const radius = logmapRadiusForSticker(sticker.width, sticker.height)
  const sub = pickNeighborhood(
    welded,
    seedVert,
    radius,
    seedFaceWelded,
    seedBary,
  )
  if (!sub || !isManifoldWithBoundary(sub)) return null

  const solved = await solveLogmap(sub, radius)
  if (!solved) return null

  const align = alignLogmapToFrame(solved.xy, sub, frame)
  const globalUV = new Float32Array(welded.nVerts * 2)
  globalUV.fill(Number.NaN)
  for (let i = 0; i < welded.nVerts; i++) {
    const k = sub.keep[i]
    if (k < 0) continue
    const lx = solved.xy[k * 2]
    const ly = solved.xy[k * 2 + 1]
    if (!Number.isFinite(lx) || !Number.isFinite(ly)) continue
    const { u, v } = logmapToStickerUV(lx, ly, align, frame)
    globalUV[i * 2] = u
    globalUV[i * 2 + 1] = v
  }

  return {
    welded,
    sub,
    xy: solved.xy,
    align,
    frame,
    globalUV,
    strategy: solved.strategy,
  }
}

/**
 * Build a flush preview patch: original source triangles with log-map UVs.
 */
export async function buildLogmapPreviewGeometry(
  baseGeometry: THREE.BufferGeometry,
  sticker: ProjectionTarget &
    Pick<Sticker, 'width' | 'height' | 'rotation' | 'wrapDeg'>,
  options?: { extraOffsetMm?: number },
): Promise<THREE.BufferGeometry | null> {
  const chart = await computeLogmapChart(baseGeometry, sticker)
  if (!chart) return null

  const lift = Math.max(0, options?.extraOffsetMm ?? 0)
  const wrapDeg = stickerWrapDeg(sticker)
  const measured = measureProjectorHalfDepth(
    ensureBoundsTree(baseGeometry),
    chart.frame,
    wrapDeg,
  )
  // Prefer UV-only (geodesic sticker gate + backface reject). Strict facing
  // cull leaves ridge shards and empty sulci — the “swiss cheese” look.
  // Fall back to looser planar depth only if UV-only somehow yields nothing.
  for (const mode of ['uvOnly', 'loose', 'strict'] as const) {
    const painted = paintLogmapChart(baseGeometry, chart, {
      lift,
      wrapDeg,
      measured,
      mode,
    })
    if (painted) return painted
  }
  return null
}

function paintLogmapChart(
  baseGeometry: THREE.BufferGeometry,
  chart: LogmapChart,
  opts: {
    lift: number
    wrapDeg: number
    measured: { maxSurfaceDepth: number }
    mode: 'strict' | 'loose' | 'uvOnly'
  },
): THREE.BufferGeometry | null {
  const { welded, globalUV, frame } = chart
  const posAttr = baseGeometry.getAttribute('position')
  const index = baseGeometry.getIndex()
  const nOrig = posAttr.count
  const triCount = index ? index.count / 3 : Math.floor(nOrig / 3)
  const loose = opts.mode !== 'strict'
  const uvOnly = opts.mode === 'uvOnly'
  const pad = uvOnly ? 0.1 : loose ? 0.08 : 0.04
  const minDot = Math.cos((Math.min(opts.wrapDeg, 170) * Math.PI) / 180)
  const ridge = Math.max(
    0.8,
    opts.measured.maxSurfaceDepth * (loose ? 0.45 : 0.2) + 0.5,
  )
  const depthLimit = Math.max(
    4,
    opts.measured.maxSurfaceDepth * (loose ? 2.8 : 1.85) + 2,
  )
  // geoLimit must follow the chart radius, not the full sticker half-diag —
  // large stickers only solve a ~22mm neighborhood; gating by sticker size
  // would keep every chart tri or none.
  const chartRadius = Math.max(
    6,
    Math.min(
      Math.hypot(frame.width * 0.5, frame.height * 0.5) * 1.15,
      24,
    ),
  )
  const geoLimit = chartRadius * (uvOnly ? 1.4 : loose ? 1.25 : 1.1)

  const positions: number[] = []
  const uvs: number[] = []
  const normals: number[] = []

  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
    const r0 = welded.rep[i0]
    const r1 = welded.rep[i1]
    const r2 = welded.rep[i2]
    const u0 = globalUV[r0 * 2]
    const v0 = globalUV[r0 * 2 + 1]
    const u1 = globalUV[r1 * 2]
    const v1 = globalUV[r1 * 2 + 1]
    const u2 = globalUV[r2 * 2]
    const v2 = globalUV[r2 * 2 + 1]
    if (
      !Number.isFinite(u0) ||
      !Number.isFinite(u1) ||
      !Number.isFinite(u2) ||
      !Number.isFinite(v0) ||
      !Number.isFinite(v1) ||
      !Number.isFinite(v2)
    ) {
      continue
    }
    const inside = (u: number, v: number) =>
      u >= -pad && u <= 1 + pad && v >= -pad && v <= 1 + pad
    if (!inside(u0, v0) && !inside(u1, v1) && !inside(u2, v2)) {
      const cu = (u0 + u1 + u2) / 3
      const cv = (v0 + v1 + v2) / 3
      if (!inside(cu, cv)) continue
    }

    const geoR = Math.max(
      Math.hypot((u0 - 0.5) * frame.width, (v0 - 0.5) * frame.height),
      Math.hypot((u1 - 0.5) * frame.width, (v1 - 0.5) * frame.height),
      Math.hypot((u2 - 0.5) * frame.width, (v2 - 0.5) * frame.height),
    )
    if (geoR > geoLimit) continue

    _a.fromBufferAttribute(posAttr, i0)
    _b.fromBufferAttribute(posAttr, i1)
    _c.fromBufferAttribute(posAttr, i2)
    _ab.subVectors(_b, _a)
    _ac.subVectors(_c, _a)
    _n.copy(_ab).cross(_ac)
    if (_n.lengthSq() < 1e-14) continue
    _n.normalize()
    let facing = _n.dot(frame.z)
    if (facing < 0) {
      _n.negate()
      facing = -facing
    }
    if (!uvOnly) {
      const softFloor = loose ? 0.02 : 0.08
      const softMin =
        geoR < geoLimit * 0.85 ? Math.min(minDot, softFloor) : minDot
      if (facing < softMin) continue

      const cx = (_a.x + _b.x + _c.x) / 3
      const cy = (_a.y + _b.y + _c.y) / 3
      const cz = (_a.z + _b.z + _c.z) / 3
      const depth =
        -((cx - frame.origin.x) * frame.z.x +
          (cy - frame.origin.y) * frame.z.y +
          (cz - frame.origin.z) * frame.z.z)
      if (depth < -ridge || depth > depthLimit) continue
    } else if (facing < 0.02) {
      // UV-only still rejects true backfaces (far hemisphere).
      continue
    }

    for (const [ii, uu, vv] of [
      [i0, u0, v0],
      [i1, u1, v1],
      [i2, u2, v2],
    ] as const) {
      _a.fromBufferAttribute(posAttr, ii)
      if (opts.lift > 0) _a.addScaledVector(_n, opts.lift)
      positions.push(_a.x, _a.y, _a.z)
      uvs.push(uu, vv)
      normals.push(_n.x, _n.y, _n.z)
    }
  }

  if (positions.length < 9 * 3) return null
  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  return geom
}

type UvTri = {
  ax: number
  ay: number
  az: number
  bx: number
  by: number
  bz: number
  cx: number
  cy: number
  cz: number
  u0: number
  v0: number
  u1: number
  v1: number
  u2: number
  v2: number
  nx: number
  ny: number
  nz: number
}

function pointInTri2(
  u: number,
  v: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  u2: number,
  v2: number,
): { w0: number; w1: number; w2: number } | null {
  const denom = (v1 - v2) * (u0 - u2) + (u2 - u1) * (v0 - v2)
  if (!(Math.abs(denom) > 1e-14)) return null
  const w0 = ((v1 - v2) * (u - u2) + (u2 - u1) * (v - v2)) / denom
  const w1 = ((v2 - v0) * (u - u2) + (u0 - u2) * (v - v2)) / denom
  const w2 = 1 - w0 - w1
  const eps = -1e-4
  if (w0 < eps || w1 < eps || w2 < eps) return null
  return { w0, w1, w2 }
}

/**
 * Fill null planar-raycast field samples from the log-map UV chart.
 * Seals groove pinholes where parallel rays miss but the geodesic chart covers.
 */
export function fillProjectionFieldFromLogmap(
  field: ProjectionField,
  chart: LogmapChart,
  baseGeometry: THREE.BufferGeometry,
): number {
  const { welded, globalUV, frame } = chart
  const posAttr = baseGeometry.getAttribute('position')
  const index = baseGeometry.getIndex()
  const nOrig = posAttr.count
  const triCount = index ? index.count / 3 : Math.floor(nOrig / 3)
  const pad = 0.04
  const tris: UvTri[] = []

  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
    const r0 = welded.rep[i0]
    const r1 = welded.rep[i1]
    const r2 = welded.rep[i2]
    const u0 = globalUV[r0 * 2]
    const v0 = globalUV[r0 * 2 + 1]
    const u1 = globalUV[r1 * 2]
    const v1 = globalUV[r1 * 2 + 1]
    const u2 = globalUV[r2 * 2]
    const v2 = globalUV[r2 * 2 + 1]
    if (
      !Number.isFinite(u0) ||
      !Number.isFinite(u1) ||
      !Number.isFinite(u2) ||
      !Number.isFinite(v0) ||
      !Number.isFinite(v1) ||
      !Number.isFinite(v2)
    ) {
      continue
    }
    const umin = Math.min(u0, u1, u2)
    const umax = Math.max(u0, u1, u2)
    const vmin = Math.min(v0, v1, v2)
    const vmax = Math.max(v0, v1, v2)
    if (umax < -pad || umin > 1 + pad || vmax < -pad || vmin > 1 + pad) continue

    _a.fromBufferAttribute(posAttr, i0)
    _b.fromBufferAttribute(posAttr, i1)
    _c.fromBufferAttribute(posAttr, i2)
    _ab.subVectors(_b, _a)
    _ac.subVectors(_c, _a)
    _n.copy(_ab).cross(_ac)
    if (_n.lengthSq() < 1e-14) continue
    _n.normalize()
    if (_n.dot(frame.z) < 0) _n.negate()
    tris.push({
      ax: _a.x,
      ay: _a.y,
      az: _a.z,
      bx: _b.x,
      by: _b.y,
      bz: _b.z,
      cx: _c.x,
      cy: _c.y,
      cz: _c.z,
      u0,
      v0,
      u1,
      v1,
      u2,
      v2,
      nx: _n.x,
      ny: _n.y,
      nz: _n.z,
    })
  }

  let filled = 0
  const { gridW, gridH, hits } = field
  for (let j = 0; j <= gridH; j++) {
    for (let i = 0; i <= gridW; i++) {
      const vi = j * (gridW + 1) + i
      if (hits[vi]) continue
      const u = i / gridW
      const v = j / gridH
      let best: { tri: UvTri; w0: number; w1: number; w2: number } | null = null
      for (const tri of tris) {
        const w = pointInTri2(u, v, tri.u0, tri.v0, tri.u1, tri.v1, tri.u2, tri.v2)
        if (!w) continue
        best = { tri, ...w }
        break
      }
      if (!best) continue
      const { tri, w0, w1, w2 } = best
      const hit: ProjectedHit = {
        point: new THREE.Vector3(
          w0 * tri.ax + w1 * tri.bx + w2 * tri.cx,
          w0 * tri.ay + w1 * tri.by + w2 * tri.cy,
          w0 * tri.az + w1 * tri.bz + w2 * tri.cz,
        ),
        normal: new THREE.Vector3(tri.nx, tri.ny, tri.nz),
        u,
        v,
        dist: 0,
      }
      hits[vi] = hit
      filled++
    }
  }

  if (filled > 0) {
    const kept = hits.reduce((n, h) => n + (h ? 1 : 0), 0)
    field.coverage = kept / hits.length
  }
  return filled
}
