/**
 * The piece of the model a sticker lies on, as a sheet in the sticker's own
 * millimeters. Both mappings are built the same way:
 *
 * 1. Grow a patch of triangles over the mesh from the one clicked, so only
 *    surface joined to it can ever carry the sticker (never a wall behind a
 *    hollow, or another part that happens to be under the sticker).
 * 2. Give every patch vertex a 2D place on the sticker. Project: its shadow
 *    along the placement normal. Wrap: the sheet is laid on like vinyl, from
 *    the click outwards. Each ring is unfolded triangle by triangle and then
 *    relaxed before the next goes on, so what can't lie flat is spread out
 *    by stretching a little, and trimmed where that isn't enough.
 * 3. Look each grid point of the sticker up in that 2D patch.
 *
 * Grid points aren't found by rays, so there are no cracks to fall through.
 *
 * In the wrap a mesh vertex can appear twice. When the sheet has gone all the
 * way round a part, the two are two layers of vinyl (a lap). Where it meets
 * itself round a bump or a hollow, the two sides join if they are close, and
 * are trimmed to a seam if not. Only a lap covers a place twice.
 */
import * as THREE from 'three'
import { LocalSurface } from './localSurface'
import { COS_FOLD, type PartSides } from './partSides'
import type { SurfaceGraph } from './surfaceGraph'

export type PatchFrame = {
  origin: THREE.Vector3
  x: THREE.Vector3
  y: THREE.Vector3
  z: THREE.Vector3
  width: number
  height: number
}

export type SurfacePatch = {
  /** Mesh face each patch triangle is (part of). */
  face: Int32Array
  /** The piece of surface it covers: two triangles with the same one lie on each other. */
  piece: Int32Array
  /** Three patch vertex ids per patch triangle, in the face's own corner order. */
  tri: Int32Array
  /** Sticker-plane mm (x right, y up from the center), two per patch vertex. */
  uv: Float64Array
  /** Mesh position, three per patch vertex. */
  xyz: Float64Array
}

/**
 * With "Don't wrap to back", a stretch turned away from the front is still
 * covered when it is no wider than this (mm): a groove's undercut, or the
 * last bit before the rim of a thin curved part. Wider, it is the back.
 */
export const FRONT_RIM_MM = 4
/**
 * With "Don't wrap to back", the sheet stops where it turns over an edge this
 * high (mm) above the placement point: the rim of a tray, box or bowl. Lower
 * edges (lettering, ridges, ribs) are draped over.
 */
export const RIM_HEIGHT_MM = 3
/** How far the surface must turn over that edge, within RIM_WINDOW_MM. */
export const RIM_TURN_DEG = 30
const RIM_WINDOW_MM = 3

const RIM_TURN = (RIM_TURN_DEG * Math.PI) / 180

/** Two normals that round to the same quarter steps differ by less than this. */
const FACING_SLACK = 0.45

type V3 = [number, number, number]

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const plus = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const scaled = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
const len = (a: V3) => Math.hypot(a[0], a[1], a[2])

type Corners = { cornerPos: ArrayLike<number> }

function cornerOf(graph: Corners, face: number, k: number): V3 {
  const o = face * 9 + k * 3
  const p = graph.cornerPos
  return [p[o]!, p[o + 1]!, p[o + 2]!]
}

/** Unit face normal, or null for a triangle with no area. */
function normalOf(graph: Corners, face: number): V3 | null {
  const a = cornerOf(graph, face, 0)
  const n = cross(sub(cornerOf(graph, face, 1), a), sub(cornerOf(graph, face, 2), a))
  const l = len(n)
  return l > 1e-12 ? [n[0] / l, n[1] / l, n[2] / l] : null
}

const angleBetween = (a: V3, b: V3) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))))

function centroid(graph: Corners, face: number): V3 {
  return scaled(plus(plus(cornerOf(graph, face, 0), cornerOf(graph, face, 1)), cornerOf(graph, face, 2)), 1 / 3)
}

/** A priority queue of numbers by a key, smallest first. */
class Heap {
  private ids: number[] = []
  private keys: number[] = []
  get size() {
    return this.ids.length
  }
  push(id: number, key: number) {
    let i = this.ids.length
    this.ids.push(id)
    this.keys.push(key)
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (this.keys[parent]! <= key) break
      this.ids[i] = this.ids[parent]!
      this.keys[i] = this.keys[parent]!
      i = parent
    }
    this.ids[i] = id
    this.keys[i] = key
  }
  /** The smallest key waiting. */
  get next() {
    return this.keys.length ? this.keys[0]! : Infinity
  }
  pop(): number {
    const top = this.ids[0]!
    const id = this.ids.pop()!
    const key = this.keys.pop()!
    const n = this.ids.length
    if (n) {
      let i = 0
      for (;;) {
        let c = i * 2 + 1
        if (c >= n) break
        if (c + 1 < n && this.keys[c + 1]! < this.keys[c]!) c++
        if (this.keys[c]! >= key) break
        this.ids[i] = this.ids[c]!
        this.keys[i] = this.keys[c]!
        i = c
      }
      this.ids[i] = id
      this.keys[i] = key
    }
    return top
  }
}

/** How far (mm) above and below the click Project colors: as far as the sticker's corners are from it. */
export const projectorReach = (frame: { width: number; height: number }) => Math.hypot(frame.width, frame.height) / 2

/** Whether a triangle's bounding box in the sheet meets the sticker's. */
function touchesSheet(uv: number[], ids: V3, halfW: number, halfH: number): boolean {
  const xs = [uv[ids[0] * 2]!, uv[ids[1] * 2]!, uv[ids[2] * 2]!]
  const ys = [uv[ids[0] * 2 + 1]!, uv[ids[1] * 2 + 1]!, uv[ids[2] * 2 + 1]!]
  return (
    Math.min(...xs) <= halfW && Math.max(...xs) >= -halfW && Math.min(...ys) <= halfH && Math.max(...ys) >= -halfH
  )
}

/**
 * Project mapping: the faces the projector sees that turn no more than
 * `wrapDeg` from the placement normal, joined to the clicked one over the
 * surface under the sticker. A wall too steep to color (or an undercut, which
 * isn't seen) still joins what lies beyond it; the far side of the part, or
 * going further up or down than the sticker reaches sideways, doesn't.
 */
export function projectPatch(
  graph: SurfaceGraph,
  anchor: number,
  frame: PatchFrame,
  wrapDeg: number,
  margin: number,
): SurfacePatch {
  const o: V3 = [frame.origin.x, frame.origin.y, frame.origin.z]
  const ax: V3 = [frame.x.x, frame.x.y, frame.x.z]
  const ay: V3 = [frame.y.x, frame.y.y, frame.y.z]
  const az: V3 = [frame.z.x, frame.z.y, frame.z.z]
  const minDot = Math.max(1e-6, Math.cos((wrapDeg * Math.PI) / 180) - 1e-6)
  const reach = projectorReach(frame)
  const halfW = frame.width / 2 + margin
  const halfH = frame.height / 2 + margin

  const uv: number[] = []
  const xyz: number[] = []
  const face: number[] = []
  const tri: number[] = []
  const vertexOf = new Map<number, number>()
  const vertex = (f: number, k: number) => {
    const id = graph.corner[f * 3 + k]!
    let v = vertexOf.get(id)
    if (v === undefined) {
      v = uv.length / 2
      const p = cornerOf(graph, f, k)
      const d = sub(p, o)
      uv.push(dot(d, ax), dot(d, ay))
      xyz.push(...p)
      vertexOf.set(id, v)
    }
    return v
  }

  const seen = new Set<number>([anchor])
  const queue = [anchor]
  while (queue.length) {
    const f = queue.pop()!
    const n = normalOf(graph, f)
    // A sliver has no facing of its own: pass through it.
    if (n && dot(n, az) < COS_FOLD && f !== anchor) continue
    const ids: V3 = [vertex(f, 0), vertex(f, 1), vertex(f, 2)]
    if (!touchesSheet(uv, ids, halfW, halfH)) continue
    const heights = [0, 1, 2].map((k) => dot(sub(cornerOf(graph, f, k), o), az))
    if (Math.min(...heights) > reach || Math.max(...heights) < -reach) continue
    if (f === anchor || (n && dot(n, az) > minDot)) {
      face.push(f)
      tri.push(...ids)
    }
    for (let k = 0; k < 3; k++) {
      const g = graph.neighbor[f * 3 + k]!
      if (g >= 0 && !seen.has(g)) {
        seen.add(g)
        queue.push(g)
      }
    }
  }
  return {
    face: Int32Array.from(face),
    piece: Int32Array.from(face),
    tri: Int32Array.from(tri),
    uv: Float64Array.from(uv),
    xyz: Float64Array.from(xyz),
  }
}

