/**
 * Moving a placed sticker without the mouse: nudging it across the surface,
 * centering it, offsetting a duplicate and mirroring a copy to the other
 * side. Each works out a new point and normal on the model; the caller keeps
 * the sticker's size and settings.
 *
 * Positions and normals are in the model's file coordinates, at the current
 * model scale, as stickers store them.
 */
import * as THREE from 'three'
import type { Sticker } from '../types'
import { stickerBasis, stickerUpVector, uprightRotation } from './stickerFrame'
import { ensureBoundsTree } from './boundsTree'
import { stickerSurface } from './outerSurface'
import { wrapRotation } from './stickerSize'

type Vec3 = [number, number, number]

export type SurfaceSpot = { position: Vec3; normal: Vec3 }

export type Placement = SurfaceSpot & { rotation: number }

type Placed = Pick<Sticker, 'position' | 'normal' | 'rotation' | 'width' | 'height'>

/** A face turned further than this from the sticker's own is another side. */
const SAME_SIDE_DOT = 0.2

const vec = (v: Vec3) => new THREE.Vector3(...v)
const arr = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z]

function faceNormal(geometry: THREE.BufferGeometry, faceIndex: number): THREE.Vector3 {
  const pos = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const corner = (k: number) =>
    new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(faceIndex * 3 + k) : faceIndex * 3 + k)
  const a = corner(0)
  return corner(1).sub(a).cross(corner(2).sub(a)).normalize()
}

/**
 * The surface at a point near the model, on the side `facing` looks at.
 * It first looks straight along `facing` (as far as `reach` either way), so a
 * point beside a curve lands under or over itself; failing that, it takes the
 * nearest point on the model, if that is within reach and on the same side.
 */
export function surfaceAt(
  model: THREE.BufferGeometry,
  point: Vec3,
  facing: Vec3,
  reach: number,
): SurfaceSpot | null {
  const geometry = stickerSurface(model)
  const bvh = ensureBoundsTree(geometry)
  const p = vec(point)
  const n = vec(facing).normalize()
  const ray = new THREE.Ray(p.clone().addScaledVector(n, reach), n.clone().negate())
  let best: { point: THREE.Vector3; normal: THREE.Vector3; d: number } | null = null
  for (const hit of bvh.raycast(ray, THREE.DoubleSide, 0, reach * 2)) {
    if (hit.faceIndex == null) continue
    const normal = faceNormal(geometry, hit.faceIndex)
    if (normal.dot(n) < SAME_SIDE_DOT) continue
    const d = hit.point.distanceTo(p)
    if (!best || d < best.d) best = { point: hit.point.clone(), normal, d }
  }
  if (!best) {
    const near = bvh.closestPointToPoint(p, undefined, 0, reach)
    if (!near) return null
    const normal = faceNormal(geometry, near.faceIndex)
    if (normal.dot(n) < SAME_SIDE_DOT) return null
    best = { point: near.point.clone(), normal, d: near.distance }
  }
  return { position: arr(best.point), normal: arr(best.normal) }
}

/** The nearest point on the model to `point`, whichever side it is on. */
export function nearestSpot(model: THREE.BufferGeometry, point: Vec3): SurfaceSpot | null {
  const geometry = stickerSurface(model)
  const near = ensureBoundsTree(geometry).closestPointToPoint(vec(point))
  if (!near) return null
  return { position: arr(near.point), normal: arr(faceNormal(geometry, near.faceIndex)) }
}

/** The rotation that keeps the image's top pointing as close to `top` as the face allows. */
function rotationToward(sticker: Placed, normal: Vec3, top: Vec3): number {
  const n = vec(normal)
  const t = vec(top)
  // The old top points almost straight out of the new face: keep the spin.
  if (t.clone().addScaledVector(n, -t.dot(n)).lengthSq() < 0.01) return sticker.rotation
  return wrapRotation(uprightRotation(normal, top))
}

/**
 * Move `dx` mm to the image's right and `dy` mm toward its top, across the
 * surface. Null when there is no surface there on the same side.
 */
