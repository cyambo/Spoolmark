/**
 * How thin a model is behind each of its faces, and whether it is a plate
 * there or only a rib or a lip. A wrap asks this at every rim. The answers belong to the model, not
 * to a sticker, so they are worked out once per face and kept with it: the
 * same rim is judged the same way whichever way a sticker reaches it.
 */
import * as THREE from 'three'
import type { MeshBVH } from 'three-mesh-bvh'
import type { SurfaceGraph } from './surfaceGraph'

type P3 = readonly [number, number, number]

/** Two faces turned this far apart are the two sides of a part. */
export const FOLD_BACK_DEG = 120
/** A part no thicker than this (mm) is thin: a wrap stops at its rim. */
export const THIN_MM = 3
/** A thin stretch wider than this (mm) whichever way it is measured is a plate, and not a rib, a step or a lip. */
export const BROAD_MM = 3
/** How finely a big face is looked through for where it is thin (mm). */
const SAMPLE_MM = 1
/** 3 mm in a model file is 3 mm give or take this share. */
const ROUNDING = 1.001
/** Places this close together (mm), facing the same way to one part in FACINGS, share an answer. */
const SHARE_MM = 0.5
const FACINGS = 4
/** What a face is to `measure`. A sliver has no facing, and a big face is asked about in pieces. */
const SLIVER = 1
const BIG = 2
const THIN = 3
const THICK = 4
/** Directions a stretch is measured in. */
const WAYS = 12

export const COS_FOLD = Math.cos((FOLD_BACK_DEG * Math.PI) / 180)
/** Faces turned no more than this from each other are on the same side: the rest of a half turn. */
const COS_SAME_SIDE = -COS_FOLD

const known = new WeakMap<SurfaceGraph, PartSides>()

export function partSides(graph: SurfaceGraph, bvh: MeshBVH): PartSides {
  let sides = known.get(graph)
  if (!sides) known.set(graph, (sides = new PartSides(graph, bvh)))
  return sides
}

export class PartSides {
  private readonly graph: SurfaceGraph
  private readonly bvh: MeshBVH
  /** By face: −1 = nothing close behind; missing = not asked yet. */
  private readonly behindFace = new Map<number, number>()
  private readonly plate = new Map<string, boolean>()
  /** Big faces in pieces: the same rays answer every question about them. */
  private readonly pieces = new Map<number, Piece>()
  private readonly ray = new THREE.Ray()

  /** By face, once looked at: which of the kinds below it is, and the way it faces. */
  private readonly kind: Uint8Array
  private readonly facing: Float32Array
  /** Working space for `measure`: the faces it has been to have the current stamp. */
  private readonly seen: Uint32Array
  private readonly queue: Uint32Array
  private stamp = 0

  constructor(graph: SurfaceGraph, bvh: MeshBVH) {
    this.graph = graph
    this.bvh = bvh
    const faces = graph.corner.length / 3
    this.kind = new Uint8Array(faces)
    this.facing = new Float32Array(faces * 3)
    this.seen = new Uint32Array(faces)
    this.queue = new Uint32Array(faces)
  }

  private lookAt(face: number) {
    const n = this.normal(face)
    if (n) this.facing.set(n, face * 3)
    if (!n) this.kind[face] = SLIVER
    else if (longest(this.graph.cornerPos, face * 9) > SAMPLE_MM) this.kind[face] = BIG
    else this.kind[face] = this.behind(face) >= 0 ? THIN : THICK
  }

  private normal(face: number): [number, number, number] | null {
    const p = this.graph.cornerPos
    const o = face * 9
    const ux = p[o + 3]! - p[o]!
    const uy = p[o + 4]! - p[o + 1]!
    const uz = p[o + 5]! - p[o + 2]!
    const vx = p[o + 6]! - p[o]!
    const vy = p[o + 7]! - p[o + 1]!
    const vz = p[o + 8]! - p[o + 2]!
    const x = uy * vz - uz * vy
    const y = uz * vx - ux * vz
    const z = ux * vy - uy * vx
    const l = Math.hypot(x, y, z)
    return l > 1e-12 ? [x / l, y / l, z / l] : null
  }

  private middle(face: number): P3 {
    const c = this.graph.centroid
    return [c[face * 3]!, c[face * 3 + 1]!, c[face * 3 + 2]!]
  }

