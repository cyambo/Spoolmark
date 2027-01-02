import type { SlicerTarget } from '../types'
import type { MixCadence } from './mixCadence'
import { effectivePrintUp, type Vec3 } from './printOrientation'

/**
 * Orca and Bambu print a mixed color by giving each filament a share of the
 * layers. A shell only a few layers deep can't show fine ratios: a 0.4 mm
 * shell on a flat top at 0.2 mm layers spans 2 layers, so it prints a pure
 * filament or 50/50 and nothing finer. On a wall the same shell spans many
 * layers. These settings say how the slicer lays the layers.
 */
export type MixPrintSettings = {
  /** The direction that prints up, in the model's file coordinates (unit). */
  up: Vec3
  /** Slicer layer height (mm). */
  layerHeightMm: number
  /** The slicer splits each layer into two passes (Orca's "Mixed color sublayer"). */
  sublayers: boolean
  /** How the slicer picks each layer's filament (see mixCadence). */
  cadence?: MixCadence
}

export const DEFAULT_LAYER_HEIGHT_MM = 0.2
export const MIN_LAYER_HEIGHT_MM = 0.04
export const MAX_LAYER_HEIGHT_MM = 0.6

/**
 * Layer counts at or above this print every ratio in the mix palette within
 * the tolerance, so they are all treated alike.
 */
export const UNLIMITED_LAYERS = 8

/**
 * Largest gap allowed between a mix's ratio and what its layers give:
 * 75/25 in 3 layers passes (67/33), 62.5/37.5 in 2 does not.
 */
const RATIO_TOLERANCE = 0.1

export function clampLayerHeight(mm: number): number {
  if (!Number.isFinite(mm)) return DEFAULT_LAYER_HEIGHT_MM
  return Math.min(MAX_LAYER_HEIGHT_MM, Math.max(MIN_LAYER_HEIGHT_MM, mm))
}

/**
 * The layer limit for a slicer, or null when it has none: PrusaSlicer prints
 * each mix as a solid slot, so any ratio prints.
 */
export function mixPrintSettingsFor(options: {
  slicerTarget: SlicerTarget
  printUp: Vec3 | null | undefined
  layerHeightMm: number
  sublayers: boolean
}): MixPrintSettings | null {
  if (options.slicerTarget === 'prusa') return null
  return {
    up: effectivePrintUp(options.printUp),
    layerHeightMm: clampLayerHeight(options.layerHeightMm),
    // Sub-layers are Orca's and Bambu's: Snapmaker Orca gives each mix
    // filament whole layers, so the coarser limit is the one that prints.
    sublayers: options.slicerTarget !== 'snapmaker' && options.sublayers,
    cadence: options.slicerTarget === 'snapmaker' ? 'bed' : 'turns',
  }
}

/** Cache key part for the settings (everything a match reads from them). */
export function mixPrintKey(print: MixPrintSettings | null | undefined): string {
  if (!print) return 'nolimit'
  return `${print.up.map((v) => v.toFixed(4)).join(',')}:${print.layerHeightMm}:${print.sublayers ? 's' : ''}:${print.cadence ?? 'turns'}`
}

/**
 * Blend layers (or sub-layers) a shell `thicknessMm` thick spans where the
 * surface has outward normal `normal` (file coordinates). Vertically the
 * shell is thickness / |cos| deep, where cos is the normal against the
 * build direction; each whole layer in that depth is one blend step.
 */
export function blendLayersAt(
  thicknessMm: number,
  normal: { x: number; y: number; z: number },
  print: MixPrintSettings | null | undefined,
): number {
  if (!print) return UNLIMITED_LAYERS
  const [ux, uy, uz] = print.up
  const cos = Math.abs(normal.x * ux + normal.y * uy + normal.z * uz)
  const vertical = thicknessMm / Math.max(cos, 1e-3)
  const h = clampLayerHeight(print.layerHeightMm)
  const layers = Math.max(1, Math.floor(vertical / h + 1e-6)) * (print.sublayers ? 2 : 1)
  return Math.min(UNLIMITED_LAYERS, layers)
}

/**
 * The same settings for a flat plate facing +Z, tilted so that a shell on it
 * spans as many layers as one on a face with `normal`. The up direction is
 * the same for every face with that many layers, so matches can be reused.
 */
export function printOnPlate(
  thicknessMm: number,
  normal: { x: number; y: number; z: number },
  print: MixPrintSettings | null | undefined,
): MixPrintSettings | null {
  if (!print || blendLayersAt(thicknessMm, normal, print) >= UNLIMITED_LAYERS) return null
  const h = clampLayerHeight(print.layerHeightMm)
  const passes = print.sublayers ? 2 : 1
  const whole = blendLayersAt(thicknessMm, normal, print) / passes
  const cos = Math.min(1, thicknessMm / ((whole + 0.5) * h))
  return { ...print, up: [Math.sqrt(1 - cos * cos), 0, cos] }
}

/**
 * Whether `layers` layers can be shared out close to the mix's ratios
 * (largest-remainder rounding, every filament at least one layer).
 */
export function mixPrintableInLayers(components: { ratio: number }[], layers: number): boolean {
  if (components.length <= 1) return true
  if (layers >= UNLIMITED_LAYERS) return true
  if (layers < components.length) return false
  const exact = components.map((c) => c.ratio * layers)
  const alloc = exact.map(Math.floor)
  let left = layers - alloc.reduce((a, b) => a + b, 0)
  const order = exact.map((e, i) => ({ i, r: e - Math.floor(e) })).sort((a, b) => b.r - a.r)
  for (const { i } of order) {
    if (left <= 0) break
    alloc[i]!++
    left--
  }
  return alloc.every((n, i) => n >= 1 && Math.abs(n / layers - components[i]!.ratio) <= RATIO_TOLERANCE)
}

/** Per layer count 0…UNLIMITED_LAYERS: which mixes can print with that many layers. */
export function printableByLayers(mixes: { components: { ratio: number }[] }[]): boolean[][] {
  return Array.from({ length: UNLIMITED_LAYERS + 1 }, (_, L) =>
    mixes.map((m) => mixPrintableInLayers(m.components, Math.max(1, L))),
  )
}
