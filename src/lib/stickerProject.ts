import * as THREE from 'three'
import type { MeshBVH } from 'three-mesh-bvh'

/**
 * Project mapping: shine the sticker straight down its placement normal, the
 * way a slide projector would, and keep the surface it lands on.
 *
 * Each grid vertex has a parallel ray, starting half the sticker's size above
 * the clicked point. A ray lands where it first meets the model; whatever lies
 * behind that is in shadow. Which landings make up the sticker is then decided
 * by one rule, applied from the clicked point outward:
 *
 *   the sticker is the lit surface that faces it (within the Edge cut-off)
 *   and joins up with the clicked point, sample by sample.
 *
 * Two neighbouring samples join up when they lie within a few cells of each
 * other: the surface runs on between them, not too steep at the scale of one
 * cell. So the sticker follows bumps and sloped grooves, and stops at a wall
 * that drops away (a roof edge, a cut, a vertical slot) or turns past the Edge
 * cut-off. What lies beyond — the deck below a roof, the floor seen through a
 * window, the inside of a hollow part, a strand that only sits behind — is
 * never reached, so never covered.
 *
 * A ray that slips between two triangles (a crack) takes the surface point it
 * passed within a hair of. Cells are printed where all four of their edges
 * join up (see `projectCellSmooth`).
 *
 * This one rule replaces the measured depth bands, overhang preferences, ray
 * jitter, closest-point snaps, pinhole fills and island removal that the
 * projection used to need.
 */

/** Neighbouring samples join up within this many cells (about 75° of slope). */
export const SMOOTH_STEP_CELLS = 4
/** A ray counts as slipping through a crack when it passes this close (cells). */
const CRACK_CELLS = 0.1

export type ProjectSample = {
  point: THREE.Vector3
  /** Surface normal, turned toward the projector. */
  normal: THREE.Vector3
}

export type ProjectFrame = {
  origin: THREE.Vector3
  x: THREE.Vector3
  y: THREE.Vector3
  z: THREE.Vector3
  width: number
  height: number
}

const _ray = new THREE.Ray()
const _p = new THREE.Vector3()
const _q = new THREE.Vector3()
const _closest = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 }
const _triA = new THREE.Vector3()
const _triB = new THREE.Vector3()
const _triC = new THREE.Vector3()

function faceNormal(geometry: THREE.BufferGeometry, faceIndex: number): THREE.Vector3 {
  const pos = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const ia = index ? index.getX(faceIndex * 3) : faceIndex * 3
  const ib = index ? index.getX(faceIndex * 3 + 1) : faceIndex * 3 + 1
  const ic = index ? index.getX(faceIndex * 3 + 2) : faceIndex * 3 + 2
  _triA.fromBufferAttribute(pos, ia)
  _triB.fromBufferAttribute(pos, ib)
  _triC.fromBufferAttribute(pos, ic)
  _triB.sub(_triA)
  _triC.sub(_triA)
  return new THREE.Vector3().crossVectors(_triB, _triC).normalize()
}

/** Smooth (interpolated) normal at a ray hit, else the face normal. */
export function hitNormal(geometry: THREE.BufferGeometry, hit: THREE.Intersection): THREE.Vector3 {
  const nrm = geometry.getAttribute('normal')
  const face = hit.face
  if (nrm && face) {
    const a = new THREE.Vector3().fromBufferAttribute(nrm, face.a)
    const b = new THREE.Vector3().fromBufferAttribute(nrm, face.b)
    const c = new THREE.Vector3().fromBufferAttribute(nrm, face.c)
    const bary = hit.barycoord
    if (bary) {
      return a.multiplyScalar(bary.x).add(b.multiplyScalar(bary.y)).add(c.multiplyScalar(bary.z)).normalize()
    }
    return a.add(b).add(c).normalize()
  }
  if (face) return face.normal.clone().normalize()
  if (typeof hit.faceIndex === 'number') return faceNormal(geometry, hit.faceIndex)
  return new THREE.Vector3(0, 0, 1)
}

/** The surface point nearest the click (the click is on the surface already, give or take float error). */
function clickedSurfacePoint(bvh: MeshBVH, frame: ProjectFrame): THREE.Vector3 | null {
  return bvh.closestPointToPoint(frame.origin, _closest)?.point.clone() ?? null
}

/** Neighbouring samples that lie on one continuous, not too steep, sheet. */
export function smoothStep(a: THREE.Vector3, b: THREE.Vector3, cell: number): boolean {
  const limit = SMOOTH_STEP_CELLS * cell
  return a.distanceToSquared(b) <= limit * limit
}

/**
 * Lay the grid by parallel projection. `xs[i]` / `ys[j]` are offsets (mm) in
 * the sticker plane from the origin. Samples in row-major order
 * (j * xs.length + i); null where the sticker does not land on the surface
 * that was clicked.
 */
