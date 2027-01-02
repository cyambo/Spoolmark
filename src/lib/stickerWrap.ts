import * as THREE from 'three'
import type { MeshBVH } from 'three-mesh-bvh'
import { surfaceGraph, type SurfaceGraph } from './surfaceGraph'
import { cellHash } from './cellHash'
import { withHoleLids, type LiddedGraph } from './holeLids'
import { flattenGrid } from './surfacePatch'

/**
 * Wrap mapping: lay the sticker on the surface like vinyl instead of
 * projecting it along one direction.
 *
 * The sticker's horizontal center line is a straightest geodesic from the
 * placement point; every column hangs off that line as a geodesic along the
 * sticker's vertical. On developable surfaces (cylinders, cones, box faces
 * folded over an edge) this unrolls the image without distortion, so a wide
 * sticker goes all the way round a cylinder and laps over itself on the back.
 * Holes in flat faces are spanned, not wrapped into (see holeLids.ts).
 */

/** A point traveling over the mesh with the sticker's tangent frame. */
type WalkState = {
  face: number
  p: THREE.Vector3
  /** Sticker +x and +y, transported across edges (stay in the face plane). */
  tx: THREE.Vector3
  ty: THREE.Vector3
  /** Edge of `face` we entered through (skipped when looking for the exit). */
  entry: number
  /** Distance walked so far (mm). */
  travelled: number
  /** Normals of the faces left behind recently, with where (and how far along) they were left. */
  bends: { at: number; n: THREE.Vector3; p: THREE.Vector3 }[]
  /** "Don't wrap to back" let this walk past 90°: a thin rim is just ahead. */
  pastFront?: boolean
  /** How far the surface has turned over convex edges lately (radians), and from where. */
  rimTurn: number
  rimFrom: number
}

/** The placement point and normal, for telling how high up a walk is. */
type RimCheck = { origin: THREE.Vector3; up: THREE.Vector3; reached?: boolean }

/**
 * A wrap stops where the surface folds back on itself within a short
 * distance — round the rim of a thin part (a nail, a plate, a fin) — instead of
 * crumpling over the edge onto the back. One box edge (90°) and cylinders
 * thicker than a few millimeters still wrap. Only a convex fold counts (the
 * face left behind lies behind the new one): the walls of a groove or between
 * ribs face each other, and the wrap goes on down and up them.
 */
export const FOLD_BACK_DEG = 120
export const FOLD_BACK_WINDOW_MM = 3
const FOLD_BACK_DOT = Math.cos((FOLD_BACK_DEG * Math.PI) / 180)
/** A face left this far in front of the new one (mm) makes a concave fold: a groove. */
const FOLD_CONCAVE_MM = 0.05

/**
 * With "Don't wrap to back", a wrap also stops at the rim of a hollow (a tray,
 * a box, a bowl) instead of going down its outside: where, having climbed a
 * wall, the surface turns over an edge this high or more above the placement
 * point. Lower edges (embossed text, ridges, ribs) are still
 * draped over, and a convex part lies wholly below its placement point.
 */
export const RIM_HEIGHT_MM = 3
/** How far the surface must turn over an edge, within FOLD_BACK_WINDOW_MM, to be a rim. */
export const RIM_TURN_DEG = 30
const RIM_TURN = (RIM_TURN_DEG * Math.PI) / 180

/** A stopped walk rests this far short of the edge it could not cross (mm). */
const EDGE_BACKOFF_MM = 1e-3
/**
 * A walk that stops part way to the next grid vertex puts that vertex where it
 * stopped, so the sticker reaches the rim instead of ending up to a cell short
 * of it, unless it got less than this share of the way (a sliver cell).
 */
const MIN_CLAMP_STEP = 0.2

/**
 * "Don't wrap to back" still runs on past 90° to a rim this close ahead (mm),
 * so stickers on thin curved parts reach the edge however they are placed.
 */
export const FRONT_RIM_MM = 4

export type WrapSample = {
  point: THREE.Vector3
  /** Outward normal (tx × ty). */
  normal: THREE.Vector3
  face: number
}

function cloneState(s: WalkState): WalkState {
  return {
    face: s.face,
    p: s.p.clone(),
    tx: s.tx.clone(),
    ty: s.ty.clone(),
    entry: s.entry,
    travelled: s.travelled,
    bends: s.bends.slice(),
    pastFront: s.pastFront,
    rimTurn: s.rimTurn,
    rimFrom: s.rimFrom,
  }
}

const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _c = new THREE.Vector3()
const _e = new THREE.Vector3()
const _m = new THREE.Vector3()
const _n = new THREE.Vector3()
const _t = new THREE.Vector3()

function corner(graph: SurfaceGraph, face: number, k: number, out: THREE.Vector3) {
  const o = face * 9 + (k % 3) * 3
  return out.set(graph.cornerPos[o], graph.cornerPos[o + 1], graph.cornerPos[o + 2])
}