export function slideSticker(
  geometry: THREE.BufferGeometry,
  sticker: Placed,
  dx: number,
  dy: number,
): Placement | null {
  const top = vec(stickerUpVector(sticker.normal, sticker.rotation))
  const right = top.clone().cross(stickerBasis(vec(sticker.normal)).z)
  const to = vec(sticker.position).addScaledVector(right, dx).addScaledVector(top, dy)
  const dist = Math.hypot(dx, dy)
  const spot = surfaceAt(geometry, arr(to), sticker.normal, Math.max(dist, 3))
  // Stuck at an edge: the nearest surface is where it already is.
  if (!spot || vec(spot.position).distanceTo(vec(sticker.position)) < dist * 0.05) return null
  return { ...spot, rotation: rotationToward(sticker, spot.normal, arr(top)) }
}

/**
 * Where a duplicate goes so it doesn't land on the original: one sticker to
 * the right, else left, below or above. Null when the face has no room.
 */
export function duplicateSpot(geometry: THREE.BufferGeometry, sticker: Placed): Placement | null {
  const w = sticker.width * 1.05
  const h = sticker.height * 1.05
  const wanted = Math.min(sticker.width, sticker.height) / 4
  for (const [dx, dy] of [
    [w, 0],
    [-w, 0],
    [0, -h],
    [0, h],
  ] as const) {
    const spot = slideSticker(geometry, sticker, dx, dy)
    if (spot && vec(spot.position).distanceTo(vec(sticker.position)) >= wanted) return spot
  }
  return null
}

function boundsOf(geometry: THREE.BufferGeometry): THREE.Box3 {
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  return geometry.boundingBox!
}

/**
 * Middle of the model as seen looking straight at the sticker's face: the
 * point of the face's side that lines up with the model's center.
 */
export function centerSticker(model: THREE.BufferGeometry, sticker: Placed): Placement | null {
  const geometry = stickerSurface(model)
  const bvh = ensureBoundsTree(geometry)
  const box = boundsOf(geometry)
  const size = box.getSize(new THREE.Vector3()).length()
  const n = vec(sticker.normal).normalize()
  // The sticker's own distance out along the normal, over the model's center.
  const center = box.getCenter(new THREE.Vector3())
  const offset = vec(sticker.position).sub(center)
  const target = center.clone().addScaledVector(n, offset.dot(n))
  const ray = new THREE.Ray(target.clone().addScaledVector(n, size), n.clone().negate())
  let best: { point: THREE.Vector3; normal: THREE.Vector3; d: number } | null = null
  for (const hit of bvh.raycast(ray, THREE.DoubleSide, 0, size * 2)) {
    if (hit.faceIndex == null) continue
    const normal = faceNormal(geometry, hit.faceIndex)
    if (normal.dot(n) < SAME_SIDE_DOT) continue
    const d = hit.point.distanceTo(target)
    if (!best || d < best.d) best = { point: hit.point.clone(), normal, d }
  }
  if (!best) return null
  const top = stickerUpVector(sticker.normal, sticker.rotation)
  const normal = arr(best.normal)
  return { position: arr(best.point), normal, rotation: rotationToward(sticker, normal, top) }
}

/** The model axes a copy can be mirrored across. */
export type MirrorAxis = 0 | 1 | 2

/**
 * The sticker reflected through the plane across the middle of the model,
 * square to `axis`. 'same' when that is where it already is, null when the
 * model has no surface there (it isn't symmetrical enough).
 */
export function mirrorSpot(
  geometry: THREE.BufferGeometry,
  sticker: Placed,
  axis: MirrorAxis,
): Placement | 'same' | null {
  const box = boundsOf(geometry)
  const middle = box.getCenter(new THREE.Vector3()).getComponent(axis)
  const position = vec(sticker.position)
  position.setComponent(axis, 2 * middle - position.getComponent(axis))
  const reflect = (v: THREE.Vector3) => v.setComponent(axis, -v.getComponent(axis))
  const normal = reflect(vec(sticker.normal))
  const size = box.getSize(new THREE.Vector3()).length()
  const spot = surfaceAt(geometry, arr(position), arr(normal), Math.max(1, size * 0.05))
  if (!spot) return null
  const top = arr(reflect(vec(stickerUpVector(sticker.normal, sticker.rotation))))
  const moved = vec(spot.position).distanceTo(vec(sticker.position))
  if (moved < Math.min(sticker.width, sticker.height) / 4) return 'same'
  return { ...spot, rotation: rotationToward(sticker, spot.normal, top) }
}
