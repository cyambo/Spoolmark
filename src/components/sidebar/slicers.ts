import type { SlicerTarget } from '../../types'

/** The slicers as the Printer panel and menu list them. */
export const SLICERS: { id: SlicerTarget; label: string }[] = [
  { id: 'orca', label: 'Orca' },
  { id: 'bambu', label: 'Bambu' },
  { id: 'snapmaker', label: 'Snapmaker Orca' },
  { id: 'prusa', label: 'Prusa' },
]

/**
 * The oldest version of each slicer that opens the 3MF as meant. Older Orca,
 * Bambu and Snapmaker releases have no mixed filaments, or no way to read
 * ours; PrusaSlicer's is the oldest one the exports have been sliced with.
 */
export const SLICER_NEEDS: Record<SlicerTarget, string> = {
  orca: 'Orca Slicer 2.5.0',
  bambu: 'Bambu Studio 2.5.3',
  snapmaker: 'Snapmaker Orca 2.4.0',
  prusa: 'PrusaSlicer 2.7',
}