/** Bins each way over the sticker for looking up what lies where. */
const PLACE_BINS = 48
/** The middle part of a triangle (share of its size) that must find its place free. */
const PLACE_CORE = 0.8

/** A patch triangle while the sheet is being grown. */
type Grown = {
  face: number
  ids: V3
  /** The triangle it was unfolded from (−1: the clicked one). */
  parent: number
  /** The edge shared with the parent, as patch vertex ids. */
  edge: [number, number]
  normal: V3
  /** How far the sheet has rotated on the way here, as a rotation vector. */
  turned: V3
  /** All that turning added up, whichever way it went. */
  bent: number
  /** Turned away from the front, with "Don't wrap to back" on. */
  back: boolean
  /** The last triangle before this one on a side of a plate, once asked (`plateBefore`). */
  plate?: Grown | null
}

const edgeKey = (a: number, b: number) => Math.min(a, b) * 0x4000000 + Math.max(a, b)

/** Whether an edge of the triangle at `o` in `p` (counterclockwise) has all of the one at `i` in `q` on its far side. */
function apart(p: ArrayLike<number>, o: number, q: ArrayLike<number>, i: number): boolean {
  for (let k = 0; k < 6; k += 2) {
    const n = (k + 2) % 6
    const x = p[o + k]!
    const y = p[o + k + 1]!
    const ex = p[o + n]! - x
    const ey = p[o + n + 1]! - y
    if (
      ex * (q[i + 1]! - y) - ey * (q[i]! - x) <= 0 &&
      ex * (q[i + 3]! - y) - ey * (q[i + 2]! - x) <= 0 &&
      ex * (q[i + 5]! - y) - ey * (q[i + 4]! - x) <= 0
    )
      return true
  }
  return false
}

/** Distance in the sheet from the click to the edge ab. */
function originGap(uv: ArrayLike<number>, a: number, b: number): number {
  const ax = uv[a * 2]!
  const ay = uv[a * 2 + 1]!
  const dx = uv[b * 2]! - ax
  const dy = uv[b * 2 + 1]! - ay
  const l2 = dx * dx + dy * dy
  const t = l2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0
  return Math.hypot(ax + dx * t, ay + dy * t)
}

/** Distance between two segments in the sheet. */
function segmentGap(uv: number[], a: [number, number], b: [number, number]): number {
  const toSegment = (p: number, s: number, t: number) => {
    const px = uv[p * 2]!
    const py = uv[p * 2 + 1]!
    const ax = uv[s * 2]!
    const ay = uv[s * 2 + 1]!
    const dx = uv[t * 2]! - ax
    const dy = uv[t * 2 + 1]! - ay
    const d2 = dx * dx + dy * dy
    const u = d2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / d2)) : 0
    return Math.hypot(px - ax - dx * u, py - ay - dy * u)
  }
  return Math.min(toSegment(a[0], b[0], b[1]), toSegment(a[1], b[0], b[1]), toSegment(b[0], a[0], a[1]), toSegment(b[1], a[0], a[1]))
}

/** The rotation taking unit vector a to b, as axis × angle. */
function rotationBetween(a: V3, b: V3): V3 {
  const c = cross(a, b)
  const s = len(c)
  if (s < 1e-9) return [0, 0, 0]
  const angle = Math.atan2(s, dot(a, b))
  return [(c[0] / s) * angle, (c[1] / s) * angle, (c[2] / s) * angle]
}

export type WrapOptions = {
  /** "Don't wrap to back". */
  frontOnly: boolean
  margin: number
  /** Where the model is thin. */
  sides: PartSides
}

/** Times the sheet is grown on after relaxing pulled its edge inside the sticker. */
const MAX_REGROW = 4
/** The largest pieces the sheet is laid in (share of the sticker's half diagonal). */
const PIECE = 1 / 8
/** First ring laid before relaxing (share of the sticker's half diagonal), and how each next one grows. */
const FIRST_RING = 1 / 8
const RING_GROWTH = 1.4
/** How much longer than flat the sheet gets by stretching over bumps (share). */
const MAX_GIVE = 0.1
/**
 * A sheet that comes back to a place having turned this much (radians) more
 * than when it was first there has been all the way round the part (a full
 * turn, less what the two ways there differ by): it laps.
 */
const LAP_TURN = 1.5 * Math.PI
/**
 * And it turned one way to get round, as over a cylinder: this share of all
 * its turning counts towards the full turn. Up and down the folds of a rough
 * surface the turns mostly cancel, and what is left over proves nothing.
 */
const LAP_STEADY = 0.75

/**
 * Wrap mapping: the sheet laid over the surface. Grown outward from the
 * clicked triangle in order of distance, each new triangle unfolded about the
 * edge it shares with the one before (exact on anything that unrolls: planes,
 * cylinders, cones, folds). Where the surface can't unroll, each ring is
 * relaxed before the next is laid onto it: left to the end, the mismatches add
 * up and the sheet curls back over the sticker instead of growing away from
 * the click.
 */
export function wrapPatch(
  graph: SurfaceGraph,
  anchor: number,
  frame: PatchFrame,
  options: WrapOptions,
): SurfacePatch {
  const reach = Math.hypot(frame.width, frame.height) / 2 + options.margin
  // A sheet touches nothing further off than it is long.
  const furthest = reach * (1 + MAX_GIVE)
  const at: V3 = [frame.origin.x, frame.origin.y, frame.origin.z]
  const local = new LocalSurface(graph, anchor, at, furthest, reach * PIECE)
  const sheet = new Sheet(local, frame, options)
  let ring = reach * FIRST_RING
  for (; ring < furthest; ring *= RING_GROWTH) {
    sheet.grow(ring)
    sheet.relax(RING_ROUNDS)
  }
  for (let round = 0; round < MAX_REGROW; round++) {
    if (!sheet.grow(furthest) && round) break
    if (!sheet.relax(round ? RING_ROUNDS : RELAX_ROUNDS)) break
  }
  return sheet.patch()
}

/** The wrap's sheet while it is being laid. */
class Sheet {
  /** The surface around the click, in pieces: what the sheet is laid on. */
  private readonly graph: LocalSurface
  private readonly frontOnly: boolean
  private readonly sides: PartSides
  private readonly halfW: number
  private readonly halfH: number
  private readonly origin: V3
  private readonly front: V3
  private readonly firstRing: number
  /** The clicked point, as shares of the clicked triangle's corners. */
  private readonly clicked: V3 = [1 / 3, 1 / 3, 1 / 3]
  /** The first ring as it was laid (sheet positions of its vertices). */
  private start: Float64Array | null = null

