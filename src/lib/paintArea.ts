/**
 * The painted area a sticker is limited to: dabs of a round brush in model
 * coordinates, so they stay on the model however it is meshed. Later dabs win.
 */
import type { PaintDab } from '../types'

export const AREA_BRUSH_MIN_MM = 0.5
export const AREA_BRUSH_MAX_MM = 30
export const DEFAULT_AREA_BRUSH_MM = 4

/** A test for whether a point of the model is in the painted area. */
export function areaTest(dabs: readonly PaintDab[]): (x: number, y: number, z: number) => boolean {
  // Dabs by grid cell, so a long stroke doesn't cost every point every dab.
  const size = Math.max(AREA_BRUSH_MIN_MM, ...dabs.map((d) => d.radiusMm)) * 2
  const grid = new Map<string, number[]>()
  dabs.forEach((d, index) => {
    const [x, y, z] = d.center
    const r = d.radiusMm
    for (let i = Math.floor((x - r) / size); i <= Math.floor((x + r) / size); i++) {
      for (let j = Math.floor((y - r) / size); j <= Math.floor((y + r) / size); j++) {
        for (let k = Math.floor((z - r) / size); k <= Math.floor((z + r) / size); k++) {
          const key = `${i},${j},${k}`
          const list = grid.get(key)
          if (list) list.push(index)
          else grid.set(key, [index])
        }
      }
    }
  })
  return (x, y, z) => {
    const list = grid.get(`${Math.floor(x / size)},${Math.floor(y / size)},${Math.floor(z / size)}`)
    if (!list) return false
    for (let n = list.length - 1; n >= 0; n--) {
      const d = dabs[list[n]!]!
      const dx = x - d.center[0]
      const dy = y - d.center[1]
      const dz = z - d.center[2]
      if (dx * dx + dy * dy + dz * dz <= d.radiusMm * d.radiusMm) return !d.erase
    }
    return false
  }
}

/**
 * The stroke with one more dab, unless it would add nothing to the last one:
 * a slow drag otherwise stores hundreds of near-identical dabs.
 */
export function withDab(dabs: readonly PaintDab[], dab: PaintDab): PaintDab[] | null {
  const last = dabs[dabs.length - 1]
  if (last && !!last.erase === !!dab.erase && last.radiusMm === dab.radiusMm) {
    const moved = Math.hypot(...last.center.map((v, i) => v - dab.center[i]!))
    if (moved < dab.radiusMm / 3) return null
  }
  return [...dabs, dab]
}

/** Changes whenever the area does, for the projection and stack cache keys. */
export function areaKey(dabs: readonly PaintDab[] | undefined): string {
  if (!dabs?.length) return ''
  let hash = 2166136261
  for (const d of dabs) {
    for (const v of [...d.center, d.radiusMm, d.erase ? 1 : 0]) {
      hash = Math.imul(hash ^ Math.round(v * 1000), 16777619)
    }
  }
  return `${dabs.length}.${hash >>> 0}`
}