/** Unit vector in `face`'s plane, perpendicular to edge k, pointing into the face. */
function inwardNormal(graph: SurfaceGraph, face: number, k: number, out: THREE.Vector3): boolean {
  corner(graph, face, k, _a)
  corner(graph, face, k + 1, _b)
  corner(graph, face, k + 2, _c)
  _e.subVectors(_b, _a)
  const len = _e.length()
  if (len < 1e-12) return false
  _e.multiplyScalar(1 / len)
  out.subVectors(_c, _a)
  out.addScaledVector(_e, -out.dot(_e))
  const h = out.length()
  if (h < 1e-9) return false
  out.multiplyScalar(1 / h)
  return true
}

/** Project v into the plane of `face` (keeps transported frames from drifting). */
function intoPlane(graph: SurfaceGraph, face: number, v: THREE.Vector3) {
  corner(graph, face, 0, _a)
  corner(graph, face, 1, _b)
  corner(graph, face, 2, _c)
  _n.subVectors(_b, _a).cross(_t.subVectors(_c, _a))
  const len = _n.length()
  if (len < 1e-18) return
  _n.multiplyScalar(1 / len)
  v.addScaledVector(_n, -v.dot(_n))
}

/**
 * Move `state` a distance `length` along its +x (axis 'x') or +y (axis 'y'),
 * times `sign`. Crossing an edge unfolds the frame about that edge, which is
 * exactly how a strip of tape bends over it. Returns false at an open edge,
 * where the surface folds back on itself (see FOLD_BACK_DEG), and — when
 * `front` is given — onto a face turned more than 90° away from it, unless a
 * rim lies within FRONT_RIM_MM ahead; and, with `rim`, at the rim of a hollow
 * (see RIM_HEIGHT_MM). A walk
 * that stops at such an edge leaves `state` just short of it, on the last face
 * it could walk on, so the caller can end the sticker there.
 */
