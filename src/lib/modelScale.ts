import * as THREE from 'three'
import type { Sticker } from '../types'
import { printRotation, type Vec3 } from './printOrientation'

/**
 * Model scale: the loaded model is printed this many times its file size.
 * The geometry every preview, check and export works on is the file's scaled
 * about the file origin, and stickers (stored in those scaled coordinates)
 * move and resize with it, so each stays where it was on the model.
 * Thicknesses, cell size and nozzle stay physical millimeters.
 */
export const MODEL_SCALE_MIN = 0.01
export const MODEL_SCALE_MAX = 100

export function clampModelScale(s: number): number {
  if (!Number.isFinite(s) || s <= 0) return 1
  return Math.min(MODEL_SCALE_MAX, Math.max(MODEL_SCALE_MIN, s))
}

/** Scale as a percentage for the input, to 0.1 %. */
export function scalePercent(s: number): number {
  return Math.round(s * 1000) / 10
}

/** Stickers moved and resized with a model scaled by `factor` (new / old scale). */
export function scaleStickers(stickers: readonly Sticker[], factor: number): Sticker[] {
  if (factor === 1) return stickers.slice()
  return stickers.map((s) => ({
    ...s,
    position: [s.position[0] * factor, s.position[1] * factor, s.position[2] * factor],
    width: s.width * factor,
    height: s.height * factor,
    // A painted area is on the model, so it scales with it.
    ...(s.area
      ? {
          area: s.area.map((d) => ({
            ...d,
            center: [d.center[0] * factor, d.center[1] * factor, d.center[2] * factor] as [number, number, number],
            radiusMm: d.radiusMm * factor,
          })),
        }
      : {}),
  }))
}

/** A copy of `geometry` scaled about the origin; the same geometry when `scale` is 1. */
export function scaleGeometry(geometry: THREE.BufferGeometry, scale: number): THREE.BufferGeometry {
  if (scale === 1) return geometry
  const g = geometry.clone()
  g.scale(scale, scale, scale)
  g.computeBoundingBox()
  g.computeBoundingSphere()
  return g
}

/**
 * Where the printer's bed and build volume sit around the model, in file
 * coordinates. `rotation` turns the print frame (bed in XY, +Z up, as the
 * 3MF export turns the model) back into the file's frame; in the print frame
 * the bed is centered under the model at `center`, on its lowest point
 * (`floorZ`), as the slicer places it. `size` is the model in the print
 * frame (width × depth × height).
 */
export type BedPlacement = {
  rotation: THREE.Quaternion
  center: [number, number]
  floorZ: number
  size: [number, number, number]
}

export function bedPlacement(
  geometry: THREE.BufferGeometry,
  printUp: Vec3 | null,
  printSpin: number,
): BedPlacement {
  const toPrint = printRotation(printUp, printSpin)
  const pos = geometry.getAttribute('position')
  const min = new THREE.Vector3(Infinity, Infinity, Infinity)
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity)
  const v = new THREE.Vector3()
  if (pos) {
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyQuaternion(toPrint)
      min.min(v)
      max.max(v)
    }
  }
  if (!(min.x <= max.x)) {
    min.set(0, 0, 0)
    max.set(0, 0, 0)
  }
  return {
    rotation: toPrint.clone().invert(),
    center: [(min.x + max.x) / 2, (min.y + max.y) / 2],
    floorZ: min.z,
    size: [max.x - min.x, max.y - min.y, max.z - min.z],
  }
}
