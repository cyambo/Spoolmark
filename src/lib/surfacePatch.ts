import * as THREE from 'three'
import type { SurfaceGraph } from './surfaceGraph'

/**
 * Wrap over a bumpy surface: flatten the patch of mesh under the sticker into
 * the sticker's plane, then read every grid point from that one flattening.
 *
 * Walking column by column (see stickerWrap.ts) is exact on a cylinder or a
 * box, but on folds the columns drift apart and cross, and the image tears
 * into shreds. Here neighboring grid points always land on neighboring spots
 * of the surface, whatever its shape. The flattening keeps triangles as close
 * to their real size as it can (as-rigid-as-possible, Liu et al. 2008),
 * starting from a discrete exponential map around the click.
 */

export type PatchStart = {
  face: number
  p: THREE.Vector3
  /** Sticker +x and +y in the clicked face. */
  tx: THREE.Vector3
  ty: THREE.Vector3
}

export type PatchSample = { point: THREE.Vector3; normal: THREE.Vector3; face: number }

/** Past this many faces the patch is too big to flatten while someone waits. */
const MAX_PATCH_FACES = 120_000
/** The patch reaches this much further than the sticker's corners. */
const MARGIN = 1.2
const ARAP_ROUNDS = 20
const CG_STEPS = 15
/** Rounds × vertices of flattening work at most, so huge patches stay quick. */
const ARAP_BUDGET = 100_000

type Patch = {
  /** Graph face ids. */
  faces: number[]
  /** Per patch face, its three local vertex ids. */
  tri: Int32Array
  /** Local vertex positions (n * 3). */
  pos: Float64Array
}

/** The faces connected to the click within `radius` (straight-line) of it. */
function collect(graph: SurfaceGraph, start: PatchStart, radius: number): Patch | null {
  const { neighbor, corner, cornerPos, centroid, radius: faceRadius } = graph
  const seen = new Set<number>([start.face])
  const faces = [start.face]
  for (let q = 0; q < faces.length; q++) {
    const f = faces[q]!
    for (let k = 0; k < 3; k++) {
      const g = neighbor[f * 3 + k]!
      if (g < 0 || g >= graph.faceCount || seen.has(g)) continue
      seen.add(g)
      const d = Math.hypot(
        centroid[g * 3]! - start.p.x,
        centroid[g * 3 + 1]! - start.p.y,
        centroid[g * 3 + 2]! - start.p.z,
      )
      if (d - faceRadius[g]! > radius) continue
      faces.push(g)
      if (faces.length > MAX_PATCH_FACES) return null
    }
  }
  const local = new Map<number, number>()
  const tri = new Int32Array(faces.length * 3)
  const pos: number[] = []
  faces.forEach((f, i) => {
    for (let k = 0; k < 3; k++) {
      const id = corner[f * 3 + k]!
      let v = local.get(id)
      if (v === undefined) {
        v = local.size
        local.set(id, v)
        const o = f * 9 + k * 3
        pos.push(cornerPos[o]!, cornerPos[o + 1]!, cornerPos[o + 2]!)
      }
      tri[i * 3 + k] = v
    }
  })
  return { faces, tri, pos: Float64Array.from(pos) }
}

/** A minimal binary heap of (key, value) pairs. */
class Heap {
  private keys: number[] = []
  private values: number[] = []
  get size() {
    return this.keys.length
  }
  push(key: number, value: number) {
    const { keys, values } = this
    let i = keys.length
    keys.push(key)
    values.push(value)
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (keys[parent]! <= key) break
      keys[i] = keys[parent]!
      values[i] = values[parent]!
      i = parent
    }
    keys[i] = key
    values[i] = value
  }
  pop(): [number, number] {
    const { keys, values } = this
    const top: [number, number] = [keys[0]!, values[0]!]
    const key = keys.pop()!
    const value = values.pop()!
    const n = keys.length
    if (n) {
      let i = 0
      for (;;) {
        let c = i * 2 + 1
        if (c >= n) break
        if (c + 1 < n && keys[c + 1]! < keys[c]!) c++
        if (keys[c]! >= key) break
        keys[i] = keys[c]!
        values[i] = values[c]!
        i = c
      }
      keys[i] = key
      values[i] = value
    }
    return top
  }
}

