import * as THREE from 'three'
import { STEEP_FACE_DOT } from './printCheck'

/**
 * Print orientation: which way up the model goes on the bed.
 *
 * `printUp` is a unit direction in the model's file coordinates that the 3MF
 * export turns to face +Z (up off the bed). Null means the file as it is
 * (its own +Z up), which is what Spoolmark always exported before.
 *
 * Auto orient only looks at the stickers: mixed colors want to face up
 * (alternating layers blend there, and print as stripes on walls), and
 * nothing wants to face down onto supports or the bed. Bed contact is a small
 * tie-breaker, so it prefers a face the part can stand on. Strength, supports
 * and print time are left to the slicer and the person.
 */

export type Vec3 = [number, number, number]

export const FILE_UP: Vec3 = [0, 0, 1]

/** One sticker cell on the surface, for scoring an orientation. */
export type StickerFaceSample = {
  /** Surface normal (file coordinates, unit). */
  normal: Vec3
  /** Printed area (mm²). */
  area: number
  /** Printed in a mix the slicer blends layer by layer (not a pure filament). */
  mixed: boolean
}

export type OrientationScore = {
  up: Vec3
  /** 0 (every sticker cell faces the way it prints best) … 1 (none do). */
  stickerCost: number
  /** Share of mixed-color area facing up (1 when there is none). */
  mixedUpShare: number
  /** Share of sticker area facing down, onto supports or the bed. */
  downShare: number
  /** Model area lying flat on the bed (mm²). */
  bedContactMm2: number
}

export type AutoOrientResult = OrientationScore & {
  /** Same as the orientation it started from: nothing to change. */
  unchanged: boolean
  /** Bed contact is small for the part's size: it may need supports, a brim or a raft. */
  smallBedContact: boolean
}

function norm(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/** The `printUp` for a chosen direction: null when it is the file as it is. */
export function upFrom(direction: Vec3): Vec3 | null {
  const up = norm(direction)
  return sameDir(up, FILE_UP) ? null : up
}

/** A rotation on the bed in degrees, brought into -180…180; 0 when it isn't a number. */
export function normalizeSpin(deg: number): number {
  if (!Number.isFinite(deg)) return 0
  if (deg >= -180 && deg <= 180) return deg
  const wrapped = ((((deg + 180) % 360) + 360) % 360) - 180
  return wrapped === -180 ? 180 : wrapped
}

/**
 * Rotation from file coordinates to the print frame: `printUp` turned to +Z,
 * then `spinDeg` about +Z (counterclockwise seen from above).
 */
export function printRotation(printUp: Vec3 | null | undefined, spinDeg = 0): THREE.Quaternion {
  const q = new THREE.Quaternion()
  if (printUp) q.setFromUnitVectors(new THREE.Vector3(...norm(printUp)), new THREE.Vector3(0, 0, 1))
  if (spinDeg) {
    const spin = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 0, 1),
      THREE.MathUtils.degToRad(spinDeg),
    )
    q.premultiply(spin)
  }
  return q
}

/** The direction that prints up: `printUp`, or the file's own +Z. */
export function effectivePrintUp(printUp: Vec3 | null | undefined): Vec3 {
  return printUp ? norm(printUp) : FILE_UP
}

/** Cost of one sticker cell facing `d` = normal · up. */
function cellCost(d: number, mixed: boolean): number {
  if (d >= STEEP_FACE_DOT) return 0
  if (d > -STEEP_FACE_DOT) return mixed ? 1 : 0 // wall: stripes for mixes, fine for pure
  return mixed ? 1 : 0.6 // underside: on supports (or the bed), rough whatever the color
}

export function scoreStickers(samples: readonly StickerFaceSample[], up: Vec3) {
  let total = 0
  let cost = 0
  let mixedArea = 0
  let mixedUp = 0
  let down = 0
  for (const s of samples) {
    const d = dot(s.normal, up)
    total += s.area
    cost += s.area * cellCost(d, s.mixed)
    if (s.mixed) {
      mixedArea += s.area
      if (d >= STEEP_FACE_DOT) mixedUp += s.area
    }
    if (d <= -STEEP_FACE_DOT) down += s.area
  }
  return {
    stickerCost: total > 0 ? cost / total : 0,
    mixedUpShare: mixedArea > 0 ? mixedUp / mixedArea : 1,
    downShare: total > 0 ? down / total : 0,
  }
}

/** Triangles of a geometry as flat arrays (non-indexed view). */
function triangles(geometry: THREE.BufferGeometry) {
  const pos = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const count = index ? index.count : pos.count
  const at = (k: number) => (index ? index.getX(k) : k)
  return { pos, count, at }
}

/**
 * Model area (mm²) lying flat on the bed with `up` facing up: faces pointing
 * straight down within `tolMm` of the lowest point.
 */