  private whole(face: number): Piece {
    let whole = this.pieces.get(face)
    if (!whole) {
      const o = face * 9
      this.pieces.set(face, (whole = piece(Array.from(this.graph.cornerPos.subarray(o, o + 9)))))
    }
    return whole
  }

  /** The face on the other side of the part behind the middle of `face`, no more than THIN_MM in; −1 if there is none. */
  behind(face: number): number {
    let found = this.behindFace.get(face)
    if (found === undefined) {
      const n = this.normal(face)
      found = n ? this.behindPoint(this.middle(face), n) : -1
      this.behindFace.set(face, found)
    }
    return found
  }

  /** The same behind a point on the surface with normal `n`. */
  behindPoint(at: P3, n: P3): number {
    const { ray } = this
    ray.direction.set(-n[0], -n[1], -n[2])
    ray.origin.set(...at).addScaledVector(ray.direction, 1e-4)
    const face = this.bvh.raycastFirst(ray, THREE.BackSide, 0, THIN_MM * ROUNDING)?.faceIndex
    if (face == null) return -1
    const far = this.normal(face)
    return far && far[0] * n[0] + far[1] * n[1] + far[2] * n[2] < COS_FOLD ? face : -1
  }

  /**
   * Whether the part is a plate around the middle of `face`: thin, and thin
   * for more than BROAD_MM whichever way it is measured. A rib is as thin,
   * but only as far as it is high, and so is the lip of a molding: a little
   * further on there is a solid part behind it.
   */
  isPlate(face: number): boolean {
    const n = this.normal(face)
    return !!n && this.isPlateAt(face, this.middle(face), n)
  }

  /**
   * The same around a point of `face`, whose normal is `n`: a big face can be
   * thin at one end only. The answer is one for the place, a cell of SHARE_MM
   * and a way of facing, measured from the middle of the cell: a fine mesh has
   * hundreds of faces within the stretch each would measure, and this way it
   * doesn't matter which of them is asked about first.
   */
  isPlateAt(face: number, at: P3, n: P3): boolean {
    if (!this.kind[face]) this.lookAt(face)
    if (this.kind[face] === SLIVER || this.kind[face] === THICK) return false
    const cell = at.map((v) => Math.floor(v / SHARE_MM))
    const way = n.map((v) => Math.round(v * FACINGS))
    const key = `${cell},${way}`
    let plate = this.plate.get(key)
    if (plate === undefined) {
      const middle = cell.map((v) => (v + 0.5) * SHARE_MM) as unknown as P3
      const l = Math.hypot(...way)
      this.plate.set(key, (plate = this.measure(face, middle, way.map((v) => v / l) as unknown as P3)))
    }
    return plate
  }