function vertexNormals(patch: Patch): Float64Array {
  const { tri, pos } = patch
  const normals = new Float64Array(pos.length)
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t]! * 3
    const b = tri[t + 1]! * 3
    const c = tri[t + 2]! * 3
    const ux = pos[b]! - pos[a]!
    const uy = pos[b + 1]! - pos[a + 1]!
    const uz = pos[b + 2]! - pos[a + 2]!
    const vx = pos[c]! - pos[a]!
    const vy = pos[c + 1]! - pos[a + 1]!
    const vz = pos[c + 2]! - pos[a + 2]!
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    for (const v of [a, b, c]) {
      normals[v] = normals[v]! + nx
      normals[v + 1] = normals[v + 1]! + ny
      normals[v + 2] = normals[v + 2]! + nz
    }
  }
  for (let v = 0; v < normals.length; v += 3) {
    const len = Math.hypot(normals[v]!, normals[v + 1]!, normals[v + 2]!) || 1
    normals[v] = normals[v]! / len
    normals[v + 1] = normals[v + 1]! / len
    normals[v + 2] = normals[v + 2]! / len
  }
  return normals
}

/** Neighboring vertices of each local vertex (compressed rows). */
function adjacency(patch: Patch) {
  const n = patch.pos.length / 3
  const sets: Set<number>[] = Array.from({ length: n }, () => new Set())
  const { tri } = patch
  for (let t = 0; t < tri.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = tri[t + k]!
      const b = tri[t + ((k + 1) % 3)]!
      if (a === b) continue
      sets[a]!.add(b)
      sets[b]!.add(a)
    }
  }
  return sets
}

/** Scale of the bumps the frame is carried over (mm). */
const SMOOTH_MM = 1.5
const MAX_SMOOTH_PASSES = 60

/**
 * Normals averaged over about SMOOTH_MM. The frame is carried on these: passed
 * on across every facet of a fine, rough mesh it drifted, until parts of the
 * sheet came out turned over.
 */
function smoothed(patch: Patch, normals: Float64Array, links: Set<number>[]) {
  const { pos } = patch
  let total = 0
  let edges = 0
  links.forEach((set, v) => {
    for (const q of set) {
      total += Math.hypot(pos[q * 3]! - pos[v * 3]!, pos[q * 3 + 1]! - pos[v * 3 + 1]!, pos[q * 3 + 2]! - pos[v * 3 + 2]!)
      edges++
    }
  })
  const edge = edges ? total / edges : 1
  const passes = Math.min(MAX_SMOOTH_PASSES, Math.round((SMOOTH_MM / Math.max(1e-3, edge)) ** 2))
  let from = Float64Array.from(normals)
  let to = new Float64Array(normals.length)
  for (let pass = 0; pass < passes; pass++) {
    links.forEach((set, v) => {
      let x = from[v * 3]!
      let y = from[v * 3 + 1]!
      let z = from[v * 3 + 2]!
      for (const q of set) {
        x += from[q * 3]!
        y += from[q * 3 + 1]!
        z += from[q * 3 + 2]!
      }
      const len = Math.hypot(x, y, z) || 1
      to[v * 3] = x / len
      to[v * 3 + 1] = y / len
      to[v * 3 + 2] = z / len
    })
    ;[from, to] = [to, from]
  }
  return from
}

/**
 * Discrete exponential map (Schmidt et al. 2006): every vertex's place in the
 * sticker plane, passed outward from the click with the frame carried along,
 * and its distance over the surface.
 */
