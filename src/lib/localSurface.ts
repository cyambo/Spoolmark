/**
 * The surface around a point, with triangles small enough to lay a sticker
 * on. A CAD model's flat side can be two triangles: laid whole or not at all,
 * a sticker would lose a whole side of a box where only a corner of it
 * doesn't fit. Splitting them makes where a sticker goes depend on the
 * model's shape, not on how it happens to be cut into triangles.
 */
import type { SurfaceGraph } from './surfaceGraph'

export type LocalSurface = {
  /** As in SurfaceGraph, over the faces here. */
  corner: ArrayLike<number>
  cornerPos: ArrayLike<number>
  neighbor: ArrayLike<number>
  /** The model's face each face here is (part of). */
  source: ArrayLike<number> | null
  /** The face here holding the point asked for. */
  start: number
}

type P3 = readonly [number, number, number]

const mix = (a: P3, b: P3): P3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]
const gap2 = (a: P3, b: P3) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2

/** Squared distance from p to the segment ab. */
function toSegment2(p: P3, a: P3, b: P3): number {
  const l2 = gap2(a, b)
  const t = l2 > 0 ? ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]) + (p[2] - a[2]) * (b[2] - a[2])) / l2 : 0
  const s = Math.max(0, Math.min(1, t))
  return gap2(p, [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s])
}

/** Squared distance from p to the triangle abc. */
function toTriangle2(p: P3, a: P3, b: P3, c: P3): number {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const
  const w = [p[0] - a[0], p[1] - a[1], p[2] - a[2]] as const
  const uu = u[0] * u[0] + u[1] * u[1] + u[2] * u[2]
  const vv = v[0] * v[0] + v[1] * v[1] + v[2] * v[2]
  const uv = u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
  const wu = w[0] * u[0] + w[1] * u[1] + w[2] * u[2]
  const wv = w[0] * v[0] + w[1] * v[1] + w[2] * v[2]
  const d = uu * vv - uv * uv
  if (d > 1e-18) {
    const s = (vv * wu - uv * wv) / d
    const t = (uu * wv - uv * wu) / d
    if (s >= 0 && t >= 0 && s + t <= 1) {
      return gap2(p, [a[0] + u[0] * s + v[0] * t, a[1] + u[1] * s + v[1] * t, a[2] + u[2] * s + v[2] * t])
    }
  }
  return Math.min(toSegment2(p, a, b), toSegment2(p, b, c), toSegment2(p, c, a))
}

/**
 * The faces joined to `face` within `reach` of `at`, no edge there longer
 * than `size`. An edge is split in the middle whichever of its two faces is
 * asked, so they still meet corner to corner.
 */
