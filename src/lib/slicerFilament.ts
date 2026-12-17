/**
 * What the 3MF tells the slicer about each filament slot: its material type,
 * vendor, the generic preset to start from, and its TD.
 */

import type { BbsSlicer, Filament, FilamentMix } from '../types'
import { filamentTd, mixEffectiveTd } from './color'

/**
 * Filament types Spoolmark writes as-is. All are in OrcaSlicer's material
 * list (src/libslic3r/MaterialType.cpp), which Bambu Studio shares.
 */
export const SLICER_FILAMENT_TYPES = [
  'PLA',
  'PLA-CF',
  'PETG',
  'PETG-CF',
  'PETG-GF',
  'PCTG',
  'PET',
  'ABS',
  'ABS-CF',
  'ABS-GF',
  'ASA',
  'ASA-CF',
  'TPU',
  'PC',
  'PC-CF',
  'PA',
  'PA-CF',
  'PA-GF',
  'PVA',
  'PVB',
  'HIPS',
  'PP',
] as const

/** Suggestions for the Material field, most common first. */
export const MATERIAL_SUGGESTIONS = [
  'PLA',
  'PETG',
  'PCTG',
  'ABS',
  'ASA',
  'TPU',
  'PC',
  'PA',
  'PLA-CF',
  'PETG-CF',
  'PVB',
] as const

/**
 * Types with a "Generic <type>" filament preset in both Orca and Bambu Studio
 * (Orca also has Generic PCTG). Anything else starts from Generic PLA.
 */
const GENERIC_PRESETS: Record<'orca' | 'bambu', ReadonlySet<string>> = {
  orca: new Set(['PLA', 'PETG', 'PCTG', 'ABS', 'ASA', 'TPU', 'PC', 'PA']),
  bambu: new Set(['PLA', 'PETG', 'ABS', 'ASA', 'TPU', 'PC', 'PA']),
}

const KNOWN = new Set<string>(SLICER_FILAMENT_TYPES)

/**
 * The slicer's filament type for a material as people write it ("Silk PLA",
 * "PolyLite PETG", "Nylon", "PETG Carbon Fiber"…). Missing or unknown = PLA.
 */
export function slicerFilamentType(material: string | undefined): string {
  const raw = (material ?? '').trim().toUpperCase()
  if (!raw) return 'PLA'
  if (KNOWN.has(raw)) return raw
  const t = raw.replace(/\s+/g, ' ')
  const fibre = /\bCF\b|-CF\b|CARBON/.test(t) ? '-CF' : /\bGF\b|-GF\b|GLASS/.test(t) ? '-GF' : ''
  let base: string | null = null
  if (/TPU|TPE|FLEX|RUBBERJET/.test(t)) base = 'TPU'
  else if (/PCTG/.test(t)) base = 'PCTG'
  else if (/PETG|\bCPE\b/.test(t)) base = 'PETG'
  else if (/\bPET\b/.test(t)) base = 'PET'
  else if (/\bASA/.test(t)) base = 'ASA'
  else if (/ABS/.test(t)) base = 'ABS'
  else if (/NYLON|\bPA(\d|-|HT|\b)/.test(t)) base = 'PA'
  else if (/\bPVB/.test(t)) base = 'PVB'
  else if (/\bPVA/.test(t)) base = 'PVA'
  else if (/HIPS/.test(t)) base = 'HIPS'
  else if (/\bPC\b|POLYCARBONATE/.test(t)) base = 'PC'
  else if (/\bPP\b|POLYPROPYLENE/.test(t)) base = 'PP'
  else if (/PLA|PANCHROMA|POLYTERRA|TEXTURA/.test(t)) base = 'PLA'
  if (!base) return 'PLA'
  return KNOWN.has(base + fibre) ? base + fibre : base
}

/** The generic filament preset to name for a type in this slicer. */
export function genericFilamentPreset(type: string, slicer: BbsSlicer): string {
  // Snapmaker Orca is an Orca fork with Orca's filament library.
  const presets = GENERIC_PRESETS[slicer === 'snapmaker' ? 'orca' : slicer]
  return `Generic ${presets.has(type) ? type : 'PLA'}`
}

export function filamentVendor(f: Filament | undefined): string {
  return f?.brand?.trim() || 'Generic'
}

/** TD in mm as a string for the slicer, two decimals at most. */
function tdString(td: number): string {
  return String(Math.round(td * 100) / 100)
}

export interface SlotFilamentInfo {
  type: string
  vendor: string
  settingsId: string
  /** Measured, typed or library TD; estimated from the colour when unset. */
  td: string
}

/**
 * Material, vendor, preset and TD for each export slot. A mix slot takes the
 * material of its largest component (the slicer prints it with that preset),
 * the vendor its components share (Generic when they differ), and the TD of
 * the blend (optical depths add).
 */
export function slotFilamentInfo(
  slots: FilamentMix[],
  filaments: Filament[],
  slicer: BbsSlicer,
): SlotFilamentInfo[] {
  return slots.map((m) => {
    const comps = m.components.filter((c) => filaments[c.filamentIndex])
    const main = [...comps].sort((a, b) => b.ratio - a.ratio)[0]
    const mainFilament = main ? filaments[main.filamentIndex] : undefined
    const type = slicerFilamentType(mainFilament?.material)
    const vendors = new Set(comps.map((c) => filamentVendor(filaments[c.filamentIndex])))
    const vendor = vendors.size === 1 ? [...vendors][0]! : 'Generic'
    const td =
      m.isPure || comps.length <= 1
        ? mainFilament
          ? filamentTd(mainFilament)
          : 4
        : mixEffectiveTd(comps, filaments)
    return {
      type,
      vendor,
      settingsId: genericFilamentPreset(type, slicer),
      td: tdString(td),
    }
  })
}
