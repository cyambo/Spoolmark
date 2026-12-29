import type { SlicerTarget } from '../../types'

/** The slicers as the Printer panel and menu list them. */
export const SLICERS: { id: SlicerTarget; label: string }[] = [
  { id: 'orca', label: 'Orca' },
  { id: 'bambu', label: 'Bambu' },
  { id: 'snapmaker', label: 'Snapmaker Orca' },
  { id: 'prusa', label: 'Prusa' },
]
