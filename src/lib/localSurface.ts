/**
 * The surface around a point, with triangles small enough to lay a sticker
 * on. A CAD model's flat side can be two triangles: laid whole or not at all,
 * a sticker would lose a whole side of a box where only a corner of it
 * doesn't fit. Splitting them makes where a sticker goes depend on the
 * model's shape, not on how it happens to be cut into triangles.
 */
import type { SurfaceGraph } from './surfaceGraph'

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

/** A neighbor not looked for yet. */
const UNKNOWN = -2

/**
 * The faces joined to `face` within `reach` of `at`, no edge there longer
 * than `size`. They are cut up as they are asked for (`across`): a fine model
 * has many times more surface within reach than a sticker gets to. An edge is
 * split in the middle whichever of its two faces is asked, so they still meet
 * corner to corner.
 */
export class LocalSurface {
  /** Three point numbers per piece: a mesh corner's own, or higher ones for points put on an edge. */
  readonly corner: number[] = []
  readonly cornerPos: number[] = []
  /** The model's face each piece is (part of). */
  readonly source: number[] = []
  /** The piece holding the point asked for. */
  readonly start: number

  private readonly graph: SurfaceGraph
  private readonly at: P3
  private readonly reach2: number
  private readonly size2: number
  private readonly neighbor: number[] = []
  /** Per piece edge: the face's edge it is part of, or −1 inside the face. */
  private readonly side: number[] = []
  /** First piece and number of pieces of each face cut up so far; none for one out of reach. */
  private readonly pieces = new Map<number, readonly [number, number]>()
  /** The points put on edges, by edge (−1: left whole). */
  private readonly middles = new Map<number, number>()
  private readonly added: P3[] = []
  private readonly corners: number

  constructor(graph: SurfaceGraph, face: number, at: P3, reach: number, size: number) {
    this.graph = graph
    this.at = at
    this.reach2 = reach * reach
    this.size2 = size * size
    this.corners = graph.corner.length
    const [first, count] = this.cut(face)
    let start = first
    let nearest = Infinity
    for (let t = first; t < first + count; t++) {
      const d = toTriangle2(at, this.place(t, 0), this.place(t, 1), this.place(t, 2))
      if (d < nearest) [nearest, start] = [d, t]
    }
    this.start = start
  }

  /** Whether a piece is all of its face. */
  whole(piece: number): boolean {
    return this.pieces.get(this.source[piece]!)![1] === 1
  }

  /** The piece over edge k of a piece, or −1. */
  across(piece: number, k: number): number {
    const slot = piece * 3 + k
    const known = this.neighbor[slot]!
    if (known !== UNKNOWN) return known
    const face = this.source[piece]!
    const g = this.graph.neighbor[face * 3 + this.side[slot]!]!
    let found = -1
    if (g >= 0) {
      const [first, count] = this.pieces.get(g) ?? (this.near(g) ? this.cut(g) : NONE)
      if (!count) this.pieces.set(g, NONE)
      const a = this.corner[slot]!
      const b = this.corner[piece * 3 + ((k + 1) % 3)]!
      for (let o = first * 3; o < (first + count) * 3 && found < 0; o++) {
        if (this.side[o]! < 0) continue
        const p = this.corner[o]!
        const q = this.corner[o % 3 === 2 ? o - 2 : o + 1]!
        if ((p === b && q === a) || (p === a && q === b)) {
          found = Math.floor(o / 3)
          if (this.neighbor[o] === UNKNOWN && this.graph.neighbor[g * 3 + this.side[o]!] === face) this.neighbor[o] = piece
        }
      }
    }
    this.neighbor[slot] = found
    return found
  }

  private place(piece: number, k: number): P3 {
    const o = piece * 9 + k * 3
    return [this.cornerPos[o]!, this.cornerPos[o + 1]!, this.cornerPos[o + 2]!]
  }

  private cornerAt(face: number, k: number): P3 {
    const o = face * 9 + k * 3
    const p = this.graph.cornerPos
    return [p[o]!, p[o + 1]!, p[o + 2]!]
  }

  private near(face: number): boolean {
    const [a, b, c] = [this.cornerAt(face, 0), this.cornerAt(face, 1), this.cornerAt(face, 2)]
    const { at, reach2 } = this
    return gap2(a, at) < reach2 || gap2(b, at) < reach2 || gap2(c, at) < reach2 || toTriangle2(at, a, b, c) < reach2
  }

  private add(face: number, ids: number[], places: P3[], sides: number[], links: number[]) {
    this.source.push(face)
    this.corner.push(ids[0]!, ids[1]!, ids[2]!)
    for (const p of places) this.cornerPos.push(p[0], p[1], p[2])
    this.side.push(sides[0]!, sides[1]!, sides[2]!)
    this.neighbor.push(links[0]!, links[1]!, links[2]!)
  }