  private uv: number[] = []
  private xyz: number[] = []
  /** How far the sheet had rotated where each vertex was first laid. */
  private turnedAt: V3[] = []
  /** All the turning on the way there added up, whichever way it went. */
  private bentAt: number[] = []
  private meshId: number[] = []
  /** Mesh vertex → its places in the sheet. */
  private copies = new Map<number, number[]>()
  private grown: Grown[] = []
  private shape = new SheetShape()
  /** The pieces of surface the sheet covers, with its triangles (one per layer) that do. */
  private layers = new Map<number, number[]>()
  /** What `behind` and `isPlate` found, by piece. */
  private behindPiece = new Map<number, number>()
  private platePiece = new Map<number, boolean>()
  /** The model's faces the sheet covers any of. */
  private covered = new Set<number>()
  /** Patch triangles on each patch edge: a sheet has two sides to an edge. */
  private onEdge = new Map<number, number>()
  /** The ways the covered faces face, one of each about FACING_SLACK apart. */
  private facings = new Map<number, V3>()
  /** The edges the sheet turned away from the front at. */
  private turns = new Turns(this.uv)
  /** Triangles by where in the sheet they lie. */
  private places: number[][] = Array.from({ length: PLACE_BINS * PLACE_BINS }, () => [])
  /** Where in the sheet each triangle lies: x, y of its corners. */
  private spots: number[] = []
  /** Edges to grow across (triangle * 3 + edge), nearest the click first. */
  private heap = new Heap()
  /** Edges whose next triangle lay off the sticker: tried again after relaxing. */
  private parked: number[] = []

  constructor(graph: LocalSurface, frame: PatchFrame, options: WrapOptions) {
    const anchor = graph.start
    this.graph = graph
    this.frontOnly = options.frontOnly
    this.sides = options.sides
    this.halfW = frame.width / 2 + options.margin
    this.halfH = frame.height / 2 + options.margin
    this.origin = [frame.origin.x, frame.origin.y, frame.origin.z]
    this.front = [frame.z.x, frame.z.y, frame.z.z]

    // The clicked triangle: the sticker's axes laid into its plane.
    const n = normalOf(graph, anchor) ?? this.front
    const x: V3 = [frame.x.x, frame.x.y, frame.x.z]
    let tx = sub(x, scaled(n, dot(x, n)))
    if (len(tx) < 1e-6) tx = cross([frame.y.x, frame.y.y, frame.y.z], n)
    tx = scaled(tx, 1 / len(tx))
    const ty = cross(n, tx)
    const ids = [0, 1, 2].map((k) => {
      const p = cornerOf(graph, anchor, k)
      const d = sub(p, this.origin)
      return this.addVertex(graph.corner[anchor * 3 + k]!, p, dot(d, tx), dot(d, ty), [0, 0, 0], 0)
    }) as V3
    const p = ids.map((v) => [this.uv[v * 2]!, this.uv[v * 2 + 1]!] as const)
    const area = (i: number, j: number) => p[i]![0] * p[j]![1] - p[i]![1] * p[j]![0]
    const whole = area(0, 1) + area(1, 2) + area(2, 0)
    if (whole > 1e-12) this.clicked = [area(1, 2) / whole, area(2, 0) / whole, area(0, 1) / whole]
    this.firstRing = Math.hypot(this.halfW, this.halfH) * FIRST_RING
    this.lay({ face: anchor, ids, parent: -1, edge: [ids[0], ids[1]], normal: n, turned: [0, 0, 0], bent: 0, back: false })
  }

  private addVertex(id: number, p: V3, u: number, v: number, turned: V3, bent: number): number {
    const n = this.meshId.length
    this.uv.push(u, v)
    this.xyz.push(...p)
    this.turnedAt.push(turned)
    this.bentAt.push(bent)
    this.meshId.push(id)
    const list = this.copies.get(id)
    if (list) list.push(n)
    else this.copies.set(id, [n])
    return n
  }

  private lay(t: Grown) {
    const index = this.grown.length
    this.grown.push(t)
    const layers = this.layers.get(t.face)
    if (layers) layers.push(index)
    else this.layers.set(t.face, [index])
    this.covered.add(this.sourceOf(t.face))
    const [x, y, z] = t.normal
    const facing = Math.round(x * 4) + Math.round(y * 4) * 16 + Math.round(z * 4) * 256
    if (!this.facings.has(facing)) this.facings.set(facing, t.normal)
    this.shape.add(t.ids, this.at(t.ids[0]), this.at(t.ids[1]), this.at(t.ids[2]))
    this.place(index)
    for (let k = 0; k < 3; k++) {
      const a = t.ids[k]!
      const b = t.ids[(k + 1) % 3]!
      const e = edgeKey(a, b)
      this.onEdge.set(e, (this.onEdge.get(e) ?? 0) + 1)
    }
    for (let k = 0; k < 3; k++) this.queue(index * 3 + k)
  }

  private queue(item: number) {
    const t = this.grown[Math.floor(item / 3)]!
    const k = item % 3
    this.heap.push(item, originGap(this.uv, t.ids[k]!, t.ids[(k + 1) % 3]!))
  }

  private sourceOf(piece: number): number {
    return this.graph.source[piece]!
  }

  private at(v: number): V3 {
    return [this.xyz[v * 3]!, this.xyz[v * 3 + 1]!, this.xyz[v * 3 + 2]!]
  }

  /** Grow out to `ring` mm from the click. True when anything was added. */
  grow(ring: number): boolean {
    const before = this.grown.length
    const again = this.parked
    this.parked = []
    // What is still queued from the last ring stays queued: it was further out.
    for (const item of again) this.queue(item)
    while (this.heap.size && this.heap.next <= ring) this.cross(this.heap.pop())
    return this.grown.length > before
  }