function walk(
  graph: SurfaceGraph,
  state: WalkState,
  axis: 'x' | 'y',
  sign: 1 | -1,
  length: number,
  front: THREE.Vector3 | null = null,
  rim: RimCheck | null = null,
): boolean {
  let remaining = length
  const dir = new THREE.Vector3()
  const mf = new THREE.Vector3()
  const mg = new THREE.Vector3()
  const edge = new THREE.Vector3()
  for (let guard = 0; guard < 100000 && remaining > 1e-9; guard++) {
    dir.copy(axis === 'x' ? state.tx : state.ty).multiplyScalar(sign)
    const f = state.face
    // Exit edge: smallest t > 0 where p + t·dir meets an edge (not the entry).
    let bestT = Infinity
    let bestK = -1
    let bestS = 0
    // Edge we're sitting on and heading out across (walks that start on an edge).
    let onK = -1
    let onS = 0
    for (let k = 0; k < 3; k++) {
      if (k === state.entry) continue
      corner(graph, f, k, _a)
      corner(graph, f, k + 1, _b)
      _e.subVectors(_b, _a)
      // Solve p + t·dir = a + s·e in the face plane (least squares, 2×2).
      _m.subVectors(_a, state.p)
      const dd = dir.dot(dir)
      const de = dir.dot(_e)
      const ee = _e.dot(_e)
      const det = dd * ee - de * de
      if (Math.abs(det) < 1e-14 * Math.max(1, dd * ee)) continue
      const md = _m.dot(dir)
      const me = _m.dot(_e)
      const t = (md * ee - me * de) / det
      const s = (md * de - me * dd) / det
      if (s < -1e-6 || s > 1 + 1e-6) continue
      if (t <= 1e-10) {
        if (t > -1e-7 && inwardNormal(graph, f, k, mf) && dir.dot(mf) < 0) {
          onK = k
          onS = Math.min(1, Math.max(0, s))
        }
        continue
      }
      if (t < bestT) {
        bestT = t
        bestK = k
        bestS = Math.min(1, Math.max(0, s))
      }
    }
    if (bestK < 0) {
      if (onK < 0) return false
      bestK = onK
      bestS = onS
      bestT = 0
    }
    if (bestT >= remaining) {
      state.p.addScaledVector(dir, remaining)
      state.travelled += remaining
      return true
    }
    remaining -= bestT
    state.travelled += bestT
    corner(graph, f, bestK, _a)
    corner(graph, f, bestK + 1, _b)
    // Where the walk stops at this edge: just short of it, still on `f`, so a
    // grid vertex clamped here (see wrapGrid) carries f's frame and normal.
    const stopAt = state.p.clone().addScaledVector(dir, Math.max(0, bestT - EDGE_BACKOFF_MM))
    const stopTx = state.tx.clone()
    const stopTy = state.ty.clone()
    const stop = () => {
      state.face = f
      state.p.copy(stopAt)
      state.tx.copy(stopTx)
      state.ty.copy(stopTy)
      return false
    }
    state.p.copy(_a).lerp(_b, bestS)
    if (!inwardNormal(graph, f, bestK, mf)) return stop()
    let g = graph.neighbor[f * 3 + bestK]
    let gk = sharedEdge(graph, f, bestK, g)
    // Zero-area slivers (common in STLs) lie along one line: step straight
    // through them onto the next real triangle, hinging about that line.
    for (let hop = 0; gk >= 0 && !inwardNormal(graph, g, gk, mg) && hop < 16; hop++) {
      const k2 = exitThroughSliver(graph, g, gk, state.p)
      if (k2 < 0) return stop()
      const h = graph.neighbor[g * 3 + k2]
      gk = sharedEdge(graph, g, k2, h)
      g = h
    }
    if (g < 0 || gk < 0 || !inwardNormal(graph, g, gk, mg)) return stop()
    const left = new THREE.Vector3().crossVectors(state.tx, state.ty).normalize()
    edge.subVectors(_b, _a).normalize()
    // Hinge: the along-edge part stays; "leaving f" becomes "entering g".
    for (const v of [state.tx, state.ty]) {
      const along = v.dot(edge)
      const across = v.dot(mf)
      v.copy(edge).multiplyScalar(along).addScaledVector(mg, -across)
    }
    state.face = g
    state.entry = gk
    intoPlane(graph, g, state.tx)
    intoPlane(graph, g, state.ty)
    state.tx.normalize()
    state.ty.addScaledVector(state.tx, -state.ty.dot(state.tx)).normalize()
    // Fold-back check: the new face against every face left in the last few mm.
    const now = new THREE.Vector3().crossVectors(state.tx, state.ty)
    const since = state.travelled - FOLD_BACK_WINDOW_MM
    let drop = 0
    while (drop < state.bends.length && state.bends[drop].at < since) drop++
    if (drop) state.bends.splice(0, drop)
    state.bends.push({ at: state.travelled, n: left, p: state.p.clone() })
    for (const bend of state.bends) {
      if (bend.n.dot(now) >= FOLD_BACK_DOT) continue
      // Convex (round a rim): where that face was left is behind this one.
      if (_m.subVectors(bend.p, state.p).dot(now) < FOLD_CONCAVE_MM) return stop()
    }
    if (rim) {
      // Convex edges (the surface turns away from the sticker) add up over a
      // short run, so a rounded rim counts as well as a sharp one; a concave
      // edge (the foot of a wall) starts the count again.
      const turn = Math.acos(Math.min(1, Math.max(-1, left.dot(now))))
      if (now.dot(mf) < 0) {
        if (state.rimTurn === 0 || state.travelled - state.rimFrom > FOLD_BACK_WINDOW_MM) {
          state.rimTurn = 0
          state.rimFrom = state.travelled
        }
        state.rimTurn += turn
        if (state.rimTurn >= RIM_TURN && _m.subVectors(state.p, rim.origin).dot(rim.up) >= RIM_HEIGHT_MM) {
          rim.reached = true
          return stop()
        }
      } else if (turn > 1e-3) {
        state.rimTurn = 0
      }
    }
    if (front && !state.pastFront && now.dot(front) < -1e-6) {
      // Turning away from the front. On a thin part (a nail, a plate) that
      // happens just before the rim, where the fold-back check ends the walk
      // anyway: go on to the rim instead of cutting a strip off the edge.
      // Anything else (the side of a cylinder or a box) is cut here.
      const probe = cloneState(state)
      if (walk(graph, probe, axis, sign, FRONT_RIM_MM, null, rim)) return stop()
      state.pastFront = true
    }
  }
  return remaining <= 1e-9
}

/** Edge index of `g` shared with edge `k` of `f`, or −1 (also when g < 0). */
function sharedEdge(graph: SurfaceGraph, f: number, k: number, g: number): number {
  if (g < 0) return -1
  const va = graph.corner[f * 3 + k]
  const vb = graph.corner[f * 3 + ((k + 1) % 3)]
  for (let e = 0; e < 3; e++) {
    const x = graph.corner[g * 3 + e]
    const y = graph.corner[g * 3 + ((e + 1) % 3)]
    if ((x === va && y === vb) || (x === vb && y === va)) return e
  }
  return -1
}

/** In a zero-area face entered through edge `entry`, the other edge that holds `p`. */
function exitThroughSliver(graph: SurfaceGraph, face: number, entry: number, p: THREE.Vector3): number {
  let best = -1
  let bestD = Infinity
  for (let k = 0; k < 3; k++) {
    if (k === entry) continue
    corner(graph, face, k, _a)
    corner(graph, face, k + 1, _b)
    _e.subVectors(_b, _a)
    const len2 = _e.lengthSq()
    if (len2 < 1e-18) continue
    const t = Math.min(1, Math.max(0, _m.subVectors(p, _a).dot(_e) / len2))
    const d = _m.copy(_a).addScaledVector(_e, t).distanceToSquared(p)
    if (d < bestD) {
      bestD = d
      best = k
    }
  }
  return best
}

function sampleOf(state: WalkState): WrapSample {
  return {
    point: state.p.clone(),
    normal: new THREE.Vector3().crossVectors(state.tx, state.ty).normalize(),
    face: state.face,
  }
}

