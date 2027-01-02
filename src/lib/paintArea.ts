/**
 * Painting on the model: round brush dabs and fills, in model coordinates, so
 * they stay on the model however it is meshed. Later steps win. Used for the
 * area a sticker is limited to, and for color painted on the model.
 */
import * as THREE from 'three'
import type { MeshBVH } from 'three-mesh-bvh'
import type { ModelDab, PaintDab } from '../types'
import { loopFillFaces } from './edgeLoop'
import { patternMarks, type ModelPattern } from './modelPattern'
import { fillFaces } from './surfaceFill'

export const AREA_BRUSH_MIN_MM = 0.5
export const AREA_BRUSH_MAX_MM = 30
export const DEFAULT_AREA_BRUSH_MM = 4

/** The brush after an Alt+scroll: scrolling up makes it bigger. */
export function areaBrushAfterWheel(radiusMm: number, deltaY: number): number {
  return Math.min(AREA_BRUSH_MAX_MM, Math.max(AREA_BRUSH_MIN_MM, radiusMm * Math.exp(-deltaY * 0.002)))
}

const _point = new THREE.Vector3()

/**
 * Which step decides a point of the model: the index of the last dab or fill
 * covering it, or -1 for none. Fills need the model (`bvh`); `face`, when the
 * caller knows which triangle the point is on, saves looking it up.
 */
export function paintLookup(dabs: readonly PaintDab[], bvh?: MeshBVH) {
  // Brush dabs by grid cell, so a long stroke doesn't cost every point every dab.
  const size = Math.max(AREA_BRUSH_MIN_MM, ...dabs.map((d) => d.radiusMm ?? 0)) * 2
  const grid = new Map<string, number[]>()
  const fills: { index: number; faces: Uint8Array }[] = []
  const patterns: { index: number; pattern: ModelPattern }[] = []
  dabs.forEach((d, index) => {
    const [x, y, z] = d.center
    const pattern = (d as ModelDab).pattern
    if (pattern) {
      patterns.push({ index, pattern })
      return
    }
    if (d.loopEdge) {
      if (bvh) fills.push({ index, faces: loopFillFaces(bvh, _point.set(x, y, z), d.loopEdge) })
      return
    }
    if (d.fillDeg !== undefined) {
      if (bvh) fills.push({ index, faces: fillFaces(bvh, _point.set(x, y, z), d.fillDeg) })
      return
    }
    const r = d.radiusMm ?? 0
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
  return (x: number, y: number, z: number, face?: number): number => {
    let found = -1
    const list = grid.get(`${Math.floor(x / size)},${Math.floor(y / size)},${Math.floor(z / size)}`)
    for (let n = (list?.length ?? 0) - 1; n >= 0; n--) {
      const d = dabs[list![n]!]!
      const dx = x - d.center[0]
      const dy = y - d.center[1]
      const dz = z - d.center[2]
      if (dx * dx + dy * dy + dz * dz <= d.radiusMm! * d.radiusMm!) {
        found = list![n]!
        break
      }
    }
    for (let n = patterns.length - 1; n >= 0 && patterns[n]!.index > found; n--) {
      if (patternMarks(patterns[n]!.pattern, x, y, z)) found = patterns[n]!.index
    }
    if (!fills.length || found > fills[fills.length - 1]!.index) return found
    const at = face ?? bvh!.closestPointToPoint(_point.set(x, y, z))?.faceIndex ?? -1
    for (let n = fills.length - 1; n >= 0 && fills[n]!.index > found; n--) {
      if (fills[n]!.faces[at]) return fills[n]!.index
    }
    return found
  }
}

/** A test for whether a point of the model is in the painted area. */
export function areaTest(dabs: readonly PaintDab[], bvh?: MeshBVH): (x: number, y: number, z: number) => boolean {
  const at = paintLookup(dabs, bvh)
  return (x, y, z) => {
    const i = at(x, y, z)
    return i >= 0 && !dabs[i]!.erase
  }
}

/**
 * The stroke with one more dab, unless it would add nothing to the last one:
 * a slow drag otherwise stores hundreds of near-identical dabs.
 */
export function withDab<D extends PaintDab & { filamentId?: string }>(dabs: readonly D[], dab: D): D[] | null {
  const last = dabs[dabs.length - 1]
  if (
    last &&
    !!last.erase === !!dab.erase &&
    last.filamentId === dab.filamentId &&
    last.radiusMm === dab.radiusMm &&
    last.fillDeg === dab.fillDeg &&
    String(last.loopEdge) === String(dab.loopEdge)
  ) {
    const moved = Math.hypot(...last.center.map((v, i) => v - dab.center[i]!))
    if (moved < (dab.radiusMm === undefined ? 1e-6 : dab.radiusMm / 3)) return null
  }
  return [...dabs, dab]
}

/**
 * The stroke dragged on to `dab`: a fast drag reports points far apart, so
 * dabs go in between. A jump too long to be a drag (off the model and back
 * on) isn't joined.
 */
export function extendStroke<D extends PaintDab & { filamentId?: string }>(dabs: readonly D[], dab: D): D[] | null {
  const last = dabs[dabs.length - 1]
  const r = dab.radiusMm
  if (!last || r === undefined || last.radiusMm !== r) return withDab(dabs, dab)
  const gap = Math.hypot(...last.center.map((v, i) => dab.center[i]! - v))
  const steps = gap > r * 6 ? 1 : Math.ceil(gap / (r / 2))
  if (steps <= 1) return withDab(dabs, dab)
  const between = Array.from({ length: steps - 1 }, (_, n) => ({
    ...dab,
    center: last.center.map((v, i) => v + ((dab.center[i]! - v) * (n + 1)) / steps) as [number, number, number],
  }))
  return [...dabs, ...between, dab]
}

/** Dabs moved and resized with a model scaled by `factor`. */
export function scaleDabs<D extends PaintDab>(dabs: readonly D[], factor: number): D[] {
  return dabs.map((d) => ({
    ...d,
    center: [d.center[0] * factor, d.center[1] * factor, d.center[2] * factor] as [number, number, number],
    ...(d.radiusMm !== undefined ? { radiusMm: d.radiusMm * factor } : {}),
    ...(d.loopEdge
      ? { loopEdge: d.loopEdge.map((p) => p.map((v) => v * factor)) as PaintDab['loopEdge'] }
      : {}),
  }))
}

/** Changes whenever the area does, for the projection and stack cache keys. */
export function areaKey(dabs: readonly (PaintDab & { filamentId?: string })[] | undefined): string {
  if (!dabs?.length) return ''
  let hash = 2166136261
  const add = (v: number) => {
    hash = Math.imul(hash ^ v, 16777619)
  }
  for (const d of dabs) {
    for (const v of [...d.center, d.radiusMm ?? -1, d.fillDeg ?? -1, d.erase ? 1 : 0]) add(Math.round(v * 1000))
    for (const v of d.loopEdge?.flat() ?? []) add(Math.round(v * 1000))
    for (const c of d.filamentId ?? '') add(c.charCodeAt(0))
    const pattern = (d as ModelDab).pattern
    if (pattern) for (const c of `${pattern.kind}${pattern.sizeMm}`) add(c.charCodeAt(0))
  }
  return `${dabs.length}.${hash >>> 0}`
}