  /** Unfold the face across one edge of the sheet, if the sheet goes there. */
  private cross(item: number) {
    const { graph, uv, front } = this
    const t = Math.floor(item / 3)
    const k = item % 3
    const from = this.grown[t]!
    const a = from.ids[k]!
    const b = from.ids[(k + 1) % 3]!
    if (this.onEdge.get(edgeKey(a, b))! >= 2) return
    // Patch corners keep mesh order: edge k of the triangle is edge k of its face.
    const g = graph.across(from.face, k)
    if (g < 0) return
    // g's corners on the shared edge, and the third.
    let ka = -1
    let kb = -1
    let kw = -1
    for (let j = 0; j < 3; j++) {
      const id = graph.corner[g * 3 + j]!
      if (ka < 0 && id === this.meshId[a]) ka = j
      else if (kb < 0 && id === this.meshId[b]) kb = j
      else kw = j
    }
    if (ka < 0 || kb < 0 || kw < 0) return
    const pa = cornerOf(graph, g, ka)
    const pb = cornerOf(graph, g, kb)
    const pw = cornerOf(graph, g, kw)
    const area = normalOf(graph, g)
    // A sliver has no facing of its own: it carries on that of the last face.
    const normal = area ?? from.normal
    const back = this.frontOnly && dot(normal, front) < -1e-6
    if (back !== from.back) this.turns.add(a, b)
    // `from` is far enough past where it turned away to be the back: stop
    // there, unless it turns out to be nearer another place it turned.
    if (back && from.back && !this.turns.near(from.edge)) {
      this.parked.push(item)
      return
    }

    // Unfold the third corner about the shared edge, away from `from`.
    const e = sub(pb, pa)
    const el = len(e)
    const d = sub(pw, pa)
    const along = el > 1e-12 ? dot(d, e) / el : 0
    const out = Math.sqrt(Math.max(0, dot(d, d) - along * along))
    const ux = uv[b * 2]! - uv[a * 2]!
    const uy = uv[b * 2 + 1]! - uv[a * 2 + 1]!
    const ul = Math.hypot(ux, uy)
    const ex = ul > 1e-12 ? ux / ul : 1
    const ey = ul > 1e-12 ? uy / ul : 0
    const scale = el > 1e-12 ? ul / el : 1
    // Faces wind counterclockwise, so `from` lies left of a→b and g right.
    const wx = uv[a * 2]! + ex * along * scale + ey * out
    const wy = uv[a * 2 + 1]! + ey * along * scale - ex * out

    // The corner may be in the sheet already, reached another way. Unless the
    // two are further from each other than from the click, they are joined, and
    // relaxing spreads the difference out. Too far off for that, either the
    // sheet has been all the way round the part and goes on as a second layer,
    // or it has more surface to cover than fits (or less): it is trimmed, with
    // a seam where the two sides meet.
    const step = rotationBetween(from.normal, normal)
    const turned = plus(from.turned, step)
    const bent = from.bent + len(step)
    const far = Math.hypot(wx, wy)
    const id = graph.corner[g * 3 + kw]!
    const others = this.copies.get(id) ?? []
    /** Whether the sheet has been all the way round the part since it was here with this turn and bend. */
    const isLap = (then: V3, bentThen: number) => {
      const round = len(sub(turned, then))
      return round >= LAP_TURN && round >= LAP_STEADY * (bent + bentThen)
    }
    let w = -1
    let nearest = Infinity
    let lap = true
    for (const c of others) {
      const gap = Math.hypot(uv[c * 2]! - wx, uv[c * 2 + 1]! - wy)
      if (!isLap(this.turnedAt[c]!, this.bentAt[c]!)) lap = false
      if (gap >= nearest || gap > (Math.hypot(uv[c * 2]!, uv[c * 2 + 1]!) + far) / 2) continue
      nearest = gap
      w = c
    }
    const at: V3 = w < 0 ? [wx, wy, 0] : [uv[w * 2]!, uv[w * 2 + 1]!, 0]
    if (!this.onSticker(a, b, at)) {
      this.parked.push(item)
      return
    }
    if (area && (this.thinRim(from, g, normal, pa) || this.overRim(t, k, normal, pa, pb))) return
    // Come upon from the other side of a seam, it is in the sheet already.
    const laid = this.layers.get(g) ?? []
    if (laid.some((i) => !isLap(this.grown[i]!.turned, this.grown[i]!.bent))) return
    // One surface to a place: where the sheet already lies, there is no room.
    // And no part of a sheet can be further from the click than it is within
    // the sheet; one that is got there by a detour round a seam.
    // (Either may be put right once it has relaxed, so try again then.)
    const detour = len(sub(pw, this.origin)) > (1 + MAX_GIVE) * Math.hypot(at[0], at[1])
    if ((w < 0 && !lap) || detour || this.taken(a, b, at)) {
      this.parked.push(item)
      return
    }
    if (w < 0) w = this.addVertex(id, pw, wx, wy, turned, bent)
    const ids: V3 = [0, 0, 0]
    ids[ka] = a
    ids[kb] = b
    ids[kw] = w
    this.lay({ face: g, ids, parent: t, edge: [a, b], normal, turned, bent, back })
  }

  private onSticker(a: number, b: number, w: V3): boolean {
    const { uv, halfW, halfH } = this
    const ax = uv[a * 2]!
    const ay = uv[a * 2 + 1]!
    const bx = uv[b * 2]!
    const by = uv[b * 2 + 1]!
    return (
      Math.min(ax, bx, w[0]) <= halfW &&
      Math.max(ax, bx, w[0]) >= -halfW &&
      Math.min(ay, by, w[1]) <= halfH &&
      Math.max(ay, by, w[1]) >= -halfH
    )
  }

  /** Whether the sheet already lies where the triangle b, a, w would go, or it would lie face down. */
  private taken(a: number, b: number, w: V3): boolean {
    const { uv } = this
    // Clockwise about the shared edge's other side is face up; a sliver has no side.
    const tri = [uv[b * 2]!, uv[b * 2 + 1]!, uv[a * 2]!, uv[a * 2 + 1]!, w[0], w[1]]
    const area = (tri[2]! - tri[0]!) * (tri[5]! - tri[1]!) - (tri[3]! - tri[1]!) * (tri[4]! - tri[0]!)
    if (area < -1e-9) return true
    if (area < 1e-9) return false
    // Neighbors touch, and relaxing leaves them a hair over each other: compare
    // with the middle of the triangle.
    const cx = (tri[0]! + tri[2]! + tri[4]!) / 3
    const cy = (tri[1]! + tri[3]! + tri[5]!) / 3
    for (let k = 0; k < 6; k += 2) {
      tri[k] = cx + (tri[k]! - cx) * PLACE_CORE
      tri[k + 1] = cy + (tri[k + 1]! - cy) * PLACE_CORE
    }
    const { places } = this
    const { spots } = this
    const left = Math.min(tri[0]!, tri[2]!, tri[4]!)
    const right = Math.max(tri[0]!, tri[2]!, tri[4]!)
    const low = Math.min(tri[1]!, tri[3]!, tri[5]!)
    const high = Math.max(tri[1]!, tri[3]!, tri[5]!)
    const [x0, x1, y0, y1] = this.binsOf(tri)
    for (let by = y0; by <= y1; by++) {
      for (let bx = x0; bx <= x1; bx++) {
        const bin = places[by * PLACE_BINS + bx]!
        for (let i = 0; i < bin.length; i++) {
          const o = bin[i]! * 6
          // Most in the bin are beside it: their bounding boxes tell.
          const ax = spots[o]!
          const bx = spots[o + 2]!
          const cx = spots[o + 4]!
          if ((ax < left && bx < left && cx < left) || (ax > right && bx > right && cx > right)) continue
          const ay = spots[o + 1]!
          const by = spots[o + 3]!
          const cy = spots[o + 5]!
          if ((ay < low && by < low && cy < low) || (ay > high && by > high && cy > high)) continue
          if (!apart(tri, 0, spots, o) && !apart(spots, o, tri, 0)) return true
        }
      }
    }
    return false
  }

  /** The bin of a coordinate (what lies off the sticker goes in the end bins). */
  private binOf(at: number, half: number): number {
    return Math.max(0, Math.min(PLACE_BINS - 1, Math.floor(((at / half + 1) / 2) * PLACE_BINS)))
  }

  /** First and last bin across and down that a triangle's bounding box meets. */
  private binsOf(tri: number[]): [number, number, number, number] {
    return [
      this.binOf(Math.min(tri[0]!, tri[2]!, tri[4]!), this.halfW),
      this.binOf(Math.max(tri[0]!, tri[2]!, tri[4]!), this.halfW),
      this.binOf(Math.min(tri[1]!, tri[3]!, tri[5]!), this.halfH),
      this.binOf(Math.max(tri[1]!, tri[3]!, tri[5]!), this.halfH),
    ]
  }

  /** Note where triangle `t` lies, for `taken`. */
  private place(t: number) {
    const { uv } = this
    const { ids } = this.grown[t]!
    const tri = ids.flatMap((v) => [uv[v * 2]!, uv[v * 2 + 1]!])
    for (let k = 0; k < 6; k++) this.spots[t * 6 + k] = tri[k]!
    const [x0, x1, y0, y1] = this.binsOf(tri)
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.places[y * PLACE_BINS + x]!.push(t)
  }

  /**
   * The rim of a plate (a fin, a nail's head): past the edge the model is only
   * THIN_MM through, and the sheet already lies on the other side. Going on
   * would fold it back over itself. A low rib, or the lip of a molding, is as
   * thin, but only for a little way: the sheet is draped over it.
   */
  private thinRim(from: Grown, g: number, normal: V3, pa: V3): boolean {
    if (dot(from.normal, normal) < COS_FOLD) {
      // Straight from one side to the other, over a sharp edge.
      if (dot(sub(centroid(this.graph, from.face), pa), normal) >= 0) return false
    } else {
      if (!this.facesAway(normal)) return false
      const behind = this.behind(g, normal)
      if (behind < 0 || !this.isPlate(g, normal)) return false
      if (!this.covered.has(behind)) {
        // Out of a hole, the sheet can come to the far side where it doesn't
        // cover the near one: past the hole, say. It still came from there.
        const before = this.plateBefore(from)
        if (!before || dot(before.normal, normal) >= COS_FOLD) return false
      }
    }
    return this.isPlate(g, normal)
  }