export function bedContactMm2(geometry: THREE.BufferGeometry, up: Vec3, tolMm = 0.2): number {
  const { pos, count, at } = triangles(geometry)
  let min = Infinity
  for (let i = 0; i < pos.count; i++) {
    min = Math.min(min, pos.getX(i) * up[0] + pos.getY(i) * up[1] + pos.getZ(i) * up[2])
  }
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const n = new THREE.Vector3()
  const u = new THREE.Vector3(...up)
  let area = 0
  for (let t = 0; t + 2 < count; t += 3) {
    a.fromBufferAttribute(pos, at(t))
    b.fromBufferAttribute(pos, at(t + 1))
    c.fromBufferAttribute(pos, at(t + 2))
    if (a.dot(u) - min > tolMm || b.dot(u) - min > tolMm || c.dot(u) - min > tolMm) continue
    n.subVectors(b, a).cross(c.clone().sub(a))
    const twice = n.length()
    if (twice <= 0) continue
    if (n.dot(u) / twice < -0.985) area += twice / 2
  }
  return area
}

/** Normals (file coordinates) of the model's largest flat areas, biggest first. */
export function largestFlatNormals(geometry: THREE.BufferGeometry, limit = 8): Vec3[] {
  const { pos, count, at } = triangles(geometry)
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const n = new THREE.Vector3()
  const bins = new Map<string, { area: number; sum: THREE.Vector3 }>()
  for (let t = 0; t + 2 < count; t += 3) {
    a.fromBufferAttribute(pos, at(t))
    b.fromBufferAttribute(pos, at(t + 1))
    c.fromBufferAttribute(pos, at(t + 2))
    n.subVectors(b, a).cross(c.clone().sub(a))
    const twice = n.length()
    if (twice <= 0) continue
    n.divideScalar(twice)
    // ~6° bins: faces of one flat side land together.
    const key = `${Math.round(n.x * 10)},${Math.round(n.y * 10)},${Math.round(n.z * 10)}`
    const bin = bins.get(key) ?? { area: 0, sum: new THREE.Vector3() }
    bin.area += twice / 2
    bin.sum.addScaledVector(n, twice / 2)
    bins.set(key, bin)
  }
  return [...bins.values()]
    .sort((x, y) => y.area - x.area)
    .slice(0, limit)
    .map((bin) => norm([bin.sum.x, bin.sum.y, bin.sum.z]))
}

function sameDir(a: Vec3, b: Vec3): boolean {
  return dot(a, b) > 0.999
}

/** Candidate up directions: the six axes, each sticker facing up, and each big flat face down. */
export function orientationCandidates(
  geometry: THREE.BufferGeometry,
  stickerNormals: readonly Vec3[],
): Vec3[] {
  const out: Vec3[] = []
  const add = (v: Vec3) => {
    const u = norm(v)
    if (!out.some((o) => sameDir(o, u))) out.push(u)
  }
  for (const v of [
    [0, 0, 1],
    [0, 0, -1],
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
  ] as Vec3[]) {
    add(v)
  }
  for (const n of stickerNormals) add(n)
  for (const n of largestFlatNormals(geometry)) add([-n[0], -n[1], -n[2]])
  return out
}

/** Sticker costs this close count as a tie (cost runs 0…1). */
const TIE = 0.02

/**
 * The orientation that prints the stickers best. Among the ones that are as
 * good for the stickers, it keeps `current` if it is one of them, and
 * otherwise picks the one with the most model flat on the bed. It never
 * turns the model for bed contact alone.
 */
export function autoOrient(options: {
  geometry: THREE.BufferGeometry
  samples: readonly StickerFaceSample[]
  stickerNormals: readonly Vec3[]
  current: Vec3 | null
}): AutoOrientResult {
  const { geometry, samples, stickerNormals } = options
  const current = effectivePrintUp(options.current)
  const candidates = orientationCandidates(geometry, stickerNormals)
  if (!candidates.some((c) => sameDir(c, current))) candidates.unshift(current)
  const scored = candidates.map((up) => ({ up, ...scoreStickers(samples, up) }))
  const bestCost = Math.min(...scored.map((s) => s.stickerCost))
  const tied = scored.filter((s) => s.stickerCost <= bestCost + TIE)
  const withContact: OrientationScore[] = tied.map((s) => ({
    ...s,
    bedContactMm2: bedContactMm2(geometry, s.up),
  }))
  const kept = withContact.find((s) => sameDir(s.up, current))
  const best =
    kept ?? withContact.reduce((a, b) => (b.bedContactMm2 > a.bedContactMm2 + 1e-6 ? b : a))
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const size = geometry.boundingBox!.getSize(new THREE.Vector3())
  const dims = [size.x, size.y, size.z].sort((x, y) => x - y)
  // Smaller than a tenth of the part's footprint at its narrowest.
  const smallBedContact = best.bedContactMm2 < 0.1 * dims[0]! * dims[1]!
  return { ...best, unchanged: sameDir(best.up, current), smallBedContact }
}

/** Plain words for a direction in file coordinates, for status lines. */
export function describeUp(up: Vec3): string {
  const axes: [Vec3, string][] = [
    [[0, 0, 1], 'the file’s top (+Z)'],
    [[0, 0, -1], 'the file’s bottom (−Z)'],
    [[1, 0, 0], '+X'],
    [[-1, 0, 0], '−X'],
    [[0, 1, 0], '+Y'],
    [[0, -1, 0], '−Y'],
  ]
  for (const [v, name] of axes) if (sameDir(v, up)) return name
  const r = (x: number) => (Math.round(x * 100) / 100).toString()
  return `(${r(up[0])}, ${r(up[1])}, ${r(up[2])})`
}