/**
 * Walk to every grid vertex. `xs[i]` / `ys[j]` are sticker-plane offsets (mm)
 * from the center (+y = image top). Returns samples in row-major order
 * (j * xs.length + i), null where the walk ran off an open edge.
 */
export function wrapGrid(
  bvh: MeshBVH,
  origin: THREE.Vector3,
  frame: { x: THREE.Vector3; y: THREE.Vector3; z: THREE.Vector3 },
  xs: number[],
  ys: number[],
  options?: { stopAtBack?: boolean },
): { samples: (WrapSample | null)[]; flattened: boolean } {
  const graph = withHoleLids(bvh, surfaceGraph(bvh), RIM_HEIGHT_MM)
  const near = startFace(bvh, origin, frame.z)
  if (!near) return { samples: new Array(xs.length * ys.length).fill(null), flattened: false }

  // Start frame: the sticker axes laid into the clicked face, normal outward.
  const start: WalkState = {
    face: near.faceIndex,
    p: near.point.clone(),
    tx: frame.x.clone(),
    ty: frame.y.clone(),
    entry: -1,
    travelled: 0,
    bends: [],
    rimTurn: 0,
    rimFrom: 0,
  }
  intoPlane(graph, start.face, start.tx)
  if (start.tx.lengthSq() < 1e-12) {
    // Clicked face is perpendicular to the sticker x axis: fall back to y × n.
    start.tx.copy(frame.y).cross(frame.z)
    intoPlane(graph, start.face, start.tx)
  }
  start.tx.normalize()
  start.ty.copy(frame.z).cross(start.tx)
  intoPlane(graph, start.face, start.ty)
  start.ty.addScaledVector(start.tx, -start.ty.dot(start.tx)).normalize()
  // Keep the image facing out: tx × ty must agree with the placement normal.
  corner(graph, start.face, 0, _a)
  corner(graph, start.face, 1, _b)
  corner(graph, start.face, 2, _c)
  _n.subVectors(_b, _a).cross(_t.subVectors(_c, _a))
  if (_n.dot(frame.z) < 0) _n.negate()
  if (_t.crossVectors(start.tx, start.ty).dot(_n) < 0) start.ty.negate()

  // "Don't wrap to back": stop where the surface faces away from the placement.
  const front = options?.stopAtBack ? frame.z.clone().normalize() : null
  // ...and at the rim of a hollow, rather than going down its outside.
  const rim: RimCheck | null = front ? { origin: start.p.clone(), up: front } : null
  const overHole = new Map<number, WrapSample>()
  const out = walkGrid(graph, start, xs, ys, 'x', front, rim, overHole)
  // Ribs run along y, so where a rim crosses the grid at a slant they end a
  // column at a time and leave a staircase of missing corners along it. The
  // same walk with the axes swapped (spine along y, ribs along x) ends rows
  // there instead: it fills those corners, and nothing the first walk reached.
  if (!out.every(Boolean)) {
    const across = walkGrid(graph, start, xs, ys, 'y', front, rim, overHole)
    for (let k = 0; k < out.length; k++) if (!out[k]) out[k] = across[k]
  }
  // Walked column by column, a bumpy surface tears the sheet into shreds.
  // There the surface under the sticker is flattened whole instead, if that
  // keeps more of the picture. A sheet that really goes round the part and
  // laps itself stays: flattening lays each spot down once, so it comes out
  // smaller there.
  // (A flattening doesn't know where "Don't wrap to back" ends at a hollow's
  // rim, so a walk that stopped at one stays.)
  const walked = usableCells(out, xs, ys)
  if (walked.usable < (1 - BROKEN_LIMIT) * walked.full && !rim?.reached) {
    const score = (samples: (WrapSample | null)[]) => usableCells(samples, xs, ys).usable
    const beyond = backOfThinPart(bvh, start)
    const flat = flattenGrid(graph, start, xs, ys, front, score, beyond)
    let best = walked.usable
    let other: (WrapSample | null)[] | null = null
    // Cells of the sticker that lie on the model at all, as far as either saw.
    let onModel = walked.full
    if (flat) {
      const flattened = usableCells(flat, xs, ys)
      onModel = Math.max(onModel, flattened.full)
      if (flattened.usable > FLATTEN_GAIN * best) {
        best = flattened.usable
        other = flat
      }
    }
    // Where folds are too tight to flatten, a sheet grown outward from the
    // click can still hold more.
    // (Only then: growing costs about as much again as flattening.)
    if (best < REGROW_BELOW * onModel) {
      const grown = regrow(bvh, graph, start, xs, ys, front, rim).map((sample) =>
        sample && beyond(sample.point, sample.normal) ? null : sample,
      )
      if (score(grown) > REGROW_GAIN * best) other = grown
    }
    if (other) return { samples: other, flattened: true }
  }
  snapToRims(graph, out, overHole, xs, ys)
  return { samples: out, flattened: false }
}

/**
 * Two neighboring grid points can't be further apart over a surface than they
 * are in the image, so a pair this many times further is a tear.
 */
