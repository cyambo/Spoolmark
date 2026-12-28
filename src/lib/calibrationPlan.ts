/**
 * Which squares the calibration print holds, and on which plate. Kept apart
 * from calibrationPrint.ts so the Export panel can ask without loading the
 * 3MF writer.
 */
import { buildFilamentMixPalette, MIX_CANDIDATE_LIMIT } from './color'
import { slicerSlotLimit } from './limits'
import { clampLayerHeight } from './mixLayers'
import type { Filament, FilamentMix, SlicerTarget } from '../types'

const RATIOS = [0.25, 0.5, 0.75]
/** A filament set that needs more plates than this isn't worth printing. */
export const MAX_CALIBRATION_PLATES = 12

export type CalibrationPatch = { number: number; mix: FilamentMix }
export type CalibrationPlan = { plates: CalibrationPatch[][] } | { unavailable: string }

function isCalibrationMix(m: FilamentMix): boolean {
  return m.components.length === 2 && m.components.every((c) => RATIOS.some((r) => Math.abs(c.ratio - r) < 1e-6))
}

/** Four layers, the fewest that can print a quarter ratio. */
export function calibrationDepthMm(layerHeightMm: number): number {
  return 4 * clampLayerHeight(layerHeightMm)
}

/**
 * Which squares go on which plate, or why there is no print. Every plate
 * carries the pure filaments again, as references under the same light.
 */
export function planCalibration(
  filaments: Filament[],
  objectFilament: Filament | null,
  slicer: SlicerTarget,
  layerHeightMm: number,
): CalibrationPlan {
  if (slicer === 'prusa') return { unavailable: 'PrusaSlicer exports print mixes as solid colors.' }
  if (filaments.length < 2) return { unavailable: 'Add a second filament.' }
  const palette = buildFilamentMixPalette(filaments, MIX_CANDIDATE_LIMIT, {
    objectFilament,
    thicknessMm: calibrationDepthMm(layerHeightMm),
  })
  const pures = palette.filter((m) => m.isPure)
  const mixes = palette.filter(isCalibrationMix)
  const perPlate = slicerSlotLimit(slicer) - pures.length
  const count = perPlate > 0 ? Math.ceil(mixes.length / perPlate) : Infinity
  if (count > MAX_CALIBRATION_PLATES) {
    return { unavailable: 'Too many filaments for the slicer’s slots. Remove some first.' }
  }
  const references = pures.map((mix, i) => ({ number: i + 1, mix }))
  return {
    plates: Array.from({ length: count }, (_, p) => [
      ...references,
      ...mixes
        .slice(p * perPlate, (p + 1) * perPlate)
        .map((mix, i) => ({ number: pures.length + p * perPlate + i + 1, mix })),
    ]),
  }
}

export function recipeLabel(mix: FilamentMix, filaments: Filament[]): string {
  return mix.components
    .map((c) => {
      const name = filaments[c.filamentIndex]?.name ?? `Filament ${c.filamentIndex + 1}`
      return mix.isPure ? name : `${name} ${Math.round(c.ratio * 100)}%`
    })
    .join(' + ')
}