function expMap(patch: Patch, start: PatchStart, normals: Float64Array, links: Set<number>[]) {
  const { pos, tri } = patch
  const n = pos.length / 3
  const uv = new Float64Array(n * 2)
  const dist = new Float64Array(n).fill(Infinity)
  const frames = new Float64Array(n * 3) // the carried +x at each vertex
  const done = new Uint8Array(n)
  const n0 = new THREE.Vector3().crossVectors(start.tx, start.ty).normalize()
  const heap = new Heap()
  const turn = new THREE.Quaternion()
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const x = new THREE.Vector3()
  const y = new THREE.Vector3()
  const d = new THREE.Vector3()
  const normalAt = (v: number, out: THREE.Vector3) => out.fromArray(normals, v * 3)
  /** The seed's face is the patch's first, and flat: exact there. */
  for (let k = 0; k < 3; k++) {
    const v = tri[k]!
    d.fromArray(pos, v * 3).sub(start.p)
    uv[v * 2] = d.dot(start.tx)
    uv[v * 2 + 1] = d.dot(start.ty)
    dist[v] = d.length()
    turn.setFromUnitVectors(n0, normalAt(v, a))
    x.copy(start.tx).applyQuaternion(turn).toArray(frames, v * 3)
    heap.push(dist[v]!, v)
  }
  const seeded = new Set([tri[0]!, tri[1]!, tri[2]!])
  while (heap.size) {
    const [key, v] = heap.pop()
    if (done[v] || key > dist[v]!) continue
    done[v] = 1
    if (!seeded.has(v)) {
      // Agree with every neighbor already placed, the nearest counting most.
      let su = 0
      let sv = 0
      let weight = 0
      const carried = new THREE.Vector3()
      normalAt(v, b)
      for (const p of links[v]!) {
        if (!done[p] || p === v) continue
        d.set(pos[v * 3]! - pos[p * 3]!, pos[v * 3 + 1]! - pos[p * 3 + 1]!, pos[v * 3 + 2]! - pos[p * 3 + 2]!)
        const len = d.length()
        if (len < 1e-9) continue
        normalAt(p, a)
        x.fromArray(frames, p * 3)
        y.crossVectors(a, x).normalize()
        const dx = d.dot(x)
        const dy = d.dot(y)
        const flat = Math.hypot(dx, dy)
        // Keep the edge's true length: the step bends over the surface.
        const s = flat > 1e-9 ? len / flat : 0
        const w = 1 / (len * len)
        su += (uv[p * 2]! + dx * s) * w
        sv += (uv[p * 2 + 1]! + dy * s) * w
        weight += w
        turn.setFromUnitVectors(a, b)
        carried.addScaledVector(x.applyQuaternion(turn), w)
      }
      if (weight > 0) {
        uv[v * 2] = su / weight
        uv[v * 2 + 1] = sv / weight
        carried.addScaledVector(b, -carried.dot(b))
        if (carried.lengthSq() > 1e-12) carried.normalize().toArray(frames, v * 3)
      }
    }
    for (const q of links[v]!) {
      if (done[q]) continue
      const len = Math.hypot(pos[q * 3]! - pos[v * 3]!, pos[q * 3 + 1]! - pos[v * 3 + 1]!, pos[q * 3 + 2]! - pos[v * 3 + 2]!)
      if (dist[v]! + len < dist[q]!) {
        dist[q] = dist[v]! + len
        heap.push(dist[q]!, q)
      }
    }
  }
  return { uv, dist }
}