const TORN_RATIO = 1.6
/** Share of torn or folded cells above which the surface is flattened. */
const BROKEN_LIMIT = 0.005
/** How many times more whole cells the flattened sheet needs to be used. */
const FLATTEN_GAIN = 1.02
/** How many times more whole cells the regrown sheet needs to be used. */
const REGROW_GAIN = 1.15
const REGROW_BELOW = 0.75
/** Evening passes over a regrown sheet. */
const EVEN_PASSES = 6

/** The share of neighboring grid points that have been pulled apart. */
export function tornShare(out: ({ point: THREE.Vector3 } | null)[], xs: number[], ys: number[]) {
  let pairs = 0
  let torn = 0
  const check = (a: number, b: number, nominal: number) => {
    if (!out[a] || !out[b]) return
    pairs++
    if (out[a].point.distanceTo(out[b].point) > TORN_RATIO * nominal) torn++
  }
  for (let j = 0; j < ys.length; j++) {
    for (let i = 0; i < xs.length; i++) {
      const k = j * xs.length + i
      if (i + 1 < xs.length) check(k, k + 1, Math.abs(xs[i + 1] - xs[i]))
      if (j + 1 < ys.length) check(k, k + xs.length, Math.abs(ys[j + 1] - ys[j]))
    }
  }
  return pairs ? torn / pairs : 0
}

/**
 * Of the cells with all four corners on the surface (`full`), how many come
 * out in one piece (`usable`): not torn, folded over or crumpled.
 */
function usableCells(out: (WrapSample | null)[], xs: number[], ys: number[]) {
  const cols = xs.length
  const gridW = cols - 1
  const gridH = ys.length - 1
  const { crumpled } = wrapLayout(out, gridW, gridH, Math.abs(xs[gridW]! - xs[0]!), Math.abs(ys[gridH]! - ys[0]!))
  const across = new THREE.Vector3()
  const other = new THREE.Vector3()
  let full = 0
  let usable = 0
  for (let j = 0; j < gridH; j++) {
    for (let i = 0; i < gridW; i++) {
      const k = j * cols + i
      const a = out[k]
      const b = out[k + 1]
      const c = out[k + cols + 1]
      const d = out[k + cols]
      if (!a || !b || !c || !d) continue
      full++
      if (crumpled[j * gridW + i]) continue
      const w = TORN_RATIO * Math.abs(xs[i + 1]! - xs[i]!)
      const h = TORN_RATIO * Math.abs(ys[j + 1]! - ys[j]!)
      if (
        a.point.distanceTo(b.point) > w ||
        d.point.distanceTo(c.point) > w ||
        a.point.distanceTo(d.point) > h ||
        b.point.distanceTo(c.point) > h
      ) {
        continue
      }
      across.subVectors(c.point, a.point).cross(other.subVectors(d.point, b.point))
      if (across.dot(a.normal) + across.dot(b.normal) + across.dot(c.normal) + across.dot(d.normal) > 0) continue
      usable++
    }
  }
  return { full, usable }
}

/**
 * The grid for a bumpy surface, where the columns' separate walks drift apart
 * and tear the image into streaks. The sheet grows outward from the click
 * instead: every point is walked to from each neighbor already laid, and put
 * where they agree, then the whole sheet is evened out.
 */
