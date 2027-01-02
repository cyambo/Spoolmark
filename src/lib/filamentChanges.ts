import type * as THREE from 'three'
import type { FilamentMix } from '../types'
import type { PaintedMesh } from './modelPaint'
import { PRINT_ALPHA_MIN } from './limits'
import { clampLayerHeight } from './mixLayers'
import { isInsetSticker, stickerMatchThicknessMm } from './stickerFrame'
import type { ResolvedStackLayer } from './stickerStack'

/**
 * Spoolmark doesn't slice, so it can't tell how long a print takes. What the
 * stickers do control is how often the printer has to change filament: every
 * layer that holds more than one filament needs a change (unload, load, purge)
 * per extra filament. This estimates those changes layer by layer, from the
 * same resolved cells the export writes.
 */

/** A printed span: from zMin to zMax (mm along the build direction), in one mix. */
export type PrintSpan = { zMin: number; zMax: number; mix: FilamentMix }

export type FilamentChangeEstimate = {
  /** Filament changes over the whole print. */
  changes: number
  /** Layers in the print. */
  layers: number
  /** Layers that print more than one filament. */
  multiFilamentLayers: number
}

/**
 * Seconds a filament change usually takes, purge included, for a printer
 * setup (see printerSetups.ts). Toolheads only park one head and pick up
 * another, and the Snapmaker U1 does that quicker than most (two slices of one
 * project in Snapmaker Orca, 51 and 13 changes, differed by about 6 s a change;
 * 10 leaves some margin). A second nozzle swaps without unloading; feeder units (AMS, MMU3,
 * CFS) cut, unload, load and purge. These are typical figures, and the
 * Export window lets the user set their own.
 */
export function defaultChangeSeconds(
  setupId: string | null | undefined,
  slots: number,
  printerId?: string | null,
): number {
  if (!setupId) return 90
  if (setupId.startsWith('tools-')) return printerId === 'snapmaker-u1' ? 10 : 20
  if (setupId === 'none') return slots > 1 ? 30 : 90
  if (setupId.startsWith('ams-lite')) return 75
  if (setupId.startsWith('mmu3')) return 80
  return 90
}

export const MIN_CHANGE_SECONDS = 1
export const MAX_CHANGE_SECONDS = 600

export function clampChangeSeconds(s: number): number {
  if (!Number.isFinite(s)) return 90
  return Math.min(MAX_CHANGE_SECONDS, Math.max(MIN_CHANGE_SECONDS, Math.round(s)))
}

/** "1 h 05 min", "12 min", "45 s". */
export function formatDuration(seconds: number): string {
  const s = Math.round(seconds)
  if (s < 60) return `${s} s`
  const totalMin = Math.round(s / 60)
  if (totalMin < 60) return `${totalMin} min`
  const hrs = Math.floor(totalMin / 60)
  const min = totalMin % 60
  return `${hrs} h ${String(min).padStart(2, '0')} min`
}

/** The extent of a geometry along a (unit) direction: [min, max] in mm. */
export function extentAlong(geometry: THREE.BufferGeometry, up: readonly number[]): [number, number] {
  const pos = geometry.getAttribute('position')
  let min = Infinity
  let max = -Infinity
  for (let i = 0; i < pos.count; i++) {
    const d = pos.getX(i) * up[0] + pos.getY(i) * up[1] + pos.getZ(i) * up[2]
    if (d < min) min = d
    if (d > max) max = d
  }
  return min <= max ? [min, max] : [0, 0]
}

/**
 * Every printed cell of a resolved sticker as a span along `up`. A cell's
 * shell runs along its normal from its lift to its top (On top), or from its
 * flush depth up to the surface (Flush); on a slope or wall the cell itself
 * also spans part of its width vertically.
 */
export function stickerPrintSpans(layer: ResolvedStackLayer, up: readonly number[]): PrintSpan[] {
  const { field, cells, mixes, lifts, sticker } = layer
  const depth = stickerMatchThicknessMm(sticker)
  const inset = isInsetSticker(sticker)
  const halfCell = 0.5 * Math.max(field.cellW, field.cellH)
  const out: PrintSpan[] = []
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i]
    const hit = field.hits[i]
    const mix = cell && mixes[cell.mixIndex]
    if (!cell || !hit || !mix || cell.alpha < PRINT_ALPHA_MIN) continue
    const { point: p, normal: n } = hit
    const z = p.x * up[0] + p.y * up[1] + p.z * up[2]
    const cos = n.x * up[0] + n.y * up[1] + n.z * up[2]
    const lift = lifts[i] ?? 0
    const lo = inset ? lift - depth : lift
    const hi = inset ? lift : lift + depth
    const a = z + cos * lo
    const b = z + cos * hi
    const side = halfCell * Math.sqrt(Math.max(0, 1 - cos * cos))
    out.push({ zMin: Math.min(a, b) - side, zMax: Math.max(a, b) + side, mix })
  }
  return out
}

/**
 * The painted triangles of the model as spans along `up`, each in its own
 * filament. The color is the surface's own, so a face is taken one layer deep
 * into the model: a flat top paints its top layer.
 */
