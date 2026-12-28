/** Limits shared across the app. A leaf module: it imports only types. */
import type { SlicerTarget } from '../types'

/** Most filaments a project can have. */
export const MAX_FILAMENTS = 16
/** Fewest: the object plus one sticker color. */
export const MIN_FILAMENTS = 2

/** Most colors (pure filaments and mixes) one sticker can use. */
export const MAX_MIX_COLORS = 32

/**
 * Image alpha (0–255) from which a pixel or cell prints. Fainter pixels
 * (anti-aliased edges, soft shadows) are left out of the sticker, its preview
 * and its color match alike.
 */
export const PRINT_ALPHA_MIN = 24

/**
 * Ranges of sticker settings, shared by the sticker editor's sliders and the
 * project reader, which clamps a file's values to them (docs/project-format.md).
 */
/** Project's Edge cut-off (`wrapDeg`), degrees. */
export const WRAP_DEG_MIN = 45
export const WRAP_DEG_MAX = 180
/** Detail: the size of one color cell (`cellMm`), mm. */
export const CELL_MM_MIN = 0.1
export const CELL_MM_MAX = 2
/** Flush depth (`insetMm`), mm. */
export const INSET_MM_MIN = 0.2
export const INSET_MM_MAX = 2

/**
 * Most filament slots each slicer takes, mixes included: Bambu Studio and
 * Orca's mixed slots stop at about 16; Snapmaker Orca numbers up to 64
 * filaments, physical and virtual together.
 */
export function slicerSlotLimit(slicer: SlicerTarget): number {
  return slicer === 'snapmaker' ? 64 : 16
}