function regrow(
  bvh: MeshBVH,
  graph: LiddedGraph,
  start: WalkState,
  xs: number[],
  ys: number[],
  front: THREE.Vector3 | null,
  rim: RimCheck | null,
): (WrapSample | null)[] {
  const cols = xs.length
  const count = cols * ys.length
  const states: (WalkState | null)[] = new Array(count).fill(null)
  const nearest = (values: number[]) => values.reduce((best, v, i) => (Math.abs(v) < Math.abs(values[best]) ? i : best), 0)
  const ci = nearest(xs)
  const cj = nearest(ys)
  const center = cloneState(start)
  if (xs[ci]) walk(graph, center, 'x', xs[ci] > 0 ? 1 : -1, Math.abs(xs[ci]), front, rim)
  center.entry = -1
  if (ys[cj]) walk(graph, center, 'y', ys[cj] > 0 ? 1 : -1, Math.abs(ys[cj]), front, rim)
  states[cj * cols + ci] = center

  const normalOf = (s: WalkState) => new THREE.Vector3().crossVectors(s.tx, s.ty).normalize()
  /** `point` put on the surface, as a state like `like` with these axes. */
  const settle = (point: THREE.Vector3, tx: THREE.Vector3, ty: THREE.Vector3, like: WalkState): WalkState | null => {
    const hit = bvh.closestPointToPoint(point)
    if (!hit) return null
    const n = new THREE.Vector3().crossVectors(tx, ty)
    const state = cloneState(like)
    state.face = hit.faceIndex
    state.p.copy(hit.point)
    state.tx.copy(tx)
    state.ty.copy(ty)
    state.entry = -1
    state.bends = []
    intoPlane(graph, state.face, state.tx)
    intoPlane(graph, state.face, state.ty)
    if (state.tx.lengthSq() < 1e-8) return null
    state.tx.normalize()
    state.ty.addScaledVector(state.tx, -state.ty.dot(state.tx)).normalize()
    // Across a thin part the closest face can be the back of it.
    return normalOf(state).dot(n.normalize()) > 0 ? state : null
  }
  const neighbors = (k: number) => {
    const i = k % cols
    const j = (k - i) / cols
    const list: number[] = []
    if (i > 0) list.push(k - 1)
    if (i + 1 < cols) list.push(k + 1)
    if (j > 0) list.push(k - cols)
    if (j + 1 < ys.length) list.push(k + cols)
    return list
  }

  // Nearest the click first, so each point has laid neighbors on its inner side.
  const order = Array.from({ length: count }, (_, k) => k).sort((a, b) => {
    const d = (k: number) => Math.hypot(xs[k % cols] - xs[ci], ys[Math.floor(k / cols)] - ys[cj])
    return d(a) - d(b)
  })
  for (const k of order) {
    if (states[k]) continue
    const point = new THREE.Vector3()
    const tx = new THREE.Vector3()
    const ty = new THREE.Vector3()
    let like: WalkState | null = null
    let found = 0
    for (const from of neighbors(k)) {
      const at = states[from]
      if (!at) continue
      const dx = xs[k % cols] - xs[from % cols]
      const dy = ys[Math.floor(k / cols)] - ys[Math.floor(from / cols)]
      const step = cloneState(at)
      const axis = dx ? 'x' : 'y'
      const move = dx || dy
      if (!walk(graph, step, axis, move > 0 ? 1 : -1, Math.abs(move), front, rim)) continue
      if (step.face >= graph.faceCount) continue
      point.add(step.p)
      tx.add(step.tx)
      ty.add(step.ty)
      like ??= step
      // Two are enough to agree on, and more walks only cost time.
      if (++found === 2) break
    }
    if (!like) continue
    states[k] = settle(point.divideScalar(found), tx, ty, like) ?? like
  }

  // Even out the spacing: each point with all its neighbors moves to their middle.
  for (let pass = 0; pass < EVEN_PASSES; pass++) {
    for (const k of order) {
      const state = states[k]
      const around = neighbors(k)
      if (!state || around.length < 4 || around.some((n) => !states[n])) continue
      const point = new THREE.Vector3()
      for (const n of around) point.add(states[n]!.p)
      states[k] = settle(point.divideScalar(4), state.tx, state.ty, state) ?? state
    }
  }
  return states.map((state) => (state ? sampleOf(state) : null))
}

/** A spot facing this far from the click (cos) may be round the back. */
const AWAY_DOT = -0.4

/**
 * Whether a spot is the back of the part clicked on (a nail's or a plate's
 * underside): it faces away, with the front just behind it. The walked sheet
 * stops at such a rim, so the flattened one must too. A groove's far wall
 * also faces away, but has more than a thin part's thickness behind it.
 */
function backOfThinPart(bvh: MeshBVH, start: WalkState) {
  const up = new THREE.Vector3().crossVectors(start.tx, start.ty).normalize()
  const ray = new THREE.Ray()
  return (point: THREE.Vector3, normal: THREE.Vector3) => {
    if (normal.dot(up) >= AWAY_DOT) return false
    ray.direction.copy(normal).negate()
    ray.origin.copy(point).addScaledVector(ray.direction, 0.01)
    const through = bvh.raycastFirst(ray, THREE.DoubleSide, 0, FOLD_BACK_WINDOW_MM)
    return !!through?.face && through.face.normal.dot(up) > 0.7
  }
}

/**
 * A grid point just over a hole, next to one on the surface, moves to the
 * hole's rim, so the sticker's edge follows the rim instead of stepping along
 * the grid up to a cell short of it.
 */
function snapToRims(
  graph: LiddedGraph,
  out: (WrapSample | null)[],
  overHole: Map<number, WrapSample>,
  xs: number[],
  ys: number[],
) {
  const cols = xs.length
  const reach = 1.5 * Math.max(Math.abs(xs[1] - xs[0]), Math.abs(ys[1] - ys[0]))
  const line = new THREE.Line3()
  const q = new THREE.Vector3()
  const moved: [number, WrapSample][] = []
  for (const [k, sample] of overHole) {
    if (out[k]) continue
    const i = k % cols
    const j = Math.floor(k / cols)
    let beside = false
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (i + di >= 0 && i + di < cols && j + dj >= 0 && j + dj < ys.length) beside ||= !!out[k + dj * cols + di]
      }
    }
    if (!beside) continue
    const loop = graph.rims[sample.face - graph.faceCount]
    let best = reach
    const point = new THREE.Vector3()
    for (let e = 0; e < loop.length; e++) {
      line.set(loop[e], loop[(e + 1) % loop.length]).closestPointToPoint(sample.point, true, q)
      const d = q.distanceTo(sample.point)
      if (d < best) {
        best = d
        point.copy(q)
      }
    }
    if (best < reach) moved.push([k, { ...sample, point }])
  }
  for (const [k, sample] of moved) out[k] = sample
}