export function paintPrintSpans(
  mesh: PaintedMesh,
  filaments: readonly { id: string; color: string }[],
  up: readonly number[],
  layerHeightMm: number,
): PrintSpan[] {
  const h = clampLayerHeight(layerHeightMm)
  const mixes = new Map<string, FilamentMix>(
    filaments.map((f, filamentIndex) => [
      f.id,
      { id: `paint:${f.id}`, color: f.color, apparentColor: f.color, components: [{ filamentIndex, ratio: 1 }], isPure: true },
    ]),
  )
  const out: PrintSpan[] = []
  const p = mesh.positions
  for (let t = 0; t < mesh.colors.length; t++) {
    const mix = mixes.get(mesh.colors[t] ?? '')
    if (!mix) continue
    const [a, b, c] = [mesh.indices[t * 3]! * 3, mesh.indices[t * 3 + 1]! * 3, mesh.indices[t * 3 + 2]! * 3]
    const heights = [a, b, c].map((v) => p[v]! * up[0]! + p[v + 1]! * up[1]! + p[v + 2]! * up[2]!)
    // How far the face looks up (+1) or down (−1).
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!
    const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const cos = (nx * up[0]! + ny * up[1]! + nz * up[2]!) / (Math.hypot(nx, ny, nz) || 1)
    out.push({
      zMin: Math.min(...heights) - Math.max(0, cos) * h,
      zMax: Math.max(...heights) + Math.max(0, -cos) * h,
      mix,
    })
  }
  return out
}

/**
 * Count filament changes layer by layer. A slicer prints a layer's filaments
 * one after the other, starting with whatever is loaded and ending on one the
 * next layer needs where it can, so a layer of n filaments takes n − 1
 * changes, or n when the loaded one isn't among them.
 *
 * Orca and Bambu (`layeredMixes`) print a mixed color by giving its
 * filaments turns, layer by layer (both in every layer with `sublayers`).
 * PrusaSlicer prints each mix from its own slot, so a mix is one filament.
 */
export function estimateFilamentChanges(options: {
  /** The model's own extent along the build direction: printed in the object filament. */
  modelRange: [number, number]
  spans: PrintSpan[]
  objectFilamentIndex: number
  layerHeightMm: number
  layeredMixes: boolean
  sublayers?: boolean
}): FilamentChangeEstimate {
  const { modelRange, spans, objectFilamentIndex, layeredMixes } = options
  const sublayers = layeredMixes && !!options.sublayers
  const h = clampLayerHeight(options.layerHeightMm)
  const bottom = modelRange[0]
  let top = modelRange[1]
  for (const s of spans) top = Math.max(top, s.zMax)
  // The bed is the model's lowest point: a flush sticker can't print below it.
  const layers = Math.max(0, Math.ceil((top - bottom) / h - 1e-6))
  if (layers === 0) return { changes: 0, layers: 0, multiFilamentLayers: 0 }

  // Mixes by id, so the same recipe in two stickers is one slot.
  const mixIndex = new Map<string, number>()
  const mixList: FilamentMix[] = []
  for (const s of spans) {
    if (!mixIndex.has(s.mix.id)) {
      mixIndex.set(s.mix.id, mixList.length)
      mixList.push(s.mix)
    }
  }
  // Which mixes print on each layer: a layer holds a part where its middle
  // height cuts it, as a slicer slices it.
  const present: Uint8Array[] = Array.from({ length: layers }, () => new Uint8Array(mixList.length))
  for (const s of spans) {
    const k0 = Math.max(0, Math.ceil((s.zMin - bottom) / h - 0.5))
    const k1 = Math.min(layers - 1, Math.floor((s.zMax - bottom) / h - 0.5))
    const m = mixIndex.get(s.mix.id)!
    for (let k = k0; k <= k1; k++) present[k]![m] = 1
  }
  const modelLayers = Math.ceil((modelRange[1] - bottom) / h - 1e-6)

  // A filament key: physical filaments by index, Prusa's mix slots after them.
  const slotKey = (m: number) => 1000 + m
  const pure = (mix: FilamentMix) =>
    mix.components.length === 1 || mix.isPure ? mix.components[0]?.filamentIndex : undefined
  // Layered mixes take turns by credit: each layer, every component earns its
  // ratio and the one furthest ahead prints. That spreads 2:1 as AAB AAB.
  const credit = mixList.map((mix) => mix.components.map(() => 0))

  const sets: Set<number>[] = []
  for (let k = 0; k < layers; k++) {
    const set = new Set<number>()
    if (k < modelLayers) set.add(objectFilamentIndex)
    for (let m = 0; m < mixList.length; m++) {
      const mix = mixList[m]!
      let turn = -1
      if (layeredMixes && pure(mix) === undefined && !sublayers) {
        const c = credit[m]!
        let best = 0
        for (let j = 0; j < c.length; j++) {
          c[j]! += mix.components[j]!.ratio
          if (c[j]! > c[best]!) best = j
        }
        c[best]! -= 1
        turn = best
      }
      if (!present[k]![m]) continue
      const only = pure(mix)
      if (only !== undefined) set.add(only)
      else if (!layeredMixes) set.add(slotKey(m))
      else if (sublayers) {
        for (const c of mix.components) if (c.ratio > 0) set.add(c.filamentIndex)
      } else set.add(mix.components[turn]!.filamentIndex)
    }
    sets.push(set)
  }

  let changes = 0
  let multiFilamentLayers = 0
  let loaded: number | null = null
  for (let k = 0; k < sets.length; k++) {
    const set = sets[k]!
    if (set.size === 0) continue
    if (set.size > 1) multiFilamentLayers++
    const startsLoaded: boolean = loaded !== null && set.has(loaded)
    changes += loaded === null || startsLoaded ? set.size - 1 : set.size
    // End on a filament the next printed layer needs, where one is free to be last.
    let next: Set<number> | undefined
    for (let j = k + 1; j < sets.length && !next; j++) if (sets[j]!.size) next = sets[j]
    const free: number[] = [...set].filter((f: number) => set.size === 1 || f !== (startsLoaded ? loaded : null))
    loaded = free.find((f) => next?.has(f)) ?? free[0]!
  }
  return { changes, layers, multiFilamentLayers }
}
