/**
 * Moving a placed sticker without the mouse: nudging it across the surface and
 * offsetting a duplicate or sending it to typed coordinates. Each works out a new point and normal on the model; the caller keeps
 * the sticker's size and settings.
 *
 * Positions and normals are in the model's file coordinates, at the current
 * model scale, as stickers store them.
 */
import * as THREE from 'three'
import type { Sticker } from '../types'
import { stickerBasis, stickerUpVector, uprightRotation } from './stickerFrame'
import { normalRadiusMm, placementNormal } from './placementNormal'
import { ensureBoundsTree } from './stickerProjection'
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
  geometry: THREE.BufferGeometry,
  point: Vec3,
  facing: Vec3,
  reach: number,
  /** The sticker's size (mm): the spot faces as the surface under it does. */
  sizeMm?: number,
): SurfaceSpot | null {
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
  const normal =
    sizeMm === undefined ? best.normal : placementNormal(bvh, best.point, best.normal, normalRadiusMm(sizeMm))
  return { position: arr(best.point), normal: arr(normal) }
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
  const spot = surfaceAt(geometry, arr(to), sticker.normal, Math.max(dist, 3), Math.max(sticker.width, sticker.height))
  // Stuck at an edge: the nearest surface is where it already is.
  if (!spot || vec(spot.position).distanceTo(vec(sticker.position)) < dist * 0.05) return null
  return { ...spot, rotation: rotationToward(sticker, spot.normal, arr(top)) }
}

/**
 * A sticker sent to typed coordinates, which are rarely exactly on the model:
 * the surface under or over the point on its own side, else the nearest point
 * of any side. Null only for a model with no surface.
 */
export function moveStickerTo(geometry: THREE.BufferGeometry, sticker: Placed, point: Vec3): Placement | null {
  geometry.computeBoundingBox()
  const box = geometry.boundingBox!
  // Far enough to reach across the model from wherever the point is.
  const reach = box.getSize(new THREE.Vector3()).length() + box.distanceToPoint(vec(point))
  let spot = surfaceAt(geometry, point, sticker.normal, reach, Math.max(sticker.width, sticker.height))
  if (!spot) {
    const near = ensureBoundsTree(geometry).closestPointToPoint(vec(point))
    if (!near) return null
    spot = { position: arr(near.point), normal: arr(faceNormal(geometry, near.faceIndex)) }
  }
  const top = stickerUpVector(sticker.normal, sticker.rotation)
  return { ...spot, rotation: rotationToward(sticker, spot.normal, top) }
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

type Rigid = { from: Placed; to: Placement }

/**
 * Carry a sticker along as another one moves from `from` to `to`: it keeps its
 * place and turn relative to that one, then settles on the surface. Null when
 * there is no surface for it there.
 */
export function followMove(
  geometry: THREE.BufferGeometry,
  sticker: Placed,
  { from, to }: Rigid,
): Placement | null {
  const frame = (p: Placed | Placement) => {
    const z = vec(p.normal).normalize()
    const y = vec(stickerUpVector(p.normal, p.rotation))
    y.addScaledVector(z, -y.dot(z)).normalize()
    return new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z)
  }
  const turn = frame(to).multiply(frame(from).transpose())
  const offset = vec(sticker.position).sub(vec(from.position))
  const target = offset.clone().applyMatrix4(turn).add(vec(to.position))
  const normal = vec(sticker.normal).applyMatrix4(turn)
  const top = vec(stickerUpVector(sticker.normal, sticker.rotation)).applyMatrix4(turn)
  // The surface may rise or fall a good way between the two spots.
  const reach = Math.max(offset.length(), sticker.width, sticker.height)
  const spot = surfaceAt(geometry, arr(target), arr(normal), reach)
  if (!spot) return null
  return { ...spot, rotation: rotationToward(sticker, spot.normal, arr(top)) }
}

export type AlignEdge = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'
export type Arrange = AlignEdge | 'spreadAcross' | 'spreadDown'

/** A sticker further turned than this from the anchor is on another side. */
const ALIGN_SIDE_DOT = 0.5

/**
 * Align or evenly space stickers, measured on the plane touching the model at
 * the anchor (the last sticker clicked): left and right are along its image,
 * top and bottom up and down it. Each unit (a sticker, or a group) moves as
 * one; `units[anchor]` stays put when aligning, and the two end units stay put
 * when spacing. Returns the new places by id, and how many stickers were left
 * where they are (on another side of the model, or with no surface there).
 */