export function projectGrid(
  bvh: MeshBVH,
  frame: ProjectFrame,
  xs: number[],
  ys: number[],
  minFacing: number,
): (ProjectSample | null)[] {
  const geometry = bvh.geometry
  const cols = xs.length
  const rows = ys.length
  const out: (ProjectSample | null)[] = new Array(cols * rows).fill(null)
  const start = clickedSurfacePoint(bvh, frame)
  if (!start || cols < 2 || rows < 2) return out
  const cell = Math.max(Math.abs(xs[1] - xs[0]), Math.abs(ys[1] - ys[0]))

  // The projector sits half the sticker's size above the clicked point, so
  // ridges that poke up through the sticker plane are still landed on but a
  // handle or a roof far above does not shade it. Rays run out the far side of
  // the model.
  const above = Math.max(2, Math.max(frame.width, frame.height) / 2)
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const box = geometry.boundingBox!
  let below = 0
  for (let k = 0; k < 8; k++) {
    _p.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z)
    below = Math.min(below, _p.sub(frame.origin).dot(frame.z))
  }
  const reach = above - below + 1

  // Where each ray lands: the first surface it meets, if that faces the
  // sticker within the Edge cut-off. Anything further along is in shadow.
  const planeAt = (k: number, out: THREE.Vector3) =>
    out
      .copy(frame.origin)
      .addScaledVector(frame.x, xs[k % cols])
      .addScaledVector(frame.y, ys[Math.floor(k / cols)])
  const landing: (ProjectSample | null)[] = new Array(cols * rows).fill(null)
  const missed = new Uint8Array(cols * rows)
  _ray.direction.copy(frame.z).negate()
  for (let k = 0; k < cols * rows; k++) {
    planeAt(k, _ray.origin).addScaledVector(frame.z, above)
    const cast = bvh.raycastFirst(_ray, THREE.FrontSide, 0, reach)
    if (!cast?.point) {
      missed[k] = 1
      continue
    }
    const normal = hitNormal(geometry, cast)
    let facing = normal.dot(frame.z)
    // Smoothed normals can tip just past edge-on on a face that does face us.
    if (facing < 0 && facing > -0.12) {
      normal.negate()
      facing = -facing
    }
    if (facing >= minFacing) landing[k] = { point: cast.point.clone(), normal }
  }

  /** A ray that slipped between triangles: the surface point it passed by. */
  const crack = (k: number, from: ProjectSample): ProjectSample | null => {
    const depth = _q.subVectors(from.point, frame.origin).dot(frame.z)
    planeAt(k, _p).addScaledVector(frame.z, depth)
    const hit = bvh.closestPointToPoint(_p, _closest, 0, SMOOTH_STEP_CELLS * cell)
    if (!hit) return null
    _q.subVectors(hit.point, _p)
    const along = _q.dot(frame.z)
    if (_q.lengthSq() - along * along > (CRACK_CELLS * cell) ** 2) return null
    const normal = faceNormal(geometry, hit.faceIndex)
    if (normal.dot(frame.z) < 0) normal.negate()
    if (normal.dot(frame.z) < minFacing) return null
    const point = hit.point.clone()
    if (!smoothStep(from.point, point, cell)) return null
    return { point, normal }
  }

  // Seed: the landing nearest the clicked point (none if the click itself is
  // in shadow or past the cut-off).
  let seed = -1
  let best = (SMOOTH_STEP_CELLS * cell) ** 2
  for (let k = 0; k < landing.length; k++) {
    const d = landing[k]?.point.distanceToSquared(start) ?? Infinity
    if (d <= best) {
      best = d
      seed = k
    }
  }
  if (seed < 0) return out

  // Grow outward from the seed, nearest rings first, over landings that join
  // up with the neighbour they are reached from.
  out[seed] = landing[seed]
  const queue = [seed]
  for (let head = 0; head < queue.length; head++) {
    const k = queue[head]
    const from = out[k]!
    const i = k % cols
    const j = Math.floor(k / cols)
    for (const [ni, nj] of [
      [i + 1, j],
      [i - 1, j],
      [i, j + 1],
      [i, j - 1],
    ]) {
      if (ni < 0 || nj < 0 || ni >= cols || nj >= rows) continue
      const n = nj * cols + ni
      if (out[n]) continue
      let pick = landing[n]
      if (pick && !smoothStep(from.point, pick.point, cell)) pick = null
      if (!pick && missed[n]) pick = crack(n, from)
      if (!pick) continue
      out[n] = pick
      queue.push(n)
    }
  }
  return out
}

/** A projected cell is printed when all four of its edges are smooth steps. */
export function projectCellSmooth(
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  d: THREE.Vector3,
  cell: number,
): boolean {
  return smoothStep(a, b, cell) && smoothStep(b, c, cell) && smoothStep(c, d, cell) && smoothStep(d, a, cell)
}