/**
 * Where the wrap starts: the face the click came down on. A click on an edge
 * is as close to the faces either side; the one facing the placement normal
 * is the one clicked (closest point alone can pick the wall below a rim, and
 * then the walk sets off down the wall).
 */
function startFace(bvh: MeshBVH, origin: THREE.Vector3, normal: THREE.Vector3) {
  const near = bvh.closestPointToPoint(origin)
  if (!near) return null
  const lift = Math.max(1e-3, near.distance * 2)
  const ray = new THREE.Ray(origin.clone().addScaledVector(normal, lift), normal.clone().negate())
  const hit = bvh.raycastFirst(ray, THREE.DoubleSide)
  if (hit?.faceIndex != null && hit.point.distanceTo(near.point) < lift * 2) {
    return { faceIndex: hit.faceIndex, point: hit.point }
  }
  return near
}

/** Visit offsets in walking order from 0 outward, on one side. */
function outward(values: number[], positive: boolean) {
  return values
    .map((v, i) => ({ v, i }))
    .filter(({ v }) => (positive ? v >= 0 : v < 0))
    .sort((p, q) => Math.abs(p.v) - Math.abs(q.v))
}

/**
 * One wrap of the grid: a spine through the center along `spineAxis`, and a
 * rib off every spine point along the other axis. Samples in row-major order
 * (j * xs.length + i).
 */
function walkGrid(
  graph: LiddedGraph,
  start: WalkState,
  xs: number[],
  ys: number[],
  spineAxis: 'x' | 'y',
  front: THREE.Vector3 | null,
  rim: RimCheck | null,
  overHole: Map<number, WrapSample>,
): (WrapSample | null)[] {
  const out: (WrapSample | null)[] = new Array(xs.length * ys.length).fill(null)
  const ribAxis = spineAxis === 'x' ? 'y' : 'x'
  const along = spineAxis === 'x' ? xs : ys
  const across = spineAxis === 'x' ? ys : xs
  const index = (a: number, b: number) => (spineAxis === 'x' ? b * xs.length + a : a * xs.length + b)

  /**
   * Walk from `from` through `offsets` (one side, nearest first), calling
   * `visit` at each. A walk that stops part way to an offset (a rim, an open
   * edge, the back) ends there instead of a whole cell short of it.
   */
  const run = (
    from: WalkState,
    axis: 'x' | 'y',
    positive: boolean,
    offsets: { v: number; i: number }[],
    visit: (i: number, state: WalkState) => void,
  ) => {
    const state = cloneState(from)
    let at = 0
    for (const { v, i } of offsets) {
      const was = state.p.clone()
      const step = Math.abs(v) - at
      if (!walk(graph, state, axis, positive ? 1 : -1, step, front, rim)) {
        if (state.p.distanceTo(was) > MIN_CLAMP_STEP * step) visit(i, cloneState(state))
        return
      }
      at = Math.abs(v)
      visit(i, cloneState(state))
    }
  }

  const spine = new Array<WalkState | null>(along.length).fill(null)
  for (const positive of [true, false]) {
    run(start, spineAxis, positive, outward(along, positive), (a, state) => {
      spine[a] = state
    })
  }
  for (let a = 0; a < along.length; a++) {
    const point = spine[a]
    if (!point) continue
    const rib = cloneState(point)
    // A rib starts on the spine: the spine's entry edge means nothing here.
    // pastFront carries over: a spine point taken on to a rim is beside that
    // rim, and its rib runs along it.
    rib.entry = -1
    rib.travelled = 0
    rib.bends = []
    rib.rimTurn = 0
    for (const positive of [true, false]) {
      run(rib, ribAxis, positive, outward(across, positive), (b, state) => {
        // Over a hole's lid there is nothing to print on (but see snapToRims).
        if (state.face < graph.faceCount) out[index(a, b)] = sampleOf(state)
        else overHole.set(index(a, b), sampleOf(state))
      })
    }
  }
  return out
}

/** How far a sheet's normal must turn between two cells for one to lap the other. */
const MIN_LAP_TURN = 1.5 * Math.PI

type LayoutHit = { point: THREE.Vector3; normal: THREE.Vector3 } | null

/**
 * Overlap layer per cell (0 = on the model, 1 = lapping over one layer of
 * itself, …). Cells are laid in order of how far the wrap traveled to reach
 * them; a cell lands on top of any earlier cell of the same sticker that sits
 * at the same spot facing the same way.
 */
export function wrapOverlapLayers(
  hits: LayoutHit[],
  gridW: number,
  gridH: number,
  width: number,
  height: number,
): Uint8Array {
  return wrapLayout(hits, gridW, gridH, width, height).layers
}

/**
 * How a wrap lies on the model, per cell: `layers` as in wrapOverlapLayers,
 * and `crumpled` = 1 where the cell lands on an earlier part of the same
 * sticker without going round the part to get there. That happens in inside
 * corners (a tray, a box): a sheet climbs one wall from the floor and also
 * comes round the corner from the next wall, so two parts of the image meet on
 * the same face. Vinyl would crease there; printed, the two sheets cut into
 * each other and show as specks of both colors. The part laid first (nearer
 * the placement point) stays and the crumpled cells are left out.
 */