/** Move `uv` so each triangle is as near its true shape and size as it can be. */
function relax(patch: Patch, uv: Float64Array, faces: Int32Array) {
  const { pos, tri } = patch
  const n = pos.length / 3
  const m = faces.length
  // Each triangle laid flat at its true size, and its cotangent weights.
  const rest = new Float64Array(m * 6)
  const weight = new Float64Array(m * 3) // edge k runs corner k → k+1
  for (let i = 0; i < m; i++) {
    const t = faces[i]! * 3
    const a = tri[t]! * 3
    const b = tri[t + 1]! * 3
    const c = tri[t + 2]! * 3
    const ux = pos[b]! - pos[a]!
    const uy = pos[b + 1]! - pos[a + 1]!
    const uz = pos[b + 2]! - pos[a + 2]!
    const vx = pos[c]! - pos[a]!
    const vy = pos[c + 1]! - pos[a + 1]!
    const vz = pos[c + 2]! - pos[a + 2]!
    const lu = Math.hypot(ux, uy, uz)
    if (lu < 1e-9) continue
    const along = (vx * ux + vy * uy + vz * uz) / lu
    const height = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / lu
    if (height < 1e-7) continue
    const q = [0, 0, lu, 0, along, height]
    for (let k = 0; k < 6; k++) rest[i * 6 + k] = q[k]!
    for (let k = 0; k < 3; k++) {
      // The weight of edge k is the cotangent of the angle opposite it.
      const o = ((k + 2) % 3) * 2
      const p = k * 2
      const r = ((k + 1) % 3) * 2
      const ax = q[p]! - q[o]!
      const ay = q[p + 1]! - q[o + 1]!
      const bx = q[r]! - q[o]!
      const by = q[r + 1]! - q[o + 1]!
      const cot = (ax * bx + ay * by) / Math.max(1e-12, Math.abs(ax * by - ay * bx))
      // Kept positive and bounded, so the system stays solvable on slivers.
      weight[i * 3 + k] = Math.min(20, Math.max(0.02, cot / 2))
    }
  }
  const diag = new Float64Array(n)
  for (let i = 0; i < m; i++) {
    const t = faces[i]! * 3
    for (let k = 0; k < 3; k++) {
      const w = weight[i * 3 + k]!
      const p = tri[t + k]!
      const q = tri[t + ((k + 1) % 3)]!
      diag[p] = diag[p]! + w
      diag[q] = diag[q]! + w
    }
  }
  // The click's triangle holds the sheet where it was put.
  const fixed = new Uint8Array(n)
  for (let k = 0; k < 3; k++) fixed[tri[k]!] = 1
  for (let v = 0; v < n; v++) if (diag[v]! <= 0) fixed[v] = 1

  const bu = new Float64Array(n)
  const bv = new Float64Array(n)
  const apply = (x: Float64Array, out: Float64Array) => {
    out.fill(0)
    for (let i = 0; i < m; i++) {
      const t = faces[i]! * 3
      for (let k = 0; k < 3; k++) {
        const w = weight[i * 3 + k]!
        if (!w) continue
        const p = tri[t + k]!
        const q = tri[t + ((k + 1) % 3)]!
        const d = w * (x[p]! - x[q]!)
        out[p] = out[p]! + d
        out[q] = out[q]! - d
      }
    }
    for (let v = 0; v < n; v++) if (fixed[v]) out[v] = 0
  }
  const r = new Float64Array(n)
  const z = new Float64Array(n)
  const p = new Float64Array(n)
  const ap = new Float64Array(n)
  /** Jacobi conjugate gradients from where `x` is now; fixed entries stay. */
  const solve = (x: Float64Array, b: Float64Array) => {
    apply(x, ap)
    let rz = 0
    for (let v = 0; v < n; v++) {
      r[v] = fixed[v] ? 0 : b[v]! - ap[v]!
      z[v] = fixed[v] ? 0 : r[v]! / diag[v]!
      p[v] = z[v]!
      rz += r[v]! * z[v]!
    }
    for (let step = 0; step < CG_STEPS && rz > 1e-10; step++) {
      apply(p, ap)
      let pap = 0
      for (let v = 0; v < n; v++) pap += p[v]! * ap[v]!
      if (pap <= 0) break
      const alpha = rz / pap
      let next = 0
      for (let v = 0; v < n; v++) {
        x[v] = x[v]! + alpha * p[v]!
        r[v] = r[v]! - alpha * ap[v]!
        z[v] = fixed[v] ? 0 : r[v]! / diag[v]!
        next += r[v]! * z[v]!
      }
      const beta = next / rz
      rz = next
      for (let v = 0; v < n; v++) p[v] = z[v]! + beta * p[v]!
    }
  }

  const xu = new Float64Array(n)
  const xv = new Float64Array(n)
  for (let v = 0; v < n; v++) {
    xu[v] = uv[v * 2]!
    xv[v] = uv[v * 2 + 1]!
  }
  const rounds = Math.max(6, Math.min(ARAP_ROUNDS, Math.floor(ARAP_BUDGET / Math.max(1, n))))
  for (let round = 0; round < rounds; round++) {
    bu.fill(0)
    bv.fill(0)
    for (let i = 0; i < m; i++) {
      const t = faces[i]! * 3
      // The turn that best lays the flat triangle onto where it is now.
      let dot = 0
      let cross = 0
      for (let k = 0; k < 3; k++) {
        const w = weight[i * 3 + k]!
        const a = tri[t + k]!
        const b = tri[t + ((k + 1) % 3)]!
        const rx = rest[i * 6 + k * 2]! - rest[i * 6 + ((k + 1) % 3) * 2]!
        const ry = rest[i * 6 + k * 2 + 1]! - rest[i * 6 + ((k + 1) % 3) * 2 + 1]!
        const ux = xu[a]! - xu[b]!
        const uy = xv[a]! - xv[b]!
        dot += w * (rx * ux + ry * uy)
        cross += w * (rx * uy - ry * ux)
      }
      const len = Math.hypot(dot, cross)
      const c = len > 1e-12 ? dot / len : 1
      const s = len > 1e-12 ? cross / len : 0
      for (let k = 0; k < 3; k++) {
        const w = weight[i * 3 + k]!
        const a = tri[t + k]!
        const b = tri[t + ((k + 1) % 3)]!
        const rx = rest[i * 6 + k * 2]! - rest[i * 6 + ((k + 1) % 3) * 2]!
        const ry = rest[i * 6 + k * 2 + 1]! - rest[i * 6 + ((k + 1) % 3) * 2 + 1]!
        const du = w * (c * rx - s * ry)
        const dv = w * (s * rx + c * ry)
        bu[a] = bu[a]! + du
        bu[b] = bu[b]! - du
        bv[a] = bv[a]! + dv
        bv[b] = bv[b]! - dv
      }
    }
    solve(xu, bu)
    solve(xv, bv)
  }
  for (let v = 0; v < n; v++) {
    uv[v * 2] = xu[v]!
    uv[v * 2 + 1] = xv[v]!
  }
}

