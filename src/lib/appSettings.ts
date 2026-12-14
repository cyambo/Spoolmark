import type { Filament, SlicerTarget } from '../types'
import { DEFAULT_NOZZLE_MM, NOZZLE_OPTIONS_MM } from './printCheck'
import { sanitizeFilaments } from './projectFile'

/**
 * Settings kept in the browser between visits (localStorage): filaments,
 * slicer, printer, nozzle, object filament and the stamp-grouping choice.
 * Each loader falls back to the default on a missing or damaged value.
 */
export const SETTINGS_KEYS = {
  filaments: 'spoolmark-filaments',
  slicer: 'spoolmark-slicer-target',
  objectFilament: 'spoolmark-object-filament',
  nozzle: 'spoolmark-nozzle-mm',
  printer: 'spoolmark-printer',
  stampGrouping: 'spoolmark-stamp-grouping',
} as const

/** Most and fewest filaments a printer setup can have. */
export const MAX_FILAMENTS = 16
export const MIN_FILAMENTS = 2

/** After a stamp run of two or more: ask, always merge, or always keep separate. */
export type StampGrouping = 'ask' | 'merge' | 'separate'

/** Chosen printer id per slicer target (the slicers offer different printers). */
export type PrinterChoice = Partial<Record<SlicerTarget, string>>

export function loadStampGrouping(): StampGrouping {
  const v = localStorage.getItem(SETTINGS_KEYS.stampGrouping)
  return v === 'merge' || v === 'separate' ? v : 'ask'
}

export function saveStampGrouping(pref: StampGrouping) {
  localStorage.setItem(SETTINGS_KEYS.stampGrouping, pref)
}

export function loadPrinterChoice(): PrinterChoice {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEYS.printer) ?? '{}') as unknown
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

export function loadNozzle(): number {
  const v = Number(localStorage.getItem(SETTINGS_KEYS.nozzle))
  return (NOZZLE_OPTIONS_MM as readonly number[]).includes(v) ? v : DEFAULT_NOZZLE_MM
}

export function loadSlicerTarget(): SlicerTarget {
  const v = localStorage.getItem(SETTINGS_KEYS.slicer)
  if (v === 'bambu' || v === 'prusa' || v === 'orca') return v
  return 'orca'
}

export function loadFilaments(): Filament[] {
  try {
    const raw = localStorage.getItem(SETTINGS_KEYS.filaments)
    if (!raw) return defaultFilaments()
    const parsed = sanitizeFilaments(JSON.parse(raw))
    if (parsed.length < MIN_FILAMENTS) return defaultFilaments()
    return resizeFilaments(parsed, parsed.length)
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

const NEW_SLOT_COLORS = ['#F2F2F0', '#1A1A1A', '#C0392B', '#2471A3', '#27AE60', '#F1C40F', '#8E44AD', '#E67E22']

/** Clamp a filament count to what a printer setup can have. */
export function clampFilamentCount(n: number): number {
  return Math.min(MAX_FILAMENTS, Math.max(MIN_FILAMENTS, Math.round(n)))
}

/** Cut the list down, or add numbered manual slots, to `n` filaments. */
export function resizeFilaments(prev: Filament[], n: number): Filament[] {
  const target = clampFilamentCount(n)
  if (prev.length === target) return prev
  if (prev.length > target) return prev.slice(0, target)
  const next = [...prev]
  while (next.length < target) {
    const i = next.length
    next.push({
      id: crypto.randomUUID(),
      name: `Filament ${i + 1}`,
      color: NEW_SLOT_COLORS[i % NEW_SLOT_COLORS.length]!,
      source: 'manual',
    })
  }
  return next
}

/** A sticker's Mix colors never drops below the filament count (or above 32). */
export function clampMaxColors(maxColors: number, filamentCount: number) {
  return Math.min(32, Math.max(filamentCount, maxColors))
}
