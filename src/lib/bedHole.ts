import * as THREE from 'three'
import { printRotation, type Vec3 } from './printOrientation'

/**
 * The hole in the 3D view's build plate under the model, so its underside
 * (and stickers placed there) can be seen from below the bed. It is the
 * model's footprint in the print frame (its convex hull seen from above),
 * grown by a margin and kept inside the plate. Points are relative to the
 * plate's centre, which sits under the model's centre (`bedPlacement`).
 */

export type Pt = [number, number]

/** Convex hull, counter-clockwise, by Andrew's monotone chain. Collinear points dropped. */
export function convexHull(points: readonly Pt[]): Pt[] {
  const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (pts.length < 3) return pts
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lower: Pt[] = []
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop()
    lower.push(p)
  }
  const upper: Pt[] = []
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop()
    upper.push(p)
  }
  lower.pop()
  upper.pop()
  return lower.concat(upper)
}

/** A convex polygon grown by `margin` (its hull with a 16-sided circle round each corner). */
export function growConvex(poly: readonly Pt[], margin: number): Pt[] {
  if (margin <= 0 || poly.length === 0) return poly.slice()
  const pts: Pt[] = []
  for (const [x, y] of poly) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2
      pts.push([x + Math.cos(a) * margin, y + Math.sin(a) * margin])
    }
  }
  return convexHull(pts)
}

/** A convex polygon clipped to the rectangle |x| ≤ hw, |y| ≤ hd (Sutherland–Hodgman). */
export function clipToRect(poly: readonly Pt[], hw: number, hd: number): Pt[] {
  const edges: [number, number, number][] = [
    // Keep the side where a·x + b·y ≤ c.
    [1, 0, hw],
    [-1, 0, hw],
    [0, 1, hd],
    [0, -1, hd],
  ]
  let out = poly.slice()
  for (const [a, b, c] of edges) {
    const input = out
    out = []
    for (let i = 0; i < input.length; i++) {
      const p = input[i]!
      const q = input[(i + 1) % input.length]!
      const dp = a * p[0] + b * p[1] - c
      const dq = a * q[0] + b * q[1] - c
      if (dp <= 0) out.push(p)
      if (dp < 0 !== dq < 0 && dp !== dq) {
        const t = dp / (dp - dq)
        out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])
      }
    }
    if (out.length === 0) break
  }
  return out
}

/**
 * The parts of a segment outside a convex counter-clockwise polygon
 * (Cyrus–Beck), so the plate's grid stops at the hole's edge.
 */
export function segmentOutside(a: Pt, b: Pt, poly: readonly Pt[]): [Pt, Pt][] {
  if (poly.length < 3) return [[a, b]]
  let t0 = 0
  let t1 = 1
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  for (let i = 0; i < poly.length && t0 <= t1; i++) {
    const p = poly[i]!
    const q = poly[(i + 1) % poly.length]!
    // Outward normal of a counter-clockwise edge.
    const nx = q[1] - p[1]
    const ny = p[0] - q[0]
    const num = nx * (a[0] - p[0]) + ny * (a[1] - p[1])
    const den = nx * dx + ny * dy
    if (den === 0) {
      if (num > 0) return [[a, b]] // parallel and outside this edge
    } else {
      const t = -num / den
      if (den < 0) t0 = Math.max(t0, t)
      else t1 = Math.min(t1, t)
    }
  }
  if (t0 >= t1) return [[a, b]]
  const at = (t: number): Pt => [a[0] + dx * t, a[1] + dy * t]
  const out: [Pt, Pt][] = []
  if (t0 > 1e-9) out.push([a, at(t0)])
  if (t1 < 1 - 1e-9) out.push([at(t1), b])
  return out
}

/**
 * The hole under the model on a `bed` (width × depth, mm) plate centred at
 * `center` in the print frame: the footprint's hull grown by a margin of a
 * few mm, inside the plate. Empty when there is nothing to cut.
 */
export function bedHolePolygon(
  geometry: THREE.BufferGeometry,
  printUp: Vec3 | null,
  center: readonly [number, number],
  bed: readonly [number, number],
): Pt[] {
  const pos = geometry.getAttribute('position')
  if (!pos || pos.count < 3) return []
  const toPrint = printRotation(printUp)
  const v = new THREE.Vector3()
  const xs = new Float64Array(pos.count)
  const ys = new Float64Array(pos.count)
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyQuaternion(toPrint)
    const x = (xs[i] = v.x - center[0])
    const y = (ys[i] = v.y - center[1])
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  // The hull of the lowest and highest point in each of 512 columns is within
  // a column's width of the true one (far less than the margin), and a big
  // scan doesn't sort a million points.
  const BINS = 512
  const span = maxX - minX || 1
  const lo = new Int32Array(BINS).fill(-1)
  const hi = new Int32Array(BINS).fill(-1)
  for (let i = 0; i < pos.count; i++) {
    const b = Math.min(BINS - 1, Math.floor(((xs[i]! - minX) / span) * BINS))
    if (lo[b]! < 0 || ys[i]! < ys[lo[b]!]!) lo[b] = i
    if (hi[b]! < 0 || ys[i]! > ys[hi[b]!]!) hi[b] = i
  }
  const pts: Pt[] = []
  for (let b = 0; b < BINS; b++) {
    if (lo[b]! >= 0) pts.push([xs[lo[b]!]!, ys[lo[b]!]!], [xs[hi[b]!]!, ys[hi[b]!]!])
  }
  const hull = convexHull(pts)
  if (hull.length < 3) return []
  // Room for raised stickers on the sides and a view up past the edges.
  const margin = Math.min(5, Math.max(1, Math.max(maxX - minX, maxY - minY) * 0.04))
  // A hair inside the plate so the hole never shares its outline.
  const inset = 0.01
  const hole = clipToRect(growConvex(hull, margin), bed[0] / 2 - inset, bed[1] / 2 - inset)
  return hole.length >= 3 ? hole : []
}
