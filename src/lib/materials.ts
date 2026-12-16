/**
 * Base filament materials. FilamentColors' ~150 product-line types ("PLA
 * Extrafill", "PolyLite PETG"…) and the materials people type ("Silk PLA",
 * "PETG-CF") group into these, for browsing the library and so the TD
 * estimate can allow for the material.
 */
export const MATERIAL_FAMILIES = [
  'PLA',
  'PETG',
  'PCTG',
  'ABS',
  'ASA',
  'TPU',
  'PC',
  'Nylon',
  'PVB',
  'Other',
] as const
export type MaterialFamily = (typeof MATERIAL_FAMILIES)[number]

/** Group a product-line type or typed material into its base material. */
export function materialFamily(filamentType: string): MaterialFamily {
  const t = filamentType.toUpperCase()
  if (/TPU|TPE|FLEX|RUBBERJET/.test(t)) return 'TPU'
  if (/PCTG/.test(t)) return 'PCTG'
  if (/PETG|\bCPE|\bPET\b/.test(t)) return 'PETG'
  if (/\bASA/.test(t)) return 'ASA'
  if (/ABS/.test(t)) return 'ABS'
  if (/NYLON|\bPA(\d|-|HT|\b)/.test(t)) return 'Nylon'
  if (/\bPVB/.test(t)) return 'PVB'
  if (/\bPC\b|POLYCARBONATE/.test(t)) return 'PC'
  if (/PLA|PANCHROMA|POLYTERRA|TEXTURA/.test(t)) return 'PLA'
  return 'Other'
}