/**
 * Samples for the grid at sticker offsets `xs`, `ys` (mm, +y = image top), in
 * row-major order; null where the flattened surface doesn't reach. Returns
 * null when the patch is too large to flatten. With `front`, spots facing
 * away from it are left out (Don't wrap to back).
 */
export function flattenGrid(
  graph: SurfaceGraph,
  start: PatchStart,
  xs: number[],
  ys: number[],
  front: THREE.Vector3 | null,
  /** How much of the picture a grid holds together. */
  score: (samples: (PatchSample | null)[]) => number,
  /** Spots the sticker must not reach (the back of a thin part). */
  beyond: (point: THREE.Vector3, normal: THREE.Vector3) => boolean,
): (PatchSample | null)[] | null {
  const halfW = Math.max(...xs.map(Math.abs))
  const halfH = Math.max(...ys.map(Math.abs))
  const reach = Math.hypot(halfW, halfH) * MARGIN + 1
  const patch = collect(graph, start, reach)
  if (!patch) return null
  const { tri, faces } = patch
  const normals = vertexNormals(patch)
  const links = adjacency(patch)
  const { uv, dist } = expMap(patch, start, smoothed(patch, normals, links), links)

  // Only what lies within the sticker's reach over the surface takes part: the
  // ball above also holds the far wall of a fold, which is further walking.
  const kept: number[] = []
  const near = new Float64Array(faces.length)
  for (let i = 0; i < faces.length; i++) {
    const t = i * 3
    near[i] = Math.min(dist[tri[t]!]!, dist[tri[t + 1]!]!, dist[tri[t + 2]!]!)
    if (near[i]! <= reach) kept.push(i)
  }
  // Nearest the click first, so where the sheet overlaps itself that part wins.
  kept.sort((a, b) => near[a]! - near[b]!)
  const unrolled = Float64Array.from(uv)
  relax(patch, uv, Int32Array.from(kept))
  // Refining keeps sizes truer and mends a poor unrolling, but on a surface
  // folded far tighter than any flat sheet it can turn parts over: the plain
  // unrolling is kept where it holds clearly more.
  const leftOut = (point: THREE.Vector3, normal: THREE.Vector3) =>
    (!!front && normal.dot(front) < FRONT_DOT) || beyond(point, normal)
  const relaxed = raster(patch, uv, normals, kept, xs, ys, leftOut)
  const plain = raster(patch, unrolled, normals, kept, xs, ys, leftOut)
  return score(plain) > score(relaxed) * PLAIN_GAIN ? plain : relaxed
}

