/**
 * Base filament materials. FilamentColors' ~150 product-line types ("PLA
 * Extrafill", "PolyLite PETG"…) group into these; a filament keeps its family
 * so the 3MF names the right slicer filament type and the TD estimate can
 * allow for it.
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

export function isMaterialFamily(v: unknown): v is MaterialFamily {
  return typeof v === 'string' && (MATERIAL_FAMILIES as readonly string[]).includes(v)
}

/** Group a FilamentColors product-line type into its base material. */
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

/**
 * Orca / Bambu Studio `filament_type` for a material, with a matching
 * "Generic …" system profile. Materials without a generic profile there
 * (PVB, Other) and unset ones fall back to PLA, as every slot did before.
 */
const SLICER_TYPES: Partial<Record<MaterialFamily, string>> = {
  PLA: 'PLA',
  PETG: 'PETG',
  PCTG: 'PCTG',
  ABS: 'ABS',
  ASA: 'ASA',
  TPU: 'TPU',
  PC: 'PC',
  Nylon: 'PA',
}

export function slicerFilamentType(material: MaterialFamily | undefined): string {
  return (material && SLICER_TYPES[material]) || 'PLA'
}
