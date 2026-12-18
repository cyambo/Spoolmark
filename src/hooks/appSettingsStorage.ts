/**
 * Settings the app keeps in localStorage between visits (keys
 * `spoolmark-*`; one-off flags are `spoolmark.*`), and the safe loaders that
 * fall back to defaults when a value is missing or broken.
 */
import { isSlicerTarget, SLICER_TARGETS, type Filament, type SlicerTarget } from '../types'
import { clampLayerHeight, DEFAULT_LAYER_HEIGHT_MM } from '../lib/mixLayers'
import { sanitizeFilaments } from '../lib/projectFile'
import { DEFAULT_NOZZLE_MM, NOZZLE_OPTIONS_MM } from '../lib/printCheck'
import { clampChangeSeconds } from '../lib/printTime'
import type { PrinterProfile } from '../lib/printerProfiles'
import {
  CUSTOM_SETUP,
  defaultSetup,
  findSetup,
  MAX_FILAMENTS,
  MIN_FILAMENTS,
  type FilamentSetup,
} from '../lib/printerSetups'
import { starterColor, starterFilaments, starterName } from '../lib/starterFilaments'

export const FILAMENT_KEY = 'spoolmark-filaments'
export const SLICER_KEY = 'spoolmark-slicer-target'
export const OBJECT_FILAMENT_KEY = 'spoolmark-object-filament'
export const NOZZLE_KEY = 'spoolmark-nozzle-mm'
export const LAYER_HEIGHT_KEY = 'spoolmark-layer-height-mm'
export const SUBLAYERS_KEY = 'spoolmark-mix-sublayers'
/** Set once the user says the starter filaments are the ones they have. */
export const FILAMENTS_CONFIRMED_KEY = 'spoolmark.filamentsConfirmed'
export const PRINTER_KEY = 'spoolmark-printer'
export const SETUP_KEY = 'spoolmark-printer-setup'
export const STAMP_GROUP_KEY = 'spoolmark-stamp-grouping'
/** Seconds per filament change for the Export panel's estimate; unset = the printer's typical time. */
export const CHANGE_SECONDS_KEY = 'spoolmark-change-seconds'

export function loadChangeSeconds(): number | null {
  const raw = localStorage.getItem(CHANGE_SECONDS_KEY)
  if (raw == null || raw === '') return null
  const n = Number(raw)
  return Number.isFinite(n) ? clampChangeSeconds(n) : null
}

/** After a stamp run of two or more: ask, always merge, or always keep separate. */
export type StampGrouping = 'ask' | 'merge' | 'separate'

export function loadStampGrouping(): StampGrouping {
  const v = localStorage.getItem(STAMP_GROUP_KEY)
  return v === 'merge' || v === 'separate' ? v : 'ask'
}

/** Name for a copy split off a group: "Logo" → "Logo 2", "Logo 3"… */

/** Chosen printer id per slicer target (the slicers offer different printers). */
export type PrinterChoice = Partial<Record<SlicerTarget, string>>

export function loadPrinterChoice(): PrinterChoice {
  try {
    const raw = JSON.parse(localStorage.getItem(PRINTER_KEY) ?? '{}') as unknown
    if (!raw || typeof raw !== 'object') return {}
    const out: PrinterChoice = {}
    for (const slicer of SLICER_TARGETS) {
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
export function resolveSetup(printer: PrinterProfile, choice: SetupChoice, count: number): FilamentSetup | null {
  const id = choice[printer.id]
  if (id === CUSTOM_SETUP) return null
  return findSetup(printer, id) ?? defaultSetup(printer, count)
}

export function loadNozzle(): number {
  const v = Number(localStorage.getItem(NOZZLE_KEY))
  return (NOZZLE_OPTIONS_MM as readonly number[]).includes(v) ? v : DEFAULT_NOZZLE_MM
}

export function loadLayerHeight(): number {
  const raw = localStorage.getItem(LAYER_HEIGHT_KEY)
  return raw == null ? DEFAULT_LAYER_HEIGHT_MM : clampLayerHeight(Number(raw))
}

export function loadFilaments(): Filament[] {
  try {
    const raw = localStorage.getItem(FILAMENT_KEY)
    if (!raw) return starterFilaments()
    const parsed = sanitizeFilaments(JSON.parse(raw))
    if (parsed.length < 2) return starterFilaments()
    return resizeFilaments(parsed, Math.min(MAX_FILAMENTS, Math.max(MIN_FILAMENTS, parsed.length)))
  } catch {
    return starterFilaments()
  }
}

export function loadSlicerTarget(): SlicerTarget {
  const v = localStorage.getItem(SLICER_KEY)
  return isSlicerTarget(v) ? v : 'orca'
}

export function resizeFilaments(prev: Filament[], n: number): Filament[] {
  const target = Math.min(MAX_FILAMENTS, Math.max(MIN_FILAMENTS, Math.round(n)))
  if (prev.length === target) return prev
  if (prev.length > target) return prev.slice(0, target)
  const next = [...prev]
  while (next.length < target) {
    const i = next.length
    next.push({ id: crypto.randomUUID(), name: starterName(i), color: starterColor(i), source: 'manual' })
  }
  return next
}