  private measure(face: number, at: P3, n: P3): boolean {
    const x = new THREE.Vector3(...(Math.abs(n[0]) < 0.8 ? ([1, 0, 0] as const) : ([0, 1, 0] as const)))
    const z = new THREE.Vector3(...n)
    x.cross(z).normalize()
    const y = new THREE.Vector3().crossVectors(z, x)
    // Over half a turn, and how far the thin stretch reaches along each way.
    const ways = new Float64Array(WAYS * 3)
    for (let w = 0; w < WAYS; w++) {
      const c = Math.cos((w * Math.PI) / WAYS)
      const s = Math.sin((w * Math.PI) / WAYS)
      ways.set([x.x * c + y.x * s, x.y * c + y.y * s, x.z * c + y.z * s], w * 3)
    }
    const lo = new Float64Array(WAYS).fill(Infinity)
    const hi = new Float64Array(WAYS).fill(-Infinity)
    /** The first `open` of these are the ways it isn't known to be broad yet. */
    const order = Array.from({ length: WAYS }, (_, w) => w)
    let open = WAYS
    /** Every open way is measured at least this far out, both ways. */
    let inside = 0
    /** Count a thin triangle in. True once the stretch is broad every way. */
    const add = (t: ArrayLike<number>, o: number): boolean => {
      // Inside what is measured already, as most triangles of a fine mesh are.
      let out = 0
      for (let i = o; i < o + 9; i += 3) {
        const [dx, dy, dz] = [t[i]! - at[0], t[i + 1]! - at[1], t[i + 2]! - at[2]]
        out = Math.max(out, dx * dx + dy * dy + dz * dz)
      }
      if (out <= inside * inside) return false
      inside = Infinity
      for (let j = open - 1; j >= 0; j--) {
        const w = order[j]!
        for (let i = o; i < o + 9; i += 3) {
          const d =
            (t[i]! - at[0]) * ways[w * 3]! + (t[i + 1]! - at[1]) * ways[w * 3 + 1]! + (t[i + 2]! - at[2]) * ways[w * 3 + 2]!
          if (d < lo[w]!) lo[w] = d
          if (d > hi[w]!) hi[w] = d
        }
        if (hi[w]! - lo[w]! > BROAD_MM * ROUNDING) {
          order[j] = order[--open]!
          order[open] = w
        } else inside = Math.min(inside, hi[w]!, -lo[w]!)
      }
      return !open
    }
    const near = (t: ArrayLike<number>, o: number): boolean => {
      for (let axis = 0; axis < 3; axis++) {
        const p = t[o + axis]! - at[axis]!
        const q = t[o + axis + 3]! - at[axis]!
        const r = t[o + axis + 6]! - at[axis]!
        if (Math.min(p, q, r) > BROAD_MM || Math.max(p, q, r) < -BROAD_MM) return false
      }
      return true
    }

    const { cornerPos, neighbor } = this.graph
    const { kind, facing, seen, queue } = this
    const stamp = ++this.stamp
    seen[face] = stamp
    queue[0] = face
    let queued = 1
    for (let i = 0; i < queued; i++) {
      const f = queue[i]!
      if (!kind[f]) this.lookAt(f)
      const is = kind[f]!
      const o = f * 3
      if (is !== SLIVER && facing[o]! * n[0] + facing[o + 1]! * n[1] + facing[o + 2]! * n[2] <= COS_SAME_SIDE) continue
      if (!near(cornerPos, f * 9)) continue
      let thin = is === THIN
      if (thin) {
        if (add(cornerPos, f * 9)) return true
      } else if (is === BIG) {
        const m: P3 = [facing[o]!, facing[o + 1]!, facing[o + 2]!]
        // Too big to ask about once: go through it in small pieces.
        const parts = [this.whole(f)]
        for (let part = parts.pop(); part; part = parts.pop()) {
          if (!near(part.corners, 0)) continue
          if (part.big) parts.push(...(part.halves ??= halves(part.corners)))
          else if ((part.thin ??= this.behindPoint(middleOf(part.corners), m) >= 0)) {
            thin = true
            if (add(part.corners, 0)) return true
          }
        }
      }
      // A sliver says nothing itself, but leads on.
      if (!thin && is !== SLIVER) continue
      for (let k = 0; k < 3; k++) {
        const g = neighbor[f * 3 + k]!
        if (g >= 0 && seen[g] !== stamp) {
          seen[g] = stamp
          queue[queued++] = g
        }
      }
    }
    return false
  }
}

function longest(t: ArrayLike<number>, o: number): number {
  let most = 0
  for (let k = 0; k < 9; k += 3) {
    const j = (k + 3) % 9
    most = Math.max(most, Math.hypot(t[o + k]! - t[o + j]!, t[o + k + 1]! - t[o + j + 1]!, t[o + k + 2]! - t[o + j + 2]!))
  }
  return most
}

/** Part of a big face. It is cut up, and asked about, only where someone looks. */
type Piece = { corners: number[]; big: boolean; halves?: [Piece, Piece]; thin?: boolean }

const piece = (corners: number[]): Piece => ({ corners, big: longest(corners, 0) > SAMPLE_MM })

const middleOf = (t: number[]): P3 => [(t[0]! + t[3]! + t[6]!) / 3, (t[1]! + t[4]! + t[7]!) / 3, (t[2]! + t[5]! + t[8]!) / 3]

/** A triangle cut in two across its longest edge. */
function halves(t: number[]): [Piece, Piece] {
  let k = 0
  let most = -1
  for (let i = 0; i < 3; i++) {
    const [p, q] = [i * 3, ((i + 1) % 3) * 3]
    const span = Math.hypot(t[p]! - t[q]!, t[p + 1]! - t[q + 1]!, t[p + 2]! - t[q + 2]!)
    if (span > most) [k, most] = [i, span]
  }
  const [a, b, c] = [k, (k + 1) % 3, (k + 2) % 3].map((i) => t.slice(i * 3, i * 3 + 3)) as [number[], number[], number[]]
  const m = a.map((v, i) => (v + b[i]!) / 2)
  return [piece([...a, ...m, ...c]), piece([...m, ...b, ...c])]
}