  /** The model's face close behind a piece, or −1. */
  private behind(piece: number, normal: V3): number {
    if (this.graph.whole(piece)) return this.sides.behind(this.sourceOf(piece))
    // A face laid in pieces may be thin at one end only: look behind this one.
    let face = this.behindPiece.get(piece)
    if (face === undefined) {
      face = this.sides.behindPoint(centroid(this.graph, piece), normal)
      this.behindPiece.set(piece, face)
    }
    return face
  }

  private isPlate(piece: number, normal: V3): boolean {
    if (this.graph.whole(piece)) return this.sides.isPlate(this.sourceOf(piece))
    let plate = this.platePiece.get(piece)
    if (plate === undefined) {
      plate = this.sides.isPlateAt(this.sourceOf(piece), centroid(this.graph, piece), normal)
      this.platePiece.set(piece, plate)
    }
    return plate
  }

  /** The last the sheet lay on a side of a plate before it came to `t`, over a rim or through a hole. */
  private plateBefore(t: Grown): Grown | null {
    // Kept with every triangle on the way, or each would walk back to the click.
    const way: Grown[] = []
    let at: Grown | null = t
    while (at && at.plate === undefined && !this.isPlate(at.face, at.normal)) {
      way.push(at)
      at = this.grown[at.parent] ?? null
    }
    const found = at && at.plate !== undefined ? at.plate : at
    for (const w of way) w.plate = found
    return found
  }

  /** Whether the sheet covers anything turned about FOLD_BACK_DEG or more from `normal`. */
  private facesAway(normal: V3): boolean {
    for (const n of this.facings.values()) if (dot(n, normal) < COS_FOLD + FACING_SLACK) return true
    return false
  }

  /**
   * With "Don't wrap to back": the rim of a hollow (a tray, a box, a bowl).
   * The turns over edges just crossed add up, so a rounded rim counts like a
   * sharp one; the foot of a wall starts the count again.
   */
  private overRim(t: number, k: number, normal: V3, pa: V3, pb: V3): boolean {
    if (!this.frontOnly) return false
    const { graph, grown, uv } = this
    const mid = scaled(plus(pa, pb), 0.5)
    if (dot(sub(mid, this.origin), this.front) < RIM_HEIGHT_MM) return false
    const from = grown[t]!
    let turn = angleBetween(from.normal, normal)
    if (turn < 1e-3 || dot(sub(cornerOf(graph, from.face, (k + 2) % 3), pa), normal) >= 0) return false
    const edge: [number, number] = [from.ids[k]!, from.ids[(k + 1) % 3]!]
    for (let past = from; turn < RIM_TURN && past.parent >= 0; past = grown[past.parent]!) {
      if (segmentGap(uv, past.edge, edge) > RIM_WINDOW_MM) break
      const before = grown[past.parent]!
      const step = angleBetween(before.normal, past.normal)
      if (step < 1e-3) continue
      if (dot(sub(centroid(graph, before.face), centroid(graph, past.face)), past.normal) >= 0) break
      turn += step
    }
    return turn >= RIM_TURN
  }

  /** Relax what has been laid. False when nothing had to move. */
  relax(rounds: number): boolean {
    // Where the sticker was put is told by the first ring, as it was laid.
    this.start ??= Float64Array.from(this.uv)
    const moved = relaxSheet(this.shape, this.uv, rounds)
    if (moved) {
      this.putBack()
      for (const bin of this.places) bin.length = 0
      this.grown.forEach((_, t) => this.place(t))
      this.turns.moved()
    }
    return moved
  }

  /**
   * Relaxing lets the whole sheet drift: move it back so that the sticker's
   * center is on the click again, turned as it was put. The turn is taken
   * over the first ring, not the clicked triangle, which may be a sliver.
   */
  private putBack() {
    const { uv } = this
    const start = this.start!
    const [cx, cy] = this.clickAt()
    let cos = 0
    let sin = 0
    for (let v = 0; v < start.length; v += 2) {
      // By direction, nearest the click most: a big triangle's corners are far off.
      const d2 = start[v]! ** 2 + start[v + 1]! ** 2
      const weight = 1 / (d2 + this.firstRing ** 2) ** 2
      const x = uv[v]! - cx
      const y = uv[v + 1]! - cy
      cos += weight * (x * start[v]! + y * start[v + 1]!)
      sin += weight * (x * start[v + 1]! - y * start[v]!)
    }
    const l = Math.hypot(cos, sin) || 1
    for (let v = 0; v < uv.length; v += 2) {
      const x = uv[v]! - cx
      const y = uv[v + 1]! - cy
      uv[v] = (cos * x - sin * y) / l
      uv[v + 1] = (sin * x + cos * y) / l
    }
  }

  /** Where the clicked point lies in the sheet now. */
  private clickAt(): [number, number] {
    const { uv, clicked } = this
    const { ids } = this.grown[0]!
    let x = 0
    let y = 0
    for (let k = 0; k < 3; k++) {
      x += clicked[k]! * uv[ids[k]! * 2]!
      y += clicked[k]! * uv[ids[k]! * 2 + 1]!
    }
    return [x, y]
  }

  patch(): SurfacePatch {
    const keep = this.frontOnly ? withoutBack(this.grown, this.uv) : null
    const kept = keep ? this.grown.filter((_, i) => keep[i]) : this.grown
    return {
      face: Int32Array.from(kept, (t) => this.sourceOf(t.face)),
      piece: Int32Array.from(kept, (t) => t.face),
      tri: Int32Array.from(kept.flatMap((t) => t.ids)),
      uv: Float64Array.from(this.uv),
      xyz: Float64Array.from(this.xyz),
    }
  }
}

/**
 * "Don't wrap to back": drop each connected stretch turned away from the front
 * that goes further than FRONT_RIM_MM past where it turned. It is dropped
 * whole, so the cut runs exactly where the surface turns away.
 */
function withoutBack(grown: Grown[], uv: number[]): boolean[] {
  const group = grown.map((_, i) => i)
  const find = (i: number): number => {
    while (group[i] !== i) i = group[i] = group[group[i]!]!
    return i
  }
  // The triangles on each edge: two of the back join up, one of each is a turn.
  const byEdge = new Map<number, number>()
  const turnsAt: [number, [number, number]][] = []
  grown.forEach((t, i) => {
    for (let k = 0; k < 3; k++) {
      const a = t.ids[k]!
      const b = t.ids[(k + 1) % 3]!
      const other = byEdge.get(edgeKey(a, b))
      if (other === undefined) byEdge.set(edgeKey(a, b), i)
      else if (t.back && grown[other]!.back) group[find(i)] = find(other)
      else if (t.back !== grown[other]!.back) turnsAt.push([t.back ? i : other, [a, b]])
    }
  })
  const turns = new Map<number, Turns>()
  for (const [i, [a, b]] of turnsAt) {
    let list = turns.get(find(i))
    if (!list) turns.set(find(i), (list = new Turns(uv)))
    list.add(a, b)
  }
  const far = new Set<number>()
  grown.forEach((t, i) => {
    if (!t.back || far.has(find(i))) return
    if (!turns.get(find(i))?.near(t.edge)) far.add(find(i))
  })
  return grown.map((t, i) => !t.back || !far.has(find(i)))
}

/** The edges where the sheet turned away, by where in the sheet they lie. */
class Turns {
  private readonly uv: number[]
  private readonly edges = new Map<number, [number, number]>()
  /** Edges by square of FRONT_RIM_MM. */
  private readonly squares = new Map<number, [number, number][]>()

  constructor(uv: number[]) {
    this.uv = uv
  }