  /** Cut a face up; its pieces follow one another. */
  private cut(face: number): readonly [number, number] {
    const { graph, at, reach2, size2, corners, added, middles } = this
    const own = [0, 1, 2].map((k) => graph.corner[face * 3 + k]!)
    const ownAt = [0, 1, 2].map((k) => this.cornerAt(face, k))
    const first = this.source.length
    const long = (a: P3, b: P3) => gap2(a, b) > size2 && toSegment2(at, a, b) < reach2
    if (!long(ownAt[0]!, ownAt[1]!) && !long(ownAt[1]!, ownAt[2]!) && !long(ownAt[2]!, ownAt[0]!)) {
      this.add(face, own, ownAt, [0, 1, 2], [UNKNOWN, UNKNOWN, UNKNOWN])
      const all = [first, 1] as const
      this.pieces.set(face, all)
      return all
    }

    const place = (id: number): P3 => (id >= corners ? added[id - corners]! : ownAt[own.indexOf(id)]!)
    const edge = (a: number, b: number) => Math.min(a, b) * 0x4000000 + Math.max(a, b)
    /** Which edges of the face each of its points lies on, as bits. */
    const on = new Map<number, number>([
      [own[0]!, 0b101],
      [own[1]!, 0b011],
      [own[2]!, 0b110],
    ])
    const middle = (a: number, b: number): number => {
      const [p, q] = a < b ? [place(a), place(b)] : [place(b), place(a)]
      if (gap2(p, q) <= size2) return -1
      const key = edge(a, b)
      let m = middles.get(key)
      if (m === undefined) {
        m = -1
        if (long(p, q)) {
          m = corners + added.length
          // From the same end each time, so both faces get the very same point.
          added.push(mix(p, q))
        }
        middles.set(key, m)
      }
      if (m >= 0) on.set(m, on.get(a)! & on.get(b)!)
      return m
    }
    /** The points an edge ends up with, from a to b. */
    const chain = (a: number, b: number): number[] => {
      const m = middle(a, b)
      return m < 0 ? [a, b] : [...chain(a, m), ...chain(m, b).slice(1)]
    }
    // Whether an edge is cut never changes, so a triangle left whole is done.
    const done: number[] = []
    /**
     * A needle (a, b, c with only ca short enough) is cut into rungs from one
     * long edge to the other. Halving it would leave a long diagonal each time,
     * to be halved in turn, and a tall cylinder would end up in crumbs.
     */
    const ladder = (a: number, b: number, c: number) => {
      const left = chain(a, b)
      const right = chain(c, b)
      let i = 0
      let j = 0
      for (;;) {
        const [p, q] = [left[i]!, right[j]!]
        const [up, over] = [left[i + 1]!, right[j + 1]!]
        if (up === b && over === b) {
          done.push(p, b, q)
          return
        }
        if (over === b || (up !== b && gap2(place(up), place(q)) <= gap2(place(p), place(over)))) {
          done.push(p, up, q)
          i++
        } else {
          done.push(p, over, q)
          j++
        }
      }
    }
    for (let tri = own; tri.length; ) {
      const next: number[] = []
      for (let t = 0; t < tri.length; t += 3) {
        const v = [tri[t]!, tri[t + 1]!, tri[t + 2]!]
        const m = [middle(v[0]!, v[1]!), middle(v[1]!, v[2]!), middle(v[2]!, v[0]!)]
        const cuts = m.filter((x) => x >= 0).length
        if (!cuts) {
          done.push(...v)
          continue
        }
        // Turn it so that the cut edges come first (one: ab; two: ab and bc).
        let k = 0
        if (cuts === 1) k = m.findIndex((x) => x >= 0)
        if (cuts === 2) k = (m.findIndex((x) => x < 0) + 1) % 3
        const [a, b, c] = [v[k]!, v[(k + 1) % 3]!, v[(k + 2) % 3]!]
        const [ab, bc, ca] = [m[k]!, m[(k + 1) % 3]!, m[(k + 2) % 3]!]
        if (cuts === 2 && gap2(place(c), place(a)) <= size2) ladder(a, b, c)
        else if (cuts === 1) next.push(a, ab, c, ab, b, c)
        else if (cuts === 3) next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca)
        // The four-sided rest is halved along its shorter diagonal.
        else if (gap2(place(a), place(bc)) < gap2(place(ab), place(c))) next.push(ab, b, bc, a, ab, bc, a, bc, c)
        else next.push(ab, b, bc, a, ab, c, ab, bc, c)
      }
      tri = next
    }

    const open = new Map<number, number>()
    for (let t = 0; t < done.length; t += 3) {
      const ids = [done[t]!, done[t + 1]!, done[t + 2]!]
      const sides = [0, 1, 2].map((k) => {
        const both = on.get(ids[k]!)! & on.get(ids[(k + 1) % 3]!)!
        return both ? Math.log2(both) : -1
      })
      this.add(face, ids, ids.map(place), sides, sides.map((s) => (s < 0 ? -1 : UNKNOWN)))
      for (let k = 0; k < 3; k++) {
        if (sides[k]! >= 0) continue
        const key = edge(ids[k]!, ids[(k + 1) % 3]!)
        const slot = first * 3 + t + k
        const other = open.get(key)
        if (other === undefined) open.set(key, slot)
        else {
          this.neighbor[slot] = Math.floor(other / 3)
          this.neighbor[other] = Math.floor(slot / 3)
        }
      }
    }
    const all = [first, done.length / 3] as const
    this.pieces.set(face, all)
    return all
  }
}

const NONE = [0, 0] as const