export function localSurface(graph: SurfaceGraph, face: number, at: P3, reach: number, size: number): LocalSurface {
  const { corner, cornerPos, neighbor } = graph
  const reach2 = reach * reach
  const size2 = size * size
  const cornerAt = (f: number, k: number): P3 => {
    const o = f * 9 + k * 3
    return [cornerPos[o]!, cornerPos[o + 1]!, cornerPos[o + 2]!]
  }
  const long = (a: P3, b: P3) => gap2(a, b) > size2 && toSegment2(at, a, b) < reach2

  const cornerNear = (f: number) => {
    for (let o = f * 9; o < f * 9 + 9; o += 3) {
      const d2 = (cornerPos[o]! - at[0]) ** 2 + (cornerPos[o + 1]! - at[1]) ** 2 + (cornerPos[o + 2]! - at[2]) ** 2
      if (d2 < reach2) return true
    }
    return false
  }

  const seen = new Set([face])
  const faces = [face]
  let split = false
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i]!
    const a = cornerAt(f, 0)
    const b = cornerAt(f, 1)
    const c = cornerAt(f, 2)
    split ||= long(a, b) || long(b, c) || long(c, a)
    for (let k = 0; k < 3; k++) {
      const g = neighbor[f * 3 + k]!
      if (g < 0 || seen.has(g)) continue
      seen.add(g)
      if (cornerNear(g) || toTriangle2(at, cornerAt(g, 0), cornerAt(g, 1), cornerAt(g, 2)) < reach2) faces.push(g)
    }
  }
  if (!split) return { corner, cornerPos, neighbor, source: null, start: face }

  const points: P3[] = []
  const known = new Map<number, number>()
  const point = (f: number, k: number) => {
    const id = corner[f * 3 + k]!
    let p = known.get(id)
    if (p === undefined) {
      p = points.length
      points.push(cornerAt(f, k))
      known.set(id, p)
    }
    return p
  }
  let tri = faces.flatMap((f) => [point(f, 0), point(f, 1), point(f, 2)])
  let source = faces
  const edge = (a: number, b: number) => Math.min(a, b) * 0x4000000 + Math.max(a, b)
  const middles = new Map<number, number>()
  const middle = (a: number, b: number): number => {
    if (gap2(points[a]!, points[b]!) <= size2) return -1
    const key = edge(a, b)
    let m = middles.get(key)
    if (m === undefined) {
      m = -1
      if (long(points[a]!, points[b]!)) {
        m = points.length
        // From the same end each time, so both faces get the very same point.
        points.push(mix(points[Math.min(a, b)]!, points[Math.max(a, b)]!))
      }
      middles.set(key, m)
    }
    return m
  }
  /** The points an edge ends up with, from a to b. */
  const chain = (a: number, b: number): number[] => {
    const m = middle(a, b)
    return m < 0 ? [a, b] : [...chain(a, m), ...chain(m, b).slice(1)]
  }
  /**
   * A needle (a, b, c with only ca short enough) is cut into rungs from one
   * long edge to the other. Halving it would leave a long diagonal each time,
   * to be halved in turn, and a tall cylinder would end up in crumbs.
   */
  const ladder = (a: number, b: number, c: number, out: (...ids: number[]) => void) => {
    const left = chain(a, b)
    const right = chain(c, b)
    let i = 0
    let j = 0
    for (;;) {
      const [p, q] = [left[i]!, right[j]!]
      const [up, over] = [left[i + 1]!, right[j + 1]!]
      if (up === b && over === b) return out(p, b, q)
      const first = over === b || (up !== b && gap2(points[up]!, points[q]!) <= gap2(points[p]!, points[over]!))
      if (first) out(p, up, q)
      else out(p, over, q)
      if (first) i++
      else j++
    }
  }
  // Whether an edge is cut never changes, so a triangle left whole is done.
  const done: number[] = []
  const doneSource: number[] = []
  while (source.length) {
    const nextTri: number[] = []
    const nextSource: number[] = []
    const out = (from: number, ...ids: number[]) => {
      nextTri.push(...ids)
      for (let i = 0; i < ids.length; i += 3) nextSource.push(from)
    }
    for (let t = 0; t < source.length; t++) {
      const v = [tri[t * 3]!, tri[t * 3 + 1]!, tri[t * 3 + 2]!]
      const m = [middle(v[0]!, v[1]!), middle(v[1]!, v[2]!), middle(v[2]!, v[0]!)]
      const cuts = m.filter((x) => x >= 0).length
      const from = source[t]!
      if (!cuts) {
        done.push(...v)
        doneSource.push(from)
        continue
      }
      // Turn it so that the cut edges come first (one: ab; two: ab and bc).
      let k = 0
      if (cuts === 1) k = m.findIndex((x) => x >= 0)
      if (cuts === 2) k = (m.findIndex((x) => x < 0) + 1) % 3
      const [a, b, c] = [v[k]!, v[(k + 1) % 3]!, v[(k + 2) % 3]!]
      const [ab, bc, ca] = [m[k]!, m[(k + 1) % 3]!, m[(k + 2) % 3]!]
      if (cuts === 2 && gap2(points[c]!, points[a]!) <= size2) {
        ladder(a, b, c, (...ids) => {
          done.push(...ids)
          doneSource.push(from)
        })
      } else if (cuts === 1) out(from, a, ab, c, ab, b, c)
      else if (cuts === 3) out(from, a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca)
      // The four-sided rest is halved along its shorter diagonal.
      else if (gap2(points[a]!, points[bc]!) < gap2(points[ab]!, points[c]!)) out(from, ab, b, bc, a, ab, bc, a, bc, c)
      else out(from, ab, b, bc, a, ab, c, ab, bc, c)
    }
    tri = nextTri
    source = nextSource
  }
  tri = done
  source = doneSource

  const count = source.length
  const outNeighbor = new Int32Array(count * 3).fill(-1)
  const outPos = new Float64Array(count * 9)
  const first = new Map<number, number>()
  let start = 0
  let nearest = Infinity
  for (let t = 0; t < count; t++) {
    const ids = [tri[t * 3]!, tri[t * 3 + 1]!, tri[t * 3 + 2]!]
    for (let k = 0; k < 3; k++) {
      outPos.set(points[ids[k]!]!, t * 9 + k * 3)
      const slot = t * 3 + k
      const key = edge(ids[k]!, ids[(k + 1) % 3]!)
      const other = first.get(key)
      if (other === undefined) first.set(key, slot)
      else {
        outNeighbor[slot] = Math.floor(other / 3)
        if (outNeighbor[other]! < 0) outNeighbor[other] = t
      }
    }
    if (source[t] !== face) continue
    const d = toTriangle2(at, points[ids[0]!]!, points[ids[1]!]!, points[ids[2]!]!)
    if (d < nearest) {
      nearest = d
      start = t
    }
  }
  return { corner: tri, cornerPos: outPos, neighbor: outNeighbor, source, start }
}