  add(a: number, b: number) {
    const key = edgeKey(a, b)
    if (this.edges.has(key)) return
    this.edges.set(key, [a, b])
    this.file([a, b])
  }

  /** The sheet has moved: file them all again. */
  moved() {
    this.squares.clear()
    for (const edge of this.edges.values()) this.file(edge)
  }

  private file(edge: [number, number]) {
    this.around(edge, 0, (key) => {
      const list = this.squares.get(key)
      if (list) list.push(edge)
      else this.squares.set(key, [edge])
      return false
    })
  }

  /** Go through the squares within `more` squares of an edge's bounding box until `visit` says to stop. */
  private around([a, b]: [number, number], more: number, visit: (key: number) => boolean): boolean {
    const { uv } = this
    const square = (v: number) => Math.floor(v / FRONT_RIM_MM)
    const [ax, ay, bx, by] = [uv[a * 2]!, uv[a * 2 + 1]!, uv[b * 2]!, uv[b * 2 + 1]!]
    const x1 = square(Math.max(ax, bx)) + more
    const y1 = square(Math.max(ay, by)) + more
    for (let y = square(Math.min(ay, by)) - more; y <= y1; y++) {
      for (let x = square(Math.min(ax, bx)) - more; x <= x1; x++) if (visit(y * 0x10000 + x)) return true
    }
    return false
  }

  /** Whether an edge is within FRONT_RIM_MM (in the sheet) of one of them. */
  near(edge: [number, number]): boolean {
    return this.around(edge, 1, (key) => {
      const list = this.squares.get(key)
      if (!list) return false
      // The latest first: it is most likely the one just crossed.
      for (let i = list.length - 1; i >= 0; i--) if (segmentGap(this.uv, list[i]!, edge) <= FRONT_RIM_MM) return true
      return false
    })
  }
}

/** Relaxation stops once no vertex moves further than this (mm). */
const RELAX_STILL_MM = 0.02
const RELAX_ROUNDS = 8
/** Rounds for a ring that is laid on and relaxed again later. */
const RING_ROUNDS = 3
/** Each round moves the goal, so solving one further than this is wasted. */
const CG_STEPS = 8
const CG_ENOUGH = 1e-2
/** Strain (share of length) up to which vinyl stretches rather than creases. */
const CREASE_STRAIN = 0.05

/** Blocks each way over the sheet for its coarse solve. */
const BLOCKS = 12

/** The block each vertex is in, by where it lies in the sheet; empty ones aren't numbered. */
function blocksOf(uv: ArrayLike<number>): Int32Array {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (let i = 0; i < uv.length; i += 2) {
    x0 = Math.min(x0, uv[i]!)
    x1 = Math.max(x1, uv[i]!)
    y0 = Math.min(y0, uv[i + 1]!)
    y1 = Math.max(y1, uv[i + 1]!)
  }
  const number = new Int32Array(BLOCKS * BLOCKS).fill(-1)
  const out = new Int32Array(uv.length / 2)
  let count = 0
  for (let v = 0; v < out.length; v++) {
    const bx = Math.min(BLOCKS - 1, Math.floor(((uv[v * 2]! - x0) / (x1 - x0 || 1)) * BLOCKS))
    const by = Math.min(BLOCKS - 1, Math.floor(((uv[v * 2 + 1]! - y0) / (y1 - y0 || 1)) * BLOCKS))
    const b = by * BLOCKS + bx
    if (number[b]! < 0) number[b] = count++
    out[v] = number[b]!
  }
  return out
}

/** Solve a·x = b for two right-hand sides (interleaved in `b`, replaced by x); `a` is symmetric positive definite and overwritten. */
function solveDense(a: Float64Array, b: Float64Array, n: number): boolean {
  for (let j = 0; j < n; j++) {
    let d = a[j * n + j]!
    for (let k = 0; k < j; k++) d -= a[j * n + k]! ** 2
    if (!(d > 1e-12)) return false
    d = Math.sqrt(d)
    a[j * n + j] = d
    for (let i = j + 1; i < n; i++) {
      let s = a[i * n + j]!
      for (let k = 0; k < j; k++) s -= a[i * n + k]! * a[j * n + k]!
      a[i * n + j] = s / d
    }
  }
  for (let c = 0; c < 2; c++) {
    for (let i = 0; i < n; i++) {
      let s = b[i * 2 + c]!
      for (let k = 0; k < i; k++) s -= a[i * n + k]! * b[k * 2 + c]!
      b[i * 2 + c] = s / a[i * n + i]!
    }
    for (let i = n - 1; i >= 0; i--) {
      let s = b[i * 2 + c]!
      for (let k = i + 1; k < n; k++) s -= a[k * n + i]! * b[k * 2 + c]!
      b[i * 2 + c] = s / a[i * n + i]!
    }
  }
  return true
}

/** The sheet's true shape, noted triangle by triangle as it is laid: it doesn't change when the sheet relaxes. */
class SheetShape {
  readonly tri: number[] = []
  /** Each triangle flat in its own plane: x, y of its corners. */
  readonly rest: number[] = []
  /** Cotangent weight, length and edge number of the edge from each corner to the next. */
  readonly cotan: number[] = []
  readonly length: number[] = []
  readonly edgeOf: number[] = []
  /** The two ends of each edge. Two triangles share one. */
  readonly ends: number[] = []
  private known = new Map<number, number>()

  add(ids: V3, a: V3, b: V3, c: V3) {
    const p = [a, b, c]
    const e = sub(b, a)
    const d = sub(c, a)
    const el = len(e)
    const along = el > 1e-12 ? dot(d, e) / el : 0
    const out = Math.sqrt(Math.max(0, dot(d, d) - along * along))
    this.rest.push(0, 0, el, 0, along, out)
    const area2 = el * out
    for (let k = 0; k < 3; k++) {
      const next = (k + 1) % 3
      // An edge is weighted by the angle across from it.
      const o = p[(k + 2) % 3]!
      const cot = area2 > 1e-10 ? dot(sub(p[k]!, o), sub(p[next]!, o)) / area2 : 0
      this.tri.push(ids[k]!)
      this.cotan.push(Math.max(0.02, Math.min(50, cot)))
      this.length.push(len(sub(p[next]!, p[k]!)))
      const key = edgeKey(ids[k]!, ids[next]!)
      let n = this.known.get(key)
      if (n === undefined) {
        n = this.ends.length / 2
        this.ends.push(ids[k]!, ids[next]!)
        this.known.set(key, n)
      }
      this.edgeOf.push(n)
    }
  }
}

/**
 * Relaxation of the unfolded sheet, as vinyl settles: every triangle tries to
 * keep its true shape, turned however it likes, and what doesn't fit is shared
 * out (least squares). On a surface that unrolls
 * the unfolding is already exact and nothing moves. The sheet as a whole may
 * drift (see putBack). Edits `uv`; false when nothing had to move.
 */