export function arrangeStickers(
  geometry: THREE.BufferGeometry,
  units: (Placed & { id: string })[][],
  anchor: number,
  anchorSticker: Placed,
  how: Arrange,
): { places: Map<string, Placement>; skipped: number } {
  const normal = vec(anchorSticker.normal).normalize()
  const up = vec(stickerUpVector(anchorSticker.normal, anchorSticker.rotation))
  up.addScaledVector(normal, -up.dot(normal)).normalize()
  const right = up.clone().cross(normal)
  const origin = vec(anchorSticker.position)
  let skipped = 0

  const boxes = units.map((members) => {
    const facing = members.filter((m) => vec(m.normal).normalize().dot(normal) >= ALIGN_SIDE_DOT)
    skipped += members.length - facing.length
    const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }
    for (const m of facing) {
      const d = vec(m.position).sub(origin)
      const top = vec(stickerUpVector(m.normal, m.rotation))
      const angle = Math.atan2(top.dot(right), top.dot(up))
      const cos = Math.abs(Math.cos(angle))
      const sin = Math.abs(Math.sin(angle))
      const hx = (m.width * cos + m.height * sin) / 2
      const hy = (m.width * sin + m.height * cos) / 2
      box.x0 = Math.min(box.x0, d.dot(right) - hx)
      box.x1 = Math.max(box.x1, d.dot(right) + hx)
      box.y0 = Math.min(box.y0, d.dot(up) - hy)
      box.y1 = Math.max(box.y1, d.dot(up) + hy)
    }
    return { facing, ...box }
  })

  const moves = boxes.map(() => ({ dx: 0, dy: 0 }))
  const used = boxes.map((box, i) => ({ box, i })).filter((u) => u.box.facing.length)
  if (how === 'spreadAcross' || how === 'spreadDown') {
    const across = how === 'spreadAcross'
    const lo = (b: (typeof boxes)[number]) => (across ? b.x0 : b.y0)
    const hi = (b: (typeof boxes)[number]) => (across ? b.x1 : b.y1)
    const sorted = [...used].sort((a, b) => lo(a.box) + hi(a.box) - lo(b.box) - hi(b.box))
    if (sorted.length >= 3) {
      const span = hi(sorted[sorted.length - 1]!.box) - lo(sorted[0]!.box)
      const filled = sorted.reduce((sum, u) => sum + hi(u.box) - lo(u.box), 0)
      const gap = (span - filled) / (sorted.length - 1)
      let at = lo(sorted[0]!.box)
      for (const u of sorted) {
        const by = at - lo(u.box)
        if (across) moves[u.i]!.dx = by
        else moves[u.i]!.dy = by
        at += hi(u.box) - lo(u.box) + gap
      }
    }
  } else {
    const to = boxes[anchor]
    if (to?.facing.length) {
      for (const { box, i } of used) {
        if (how === 'left') moves[i]!.dx = to.x0 - box.x0
        if (how === 'right') moves[i]!.dx = to.x1 - box.x1
        if (how === 'center') moves[i]!.dx = (to.x0 + to.x1 - box.x0 - box.x1) / 2
        if (how === 'top') moves[i]!.dy = to.y1 - box.y1
        if (how === 'bottom') moves[i]!.dy = to.y0 - box.y0
        if (how === 'middle') moves[i]!.dy = (to.y0 + to.y1 - box.y0 - box.y1) / 2
      }
    }
  }

  const places = new Map<string, Placement>()
  boxes.forEach((box, i) => {
    const { dx, dy } = moves[i]!
    if (Math.hypot(dx, dy) < 0.005) return
    for (const m of box.facing) {
      const target = vec(m.position).addScaledVector(right, dx).addScaledVector(up, dy)
      // The surface may rise or fall a good way between the two spots.
      const spot = surfaceAt(geometry, arr(target), m.normal, Math.max(Math.hypot(dx, dy), m.width, m.height))
      if (!spot) {
        skipped++
        continue
      }
      const top = stickerUpVector(m.normal, m.rotation)
      places.set(m.id, { ...spot, rotation: rotationToward(m, spot.normal, top) })
    }
  })
  return { places, skipped }
}