export function wrapLayout(
  hits: LayoutHit[],
  gridW: number,
  gridH: number,
  width: number,
  height: number,
): { layers: Uint8Array; crumpled: Uint8Array } {
  const layers = new Uint8Array(gridW * gridH)
  const crumpled = new Uint8Array(gridW * gridH)
  const cols = gridW + 1
  const cellW = width / gridW
  const cellH = height / gridH
  type Cell = { index: number; gx: number; gy: number; c: THREE.Vector3; n: THREE.Vector3; order: number }
  const cells: Cell[] = []
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const corners = [
        hits[gy * cols + gx],
        hits[gy * cols + gx + 1],
        hits[(gy + 1) * cols + gx],
        hits[(gy + 1) * cols + gx + 1],
      ]
      if (corners.some((h) => !h)) continue
      const c = new THREE.Vector3()
      const n = new THREE.Vector3()
      for (const h of corners) {
        c.add(h!.point)
        n.add(h!.normal)
      }
      c.multiplyScalar(0.25)
      n.normalize()
      // Laying order, as with vinyl: from the placement point outward, the
      // -x half first and the +x half after it (likewise for y), so where
      // the two ends meet the +x end lies wholly on top of the -x end.
      const du = ((gx + 0.5) / gridW - 0.5) * width
      const dv = ((gy + 0.5) / gridH - 0.5) * height
      const order = Math.abs(du) + (du >= 0 ? width : 0) + Math.abs(dv) + (dv >= 0 ? height : 0)
      cells.push({ index: gy * gridW + gx, gx, gy, c, n, order })
    }
  }
  if (!cells.length) return { layers, crumpled }

  // A lap means the sheet went round the part between the two cells, so its
  // normal turned all the way round on the way. Where a wrap bunches up on a
  // tight rim, cells a few apart land on the same spot facing the same way
  // without going round anything: those are a crumple, not a lap, and lifting
  // them left blocks of the sticker standing off the model.
  const normalAt: (THREE.Vector3 | undefined)[] = new Array(gridW * gridH)
  for (const cell of cells) normalAt[cell.index] = cell.n
  const turnsRound = (a: Cell, b: Cell) => {
    const steps = Math.max(Math.abs(b.gx - a.gx), Math.abs(b.gy - a.gy))
    let turned = 0
    let prev = a.n
    for (let s = 1; s <= steps; s++) {
      const gx = Math.round(a.gx + ((b.gx - a.gx) * s) / steps)
      const gy = Math.round(a.gy + ((b.gy - a.gy) * s) / steps)
      const n = normalAt[gy * gridW + gx]
      if (!n) continue
      turned += Math.acos(Math.min(1, Math.max(-1, prev.dot(n))))
      if (turned >= MIN_LAP_TURN) return true
      prev = n
    }
    return false
  }

  // Two sheets overlap when cell centers are within about half a cell.
  const radius = 0.6 * Math.hypot(cellW, cellH)
  const hashSize = radius
  const grid = new Map<number, Cell[]>()
  const placed = (cell: Cell) => {
    const k = cellHash(
      Math.floor(cell.c.x / hashSize),
      Math.floor(cell.c.y / hashSize),
      Math.floor(cell.c.z / hashSize),
    )
    const list = grid.get(k)
    if (list) list.push(cell)
    else grid.set(k, [cell])
  }
  cells.sort((p, q) => p.order - q.order)
  // Cells this close in the grid are neighbors on one sheet, not an overlap.
  const nearCells = 3
  for (const cell of cells) {
    const hx = Math.floor(cell.c.x / hashSize)
    const hy = Math.floor(cell.c.y / hashSize)
    const hz = Math.floor(cell.c.z / hashSize)
    let layer = 0
    let crumple = false
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const list = grid.get(cellHash(hx + dx, hy + dy, hz + dz))
          if (!list) continue
          for (const other of list) {
            if (Math.abs(other.gx - cell.gx) <= nearCells && Math.abs(other.gy - cell.gy) <= nearCells) {
              continue
            }
            // Under the layer this cell already has, neither answer below
            // changes anything, and walking to find it out is the slow part.
            if (layers[other.index] < layer) continue
            if (other.n.dot(cell.n) < 0.5) continue
            if (other.c.distanceToSquared(cell.c) > radius * radius) continue
            if (!turnsRound(other, cell)) {
              // Same layer, same spot, no lap: a crumple (see wrapLayout).
              if (layers[other.index] === layer) crumple = true
              continue
            }
            if (layers[other.index] + 1 <= layer) continue
            layer = layers[other.index] + 1
          }
        }
      }
    }
    if (crumple && layer === 0) {
      // Left out, and not placed: later cells meet the part that stays.
      crumpled[cell.index] = 1
      continue
    }
    layers[cell.index] = Math.min(255, layer)
    placed(cell)
  }
  return { layers, crumpled }
}
