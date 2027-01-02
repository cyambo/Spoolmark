import type { Vec3 } from './printOrientation'

/** The straight distance between two points in mm, and along each file axis. */
export function distanceLabel(a: Vec3, b: Vec3): string {
  const [x, y, z] = [0, 1, 2].map((i) => Math.abs(b[i]! - a[i]!).toFixed(1))
  return `${Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]).toFixed(1)} mm (X ${x}, Y ${y}, Z ${z})`
}

/** The next set of points after a click: a third click starts over. */
export function measureClick(points: readonly Vec3[], at: Vec3): Vec3[] {
  return points.length === 1 ? [points[0]!, at] : [at]
}

/** Layers in a print `height` mm tall, and the height the given layer (from 1) reaches. */
export function layerCount(heightMm: number, layerHeightMm: number): number {
  return Math.max(1, Math.ceil(heightMm / layerHeightMm - 1e-6))
}
