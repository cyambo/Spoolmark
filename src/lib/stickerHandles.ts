/**
 * The scale handles and rotate knob drawn on the selected sticker: where they
 * sit on the model, and what dragging them does.
 */
import * as THREE from 'three'
import { projectStickerField, shellOffsets, stickerProjectionRes, type ProjectionField, type ProjectionTarget } from './stickerProjection'
import { linkedSize, wrapRotation } from './stickerSize'
import type { Sticker } from '../types'

/** Cells across the width of the grid the outline is read from. */
const HANDLE_GRID = 32
/** The outline rides this far (mm) above the sticker's top. */
const ABOVE_MM = 0.05
/** Turn snap with Shift held. */
export const TURN_SNAP_DEG = 15

export type SurfacePoint = { point: THREE.Vector3; normal: THREE.Vector3 }

export type HandleShape = {
  /** Round the sticker's border, from the image's top left; null where it is off the model. */
  outline: (SurfacePoint | null)[]
  /** Top left, top right, bottom right, bottom left. */
  corners: (SurfacePoint | null)[]
  /** The middle of the top edge, and a point just below it: the knob leads on from there. */
  top: { at: SurfacePoint; below: SurfacePoint } | null
}

/** Where the handles of a sticker placed like this go, on the model's surface. */
export function stickerHandleShape(
  geometry: THREE.BufferGeometry,
  sticker: ProjectionTarget & Pick<Sticker, 'mode' | 'raiseMm' | 'insetMm'>,
): HandleShape {
  const { gridW, gridH } = stickerProjectionRes(sticker, HANDLE_GRID)
  // Not the cached field: a drag makes one per step, which would push the
  // stickers' own fields out of the cache.
  const field = projectStickerField(geometry, sticker, gridW, gridH)
  return handleShapeOfField(field, Math.max(0, shellOffsets(sticker).outer) + ABOVE_MM)
}

export function handleShapeOfField(field: ProjectionField, above: number): HandleShape {
  const { gridW, gridH, hits } = field
  const at = (i: number, j: number): SurfacePoint | null => {
    const hit = hits[j * (gridW + 1) + i]
    if (!hit) return null
    const normal = hit.normal.clone().normalize()
    return { point: hit.point.clone().addScaledVector(normal, above), normal }
  }
  /** The first point on the model going from (i, j) to the middle, and its grid place. */
  const inward = (i: number, j: number) => {
    const steps = Math.max(gridW, gridH)
    for (let s = 0; s <= steps / 2; s++) {
      const t = (s * 2) / steps
      const x = Math.round(i + (gridW / 2 - i) * t)
      const y = Math.round(j + (gridH / 2 - j) * t)
      const found = at(x, y)
      if (found) return { found, x, y }
    }
    return null
  }

  const outline: (SurfacePoint | null)[] = []
  for (let i = 0; i < gridW; i++) outline.push(at(i, 0))
  for (let j = 0; j < gridH; j++) outline.push(at(gridW, j))
  for (let i = gridW; i > 0; i--) outline.push(at(i, gridH))
  for (let j = gridH; j > 0; j--) outline.push(at(0, j))

  const corners = [
    [0, 0],
    [gridW, 0],
    [gridW, gridH],
    [0, gridH],
  ].map(([i, j]) => inward(i, j)?.found ?? null)

  const mid = Math.round(gridW / 2)
  const top = inward(mid, 0)
  const below = top ? at(top.x, Math.min(gridH, top.y + 2)) : null
  return { outline, corners, top: top ? { at: top.found, below: below ?? top.found } : null }
}

type Point2 = { x: number; y: number }

/** A handle grabbed closer to the center than this (screen px) still scales gently. */
const MIN_REACH_PX = 24

/** How much bigger the sticker gets as the pointer goes from `from` to `to` (screen px). */
export function scaleFactor(center: Point2, from: Point2, to: Point2): number {
  const start = Math.max(MIN_REACH_PX, Math.hypot(from.x - center.x, from.y - center.y))
  const moved = Math.hypot(to.x - center.x, to.y - center.y) - Math.hypot(from.x - center.x, from.y - center.y)
  return Math.max(0, (start + moved) / start)
}

/** The size after scaling, proportions kept, within the size limits. */
export function resized(width: number, height: number, factor: number): { width: number; height: number } {
  return linkedSize(width * factor, width, height, 'width')
}

/** Rays this close to edge on to the sticker's plane can't tell an angle. */
const MIN_FACING = 0.15

/**
 * The turn (radians, counterclockwise seen from outside) from one pointer ray
 * to another, about the sticker's center on the plane touching the model
 * there. Rays and center are in model coordinates. Null when seen edge on.
 */
export function turnAngle(
  center: THREE.Vector3,
  normal: THREE.Vector3,
  from: THREE.Ray,
  to: THREE.Ray,
): number | null {
  const n = normal.clone().normalize()
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, center)
  const arm = (ray: THREE.Ray) => {
    if (Math.abs(ray.direction.dot(n)) < MIN_FACING) return null
    const hit = ray.intersectPlane(plane, new THREE.Vector3())
    return hit && hit.sub(center).lengthSq() > 1e-12 ? hit : null
  }
  const a = arm(from)
  const b = arm(to)
  if (!a || !b) return null
  return Math.atan2(n.dot(new THREE.Vector3().crossVectors(a, b)), a.dot(b))
}

/** The sticker's rotation after a turn: whole degrees, or steps of TURN_SNAP_DEG. */
export function turned(rotation: number, by: number, snap: boolean): number {
  const step = snap ? TURN_SNAP_DEG : 1
  const deg = Math.round((((rotation + by) * 180) / Math.PI) / step) * step
  return wrapRotation((deg * Math.PI) / 180)
}