const PLAIN_GAIN = 1.02

/** Each grid point's spot in the flattening `uv`, in the order of `kept`. */
function raster(
  patch: Patch,
  uv: Float64Array,
  normals: Float64Array,
  kept: number[],
  xs: number[],
  ys: number[],
  leftOut: (point: THREE.Vector3, normal: THREE.Vector3) => boolean,
): (PatchSample | null)[] {
  const { tri, pos, faces } = patch
  const cols = xs.length
  const out: (PatchSample | null)[] = new Array(cols * ys.length).fill(null)
  const dx = xs.length > 1 ? (xs[xs.length - 1]! - xs[0]!) / (xs.length - 1) : 1
  const dy = ys.length > 1 ? (ys[ys.length - 1]! - ys[0]!) / (ys.length - 1) : 1
  for (const i of kept) {
    const a = tri[i * 3]!
    const b = tri[i * 3 + 1]!
    const c = tri[i * 3 + 2]!
    const ax = uv[a * 2]!
    const ay = uv[a * 2 + 1]!
    const bx = uv[b * 2]!
    const by = uv[b * 2 + 1]!
    const cx = uv[c * 2]!
    const cy = uv[c * 2 + 1]!
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    // A triangle turned over in the flattening would print mirrored.
    if (area <= 1e-12) continue
    const i0 = (Math.min(ax, bx, cx) - xs[0]!) / dx
    const i1 = (Math.max(ax, bx, cx) - xs[0]!) / dx
    const j0 = (Math.min(ay, by, cy) - ys[0]!) / dy
    const j1 = (Math.max(ay, by, cy) - ys[0]!) / dy
    const fromI = Math.max(0, Math.ceil(Math.min(i0, i1) - 1e-6))
    const toI = Math.min(cols - 1, Math.floor(Math.max(i0, i1) + 1e-6))
    const fromJ = Math.max(0, Math.ceil(Math.min(j0, j1) - 1e-6))
    const toJ = Math.min(ys.length - 1, Math.floor(Math.max(j0, j1) + 1e-6))
    for (let j = fromJ; j <= toJ; j++) {
      for (let ii = fromI; ii <= toI; ii++) {
        const k = j * cols + ii
        if (out[k]) continue
        const px = xs[ii]!
        const py = ys[j]!
        const wb = ((px - ax) * (cy - ay) - (py - ay) * (cx - ax)) / area
        const wc = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / area
        const wa = 1 - wb - wc
        if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue
        const mix = (src: Float64Array, axis: number) =>
          wa * src[a * 3 + axis]! + wb * src[b * 3 + axis]! + wc * src[c * 3 + axis]!
        const point = new THREE.Vector3(mix(pos, 0), mix(pos, 1), mix(pos, 2))
        const normal = new THREE.Vector3(mix(normals, 0), mix(normals, 1), mix(normals, 2)).normalize()
        if (leftOut(point, normal)) continue
        out[k] = { point, normal, face: faces[i]! }
      }
    }
  }
  return out
}

/** "Don't wrap to back": a fold's walls may lean back this far (cos). */
const FRONT_DOT = -0.35