function relaxSheet(shape: SheetShape, uv: number[], rounds: number): boolean {
  const { tri, rest, cotan, length, edgeOf, ends } = shape
  const nv = uv.length / 2
  const nt = tri.length / 3
  let strained = false
  for (let c = 0; c < nt * 3 && !strained; c++) {
    const a = tri[c]! * 2
    const b = tri[c % 3 === 2 ? c - 2 : c + 1]! * 2
    strained = Math.abs(Math.hypot(uv[a]! - uv[b]!, uv[a + 1]! - uv[b + 1]!) - length[c]!) > RELAX_STILL_MM
  }
  if (!strained) return false

  const edge = Int32Array.from(ends)
  const weight = new Float64Array(edge.length / 2)
  const diagonal = new Float64Array(nv)
  const fixed = new Uint8Array(nv)
  // One corner stands still, or the solution could lie anywhere.
  fixed[tri[0]!] = 1

  // Preconditioned conjugate gradient, for x and y at once (interleaved).
  const r = new Float64Array(nv * 2)
  const z = new Float64Array(nv * 2)
  const p = new Float64Array(nv * 2)
  const q = new Float64Array(nv * 2)
  const apply = (from: Float64Array, out: Float64Array) => {
    out.fill(0)
    for (let e = 0; e < weight.length; e++) {
      const a = edge[e * 2]! * 2
      const b = edge[e * 2 + 1]! * 2
      const w = weight[e]!
      const dx = w * (from[a]! - from[b]!)
      const dy = w * (from[a + 1]! - from[b + 1]!)
      out[a]! += dx
      out[a + 1]! += dy
      out[b]! -= dx
      out[b + 1]! -= dy
    }
  }
  const precondition = () => {
    let rz = 0
    for (let v = 0; v < nv; v++) {
      const k = fixed[v] || !diagonal[v] ? 0 : 1 / diagonal[v]!
      const rx = r[v * 2]!
      const ry = r[v * 2 + 1]!
      z[v * 2] = rx * k
      z[v * 2 + 1] = ry * k
      rz += (rx * rx + ry * ry) * k
    }
    return rz
  }
  // The sheet in blocks, each moved as one piece. A small system solved
  // exactly, it moves whole parts of the sheet at once; vertex by vertex a
  // shift takes as many steps to cross the sheet as it has triangles across.
  const block = blocksOf(uv)
  const blocks = block.reduce((most, b) => Math.max(most, b), -1) + 1
  const coarse = new Float64Array(blocks * blocks)
  const shift = new Float64Array(blocks * 2)
  const moveBlocks = (at: Float64Array) => {
    coarse.fill(0)
    for (let e = 0; e < weight.length; e++) {
      const i = block[edge[e * 2]!]!
      const j = block[edge[e * 2 + 1]!]!
      if (i === j) continue
      const w = weight[e]!
      coarse[i * blocks + i]! += w
      coarse[j * blocks + j]! += w
      coarse[i * blocks + j]! -= w
      coarse[j * blocks + i]! -= w
    }
    shift.fill(0)
    for (let v = 0; v < nv; v++) {
      shift[block[v]! * 2]! += r[v * 2]!
      shift[block[v]! * 2 + 1]! += r[v * 2 + 1]!
    }
    // The block with the corner that stands still does too.
    coarse[block[tri[0]!]! * (blocks + 1)] = 1e30
    if (!solveDense(coarse, shift, blocks)) return
    for (let v = 0; v < nv; v++) {
      if (fixed[v]) continue
      at[v * 2]! += shift[block[v]! * 2]!
      at[v * 2 + 1]! += shift[block[v]! * 2 + 1]!
    }
  }
  /** Solve for the places `at`, starting from where they are. */
  const solve = (at: Float64Array, pull: Float64Array) => {
    apply(at, q)
    for (let i = 0; i < r.length; i++) r[i] = pull[i]! - q[i]!
    if (nv > blocks * 4) {
      moveBlocks(at)
      apply(at, q)
      for (let i = 0; i < r.length; i++) r[i] = pull[i]! - q[i]!
    }
    let rz = precondition()
    p.set(z)
    const enough = rz * CG_ENOUGH
    for (let step = 0; step < CG_STEPS && rz > enough && rz > 1e-14; step++) {
      apply(p, q)
      let pq = 0
      for (let i = 0; i < p.length; i++) pq += p[i]! * q[i]!
      if (!(pq > 0)) break
      const alpha = rz / pq
      for (let i = 0; i < p.length; i++) {
        at[i]! += alpha * p[i]!
        r[i]! -= alpha * q[i]!
      }
      const next = precondition()
      const beta = next / rz
      rz = next
      for (let i = 0; i < p.length; i++) p[i] = z[i]! + beta * p[i]!
    }
  }

  const at = Float64Array.from(uv)
  const pulled = new Float64Array(nv * 2)
  for (let round = 0; round < rounds; round++) {
    pulled.fill(0)
    diagonal.fill(0)
    weight.fill(0)
    for (let t = 0; t < nt; t++) {
      // The turn that best fits this triangle's true shape to where it lies.
      let cos = 0
      let sin = 0
      let trueSize = 0
      for (let k = 0; k < 3; k++) {
        const k1 = (k + 1) % 3
        const a = tri[t * 3 + k]!
        const b = tri[t * 3 + k1]!
        const w = cotan[t * 3 + k]!
        const ex = rest[t * 6 + k * 2]! - rest[t * 6 + k1 * 2]!
        const ey = rest[t * 6 + k * 2 + 1]! - rest[t * 6 + k1 * 2 + 1]!
        const fx = at[a * 2]! - at[b * 2]!
        const fy = at[a * 2 + 1]! - at[b * 2 + 1]!
        trueSize += w * (ex * ex + ey * ey)
        cos += w * (ex * fx + ey * fy)
        sin += w * (ex * fy - ey * fx)
      }
      const l = Math.hypot(cos, sin)
      const c = l > 0 ? cos / l : 1
      const s = l > 0 ? sin / l : 0
      // How far off that shape it is, as a share of its size.
      let off = 0
      let size = 0
      for (let k = 0; k < 3; k++) {
        const k1 = (k + 1) % 3
        const a = tri[t * 3 + k]!
        const b = tri[t * 3 + k1]!
        const ex = rest[t * 6 + k * 2]! - rest[t * 6 + k1 * 2]!
        const ey = rest[t * 6 + k * 2 + 1]! - rest[t * 6 + k1 * 2 + 1]!
        off +=
          (at[a * 2]! - at[b * 2]! - (c * ex - s * ey)) ** 2 + (at[a * 2 + 1]! - at[b * 2 + 1]! - (s * ex + c * ey)) ** 2
        size += ex * ex + ey * ey
      }
      const strain = size > 1e-18 ? Math.sqrt(off / size) : 0
      // Laid larger than the surface under it, the sheet has slack there and
      // may crease. Laid smaller it is taut, and must share the stretch out.
      const slack = l > trueSize
      const pull = slack ? (CREASE_STRAIN / Math.max(CREASE_STRAIN, strain)) ** 1.5 : 1
      for (let k = 0; k < 3; k++) {
        const k1 = (k + 1) % 3
        const a = tri[t * 3 + k]!
        const b = tri[t * 3 + k1]!
        const w = cotan[t * 3 + k]! * pull
        weight[edgeOf[t * 3 + k]!]! += w
        diagonal[a]! += w
        diagonal[b]! += w
        const ex = rest[t * 6 + k * 2]! - rest[t * 6 + k1 * 2]!
        const ey = rest[t * 6 + k * 2 + 1]! - rest[t * 6 + k1 * 2 + 1]!
        const gx = w * (c * ex - s * ey)
        const gy = w * (s * ex + c * ey)
        pulled[a * 2]! += gx
        pulled[b * 2]! -= gx
        pulled[a * 2 + 1]! += gy
        pulled[b * 2 + 1]! -= gy
      }
    }
    solve(at, pulled)
    let moved = 0
    for (let i = 0; i < at.length; i++) {
      moved = Math.max(moved, Math.abs(at[i]! - uv[i]!))
      uv[i] = at[i]!
    }
    if (moved < RELAX_STILL_MM) break
  }
  return true
}

export type PatchIndex = {
  patch: SurfacePatch
  cell: number
  cols: number
  rows: number
  left: number
  bottom: number
  /** Patch triangles per bin, those laid first first. */
  bins: number[][]
}

