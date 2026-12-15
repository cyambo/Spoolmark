/**
 * The app settings kept in localStorage between visits (filaments, slicer,
 * printer, nozzle, stamp grouping): their keys and safe loaders.
 */
import type { Filament, SlicerTarget } from '../types'
import { MAX_FILAMENTS, MIN_FILAMENTS } from '../lib/limits'
import { DEFAULT_NOZZLE_MM, NOZZLE_OPTIONS_MM } from '../lib/printCheck'
import { CUSTOM_SETUP, defaultSetup, findSetup, type FilamentSetup } from '../lib/printerSetups'
import { sanitizeFilaments } from '../lib/projectFile'

export const FILAMENT_KEY = 'spoolmark-filaments'

export const SLICER_KEY = 'spoolmark-slicer-target'

export const OBJECT_FILAMENT_KEY = 'spoolmark-object-filament'

export const NOZZLE_KEY = 'spoolmark-nozzle-mm'

export const PRINTER_KEY = 'spoolmark-printer'

export const SETUP_KEY = 'spoolmark-printer-setup'

export const STAMP_GROUP_KEY = 'spoolmark-stamp-grouping'

/** After a stamp run of two or more: ask, always merge, or always keep separate. */
export type StampGrouping = 'ask' | 'merge' | 'separate'

export function loadStampGrouping(): StampGrouping {
  const v = localStorage.getItem(STAMP_GROUP_KEY)
  return v === 'merge' || v === 'separate' ? v : 'ask'
}

/** Chosen printer id per slicer target (the slicers offer different printers). */
export type PrinterChoice = Partial<Record<SlicerTarget, string>>

export function loadPrinterChoice(): PrinterChoice {
  try {
    const raw = JSON.parse(localStorage.getItem(PRINTER_KEY) ?? '{}') as unknown
    if (!raw || typeof raw !== 'object') return {}
    const out: PrinterChoice = {}
    for (const slicer of ['orca', 'bambu', 'prusa'] as const) {
      const id = (raw as Record<string, unknown>)[slicer]
      if (typeof id === 'string') out[slicer] = id
    }
    return out
  } catch {
    return {}
  }
}

/** Chosen filament setup (AMS, MMU3, …) id per printer id. */
export type SetupChoice = Record<string, string>

export function loadSetupChoice(): SetupChoice {
  try {
    const raw = JSON.parse(localStorage.getItem(SETUP_KEY) ?? '{}') as unknown
    if (!raw || typeof raw !== 'object') return {}
    const out: SetupChoice = {}
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === 'string') out[k] = v
    }
    return out
  } catch {
    return {}
  }
}

/** The printer's setup: the one chosen, else the smallest that holds `count`. Null = Custom. */
export function resolveSetup(printerId: string, choice: SetupChoice, count: number): FilamentSetup | null {
  const id = choice[printerId]
  if (id === CUSTOM_SETUP) return null
  return findSetup(printerId, id) ?? defaultSetup(printerId, count)
}

export function loadNozzle(): number {
  const v = Number(localStorage.getItem(NOZZLE_KEY))
  return (NOZZLE_OPTIONS_MM as readonly number[]).includes(v) ? v : DEFAULT_NOZZLE_MM
}

export function loadFilaments(): Filament[] {
  try {
    const raw = localStorage.getItem(FILAMENT_KEY)
    if (!raw) return defaultFilaments()
    const parsed = sanitizeFilaments(JSON.parse(raw))
    if (parsed.length < 2) return defaultFilaments()
    return resizeFilaments(parsed, Math.min(MAX_FILAMENTS, Math.max(MIN_FILAMENTS, parsed.length)))
  } catch {
    return defaultFilaments()
  }
}

/**
 * First-run filaments: white for the object, black for outlines and text,
 * red for a bold accent. Between them the mixes give greys, pinks and dark
 * reds, enough to try most logos before loading real spools. The first is
 * the object filament.
 */
export function defaultFilaments(): Filament[] {
  return [
    { id: crypto.randomUUID(), name: 'White', color: '#F2F2F0', source: 'manual' },
    { id: crypto.randomUUID(), name: 'Black', color: '#1A1A1A', source: 'manual' },
    { id: crypto.randomUUID(), name: 'Red', color: '#C0392B', source: 'manual' },
  ]
}

export function loadSlicerTarget(): SlicerTarget {
  const v = localStorage.getItem(SLICER_KEY)
  if (v === 'bambu' || v === 'prusa' || v === 'orca') return v
  return 'orca'
}

export function resizeFilaments(prev: Filament[], n: number): Filament[] {
  const target = Math.min(MAX_FILAMENTS, Math.max(MIN_FILAMENTS, Math.round(n)))
  if (prev.length === target) return prev
  if (prev.length > target) return prev.slice(0, target)
  const next = [...prev]
  const defaults = [
    '#F2F2F0',
    '#1A1A1A',
    '#C0392B',
    '#2471A3',
    '#27AE60',
    '#F1C40F',
    '#8E44AD',
    '#E67E22',
  ]
  while (next.length < target) {
    const i = next.length
    next.push({
      id: crypto.randomUUID(),
      name: `Filament ${i + 1}`,
      color: defaults[i % defaults.length],
      source: 'manual',
    })
  }
  return next
}