/** Bin the patch's triangles over the sticker, `cell` mm square. */
export function indexPatch(patch: SurfacePatch, width: number, height: number, cell: number): PatchIndex {
  const left = -width / 2 - cell
  const bottom = -height / 2 - cell
  const cols = Math.max(1, Math.ceil((width + 2 * cell) / cell))
  const rows = Math.max(1, Math.ceil((height + 2 * cell) / cell))
  const bins: number[][] = Array.from({ length: cols * rows }, () => [])
  const { tri, uv } = patch
  for (let t = 0; t < tri.length / 3; t++) {
    const xs = [uv[tri[t * 3]! * 2]!, uv[tri[t * 3 + 1]! * 2]!, uv[tri[t * 3 + 2]! * 2]!]
    const ys = [uv[tri[t * 3]! * 2 + 1]!, uv[tri[t * 3 + 1]! * 2 + 1]!, uv[tri[t * 3 + 2]! * 2 + 1]!]
    const x0 = Math.max(0, Math.floor((Math.min(...xs) - left) / cell))
    const x1 = Math.min(cols - 1, Math.floor((Math.max(...xs) - left) / cell))
    const y0 = Math.max(0, Math.floor((Math.min(...ys) - bottom) / cell))
    const y1 = Math.min(rows - 1, Math.floor((Math.max(...ys) - bottom) / cell))
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) bins[y * cols + x]!.push(t)
  }
  return { patch, cell, cols, rows, left, bottom, bins }
}

/** How far outside a triangle (in barycentric terms) still counts as inside. */
const INSIDE = -1e-7

export type PatchPoint = { tri: number; a: number; b: number; c: number }

/** Barycentric coordinates of sheet point (x, y) in patch triangle t, or null when outside. */
export function insideTriangle(patch: SurfacePatch, t: number, x: number, y: number): PatchPoint | null {
  const { tri, uv } = patch
  const i = tri[t * 3]! * 2
  const j = tri[t * 3 + 1]! * 2
  const k = tri[t * 3 + 2]! * 2
  const det = (uv[j + 1]! - uv[k + 1]!) * (uv[i]! - uv[k]!) + (uv[k]! - uv[j]!) * (uv[i + 1]! - uv[k + 1]!)
  if (Math.abs(det) < 1e-12) return null
  const a = ((uv[j + 1]! - uv[k + 1]!) * (x - uv[k]!) + (uv[k]! - uv[j]!) * (y - uv[k + 1]!)) / det
  const b = ((uv[k + 1]! - uv[i + 1]!) * (x - uv[k]!) + (uv[i]! - uv[k]!) * (y - uv[k + 1]!)) / det
  const c = 1 - a - b
  return a >= INSIDE && b >= INSIDE && c >= INSIDE ? { tri: t, a, b, c } : null
}

/** The patch triangles that hold sheet point (x, y), in the order they were laid. */
export function trianglesAt(index: PatchIndex, x: number, y: number): PatchPoint[] {
  const bx = Math.floor((x - index.left) / index.cell)
  const by = Math.floor((y - index.bottom) / index.cell)
  if (bx < 0 || by < 0 || bx >= index.cols || by >= index.rows) return []
  const out: PatchPoint[] = []
  for (const t of index.bins[by * index.cols + bx]!) {
    const hit = insideTriangle(index.patch, t, x, y)
    if (hit) out.push(hit)
  }
  return out
}

/** The mesh position of a point in a patch triangle. */
export function patchPosition(patch: SurfacePatch, at: PatchPoint, out: THREE.Vector3): THREE.Vector3 {
  const { tri, xyz } = patch
  const i = tri[at.tri * 3]! * 3
  const j = tri[at.tri * 3 + 1]! * 3
  const k = tri[at.tri * 3 + 2]! * 3
  return out.set(
    at.a * xyz[i]! + at.b * xyz[j]! + at.c * xyz[k]!,
    at.a * xyz[i + 1]! + at.b * xyz[j + 1]! + at.c * xyz[k + 1]!,
    at.a * xyz[i + 2]! + at.b * xyz[j + 2]! + at.c * xyz[k + 2]!,
  )
}

/**
 * The nearest point to (x, y) on the sheet's edge, within `reach` mm, or null.
 * The sticker runs right to a rim with it, instead of stopping at the last
 * whole grid point short of it.
 */
export function nearestEdgePoint(index: PatchIndex, x: number, y: number, reach: number): { x: number; y: number } | null {
  const { patch } = index
  const { tri, uv } = patch
  let best: { x: number; y: number } | null = null
  let bestD = reach
  const x0 = Math.floor((x - reach - index.left) / index.cell)
  const x1 = Math.floor((x + reach - index.left) / index.cell)
  const y0 = Math.floor((y - reach - index.bottom) / index.cell)
  const y1 = Math.floor((y + reach - index.bottom) / index.cell)
  for (let by = Math.max(0, y0); by <= Math.min(index.rows - 1, y1); by++) {
    for (let bx = Math.max(0, x0); bx <= Math.min(index.cols - 1, x1); bx++) {
      for (const t of index.bins[by * index.cols + bx]!) {
        for (let k = 0; k < 3; k++) {
          const a = tri[t * 3 + k]! * 2
          const b = tri[t * 3 + ((k + 1) % 3)]! * 2
          const dx = uv[b]! - uv[a]!
          const dy = uv[b + 1]! - uv[a + 1]!
          const d2 = dx * dx + dy * dy
          const u = d2 > 0 ? Math.max(0, Math.min(1, ((x - uv[a]!) * dx + (y - uv[a + 1]!) * dy) / d2)) : 0
          const d = Math.hypot(x - uv[a]! - dx * u, y - uv[a + 1]! - dy * u)
          if (d > bestD) continue
          bestD = d
          best = { x: uv[a]! + dx * u, y: uv[a + 1]! + dy * u }
        }
      }
    }
  }
  return best
}

/**
 * Per sticker cell, how many layers of the same sticker lie under it: where
 * the sheet went all the way round a part, the same bit of surface is in it
 * twice. Laid like vinyl: outward from the placement point, the -x half first
 * and the +x half after it (likewise for y), so where two ends meet the +x
 * end lies wholly on top.
 */
export function sheetLaps(
  index: PatchIndex,
  gridW: number,
  gridH: number,
  width: number,
  height: number,
): Uint8Array {
  const layers = new Uint8Array(gridW * gridH)
  const { patch } = index
  const { piece, tri, uv } = patch
  const byPiece = new Map<number, number[]>()
  let twice = false
  piece.forEach((f, t) => {
    const list = byPiece.get(f)
    if (list) {
      list.push(t)
      twice = true
    } else byPiece.set(f, [t])
  })
  if (!twice) return layers

  const order = (x: number, y: number) =>
    Math.abs(x) + (x >= 0 ? width : 0) + Math.abs(y) + (y < 0 ? height : 0)
  const cells: { i: number; x: number; y: number; at: PatchPoint; order: number }[] = []
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const x = ((gx + 0.5) / gridW - 0.5) * width
      const y = (0.5 - (gy + 0.5) / gridH) * height
      const at = trianglesAt(index, x, y)[0]
      if (at) cells.push({ i: gy * gridW + gx, x, y, at, order: order(x, y) })
    }
  }
  cells.sort((p, q) => p.order - q.order)
  for (const cell of cells) {
    for (const t of byPiece.get(piece[cell.at.tri]!)!) {
      if (t === cell.at.tri) continue
      // The same spot of the surface, in the other layer of the sheet.
      const at = (axis: 0 | 1) =>
        cell.at.a * uv[tri[t * 3]! * 2 + axis]! +
        cell.at.b * uv[tri[t * 3 + 1]! * 2 + axis]! +
        cell.at.c * uv[tri[t * 3 + 2]! * 2 + axis]!
      const x = at(0)
      const y = at(1)
      if (Math.abs(x) >= width / 2 || Math.abs(y) >= height / 2 || order(x, y) >= cell.order) continue
      const gx = Math.floor((x / width + 0.5) * gridW)
      const gy = Math.floor((0.5 - y / height) * gridH)
      layers[cell.i] = Math.max(layers[cell.i]!, Math.min(255, layers[gy * gridW + gx]! + 1))
    }
  }
  return layers
}
