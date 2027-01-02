/**
 * Settings the app keeps in localStorage between visits (keys
 * `spoolmark-*`; one-off flags are `spoolmark.*`), and the safe loaders that
 * fall back to defaults when a value is missing or broken.
 */
import { isSlicerTarget, SLICER_TARGETS, type Filament, type SlicerTarget } from '../types'
import { clampLayerHeight, DEFAULT_LAYER_HEIGHT_MM } from '../lib/mixLayers'
import { sanitizeFilaments } from '../lib/projectFile'
import { DEFAULT_NOZZLE_MM, NOZZLE_OPTIONS_MM } from '../lib/printCheck'
import { clampChangeSeconds } from '../lib/filamentChanges'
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
/** The sticker bar's Auto align button; '0' = off. */
export const AUTO_ALIGN_KEY = 'spoolmark-auto-align'
/** Seconds per filament change for the Export window's estimate; unset = the printer's typical time. */
export const CHANGE_SECONDS_KEY = 'spoolmark-change-seconds'

/** Where settings are kept: localStorage in the app, a stand-in in tests and backups. */
type Store = Pick<Storage, 'getItem'>

export function loadChangeSeconds(storage: Store = localStorage): number | null {
  const raw = storage.getItem(CHANGE_SECONDS_KEY)
  if (raw == null || raw === '') return null
  const n = Number(raw)
  return Number.isFinite(n) ? clampChangeSeconds(n) : null
}

/** After a stamp run of two or more: ask, always merge, or always keep separate. */
export type StampGrouping = 'ask' | 'merge' | 'separate'

export function isStampGrouping(v: unknown): v is StampGrouping {
  return v === 'ask' || v === 'merge' || v === 'separate'
}

export function loadStampGrouping(storage: Store = localStorage): StampGrouping {
  const v = storage.getItem(STAMP_GROUP_KEY)
  return isStampGrouping(v) ? v : 'ask'
}

export function loadAutoAlign(storage: Store = localStorage): boolean {
  return storage.getItem(AUTO_ALIGN_KEY) !== '0'
}

/** Name for a copy split off a group: "Logo" → "Logo 2", "Logo 3"… */

/** Chosen printer id per slicer target (the slicers offer different printers). */
export type PrinterChoice = Partial<Record<SlicerTarget, string>>

/** A printer choice from stored or backed-up JSON; null when it isn't an object. */
export function sanitizePrinterChoice(raw: unknown): PrinterChoice | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const out: PrinterChoice = {}
  for (const slicer of SLICER_TARGETS) {
    const id = (raw as Record<string, unknown>)[slicer]
    if (typeof id === 'string') out[slicer] = id
  }
  return out
}

export function loadPrinterChoice(storage: Store = localStorage): PrinterChoice {
  try {
    return sanitizePrinterChoice(JSON.parse(storage.getItem(PRINTER_KEY) ?? '{}')) ?? {}
  } catch {
    return {}
  }
}

/** Chosen filament setup (AMS, MMU3, …) id per printer id. */
export type SetupChoice = Record<string, string>

/** A setup choice from stored or backed-up JSON; null when it isn't an object. */
export function sanitizeSetupChoice(raw: unknown): SetupChoice | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const out: SetupChoice = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string') out[k] = v
  }
  return out
}

export function loadSetupChoice(storage: Store = localStorage): SetupChoice {
  try {
    return sanitizeSetupChoice(JSON.parse(storage.getItem(SETUP_KEY) ?? '{}')) ?? {}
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

export function isNozzleOption(v: unknown): v is number {
  return (NOZZLE_OPTIONS_MM as readonly unknown[]).includes(v)
}

export function loadNozzle(storage: Store = localStorage): number {
  const v = Number(storage.getItem(NOZZLE_KEY))
  return isNozzleOption(v) ? v : DEFAULT_NOZZLE_MM
}

export function loadLayerHeight(storage: Store = localStorage): number {
  const raw = storage.getItem(LAYER_HEIGHT_KEY)
  return raw == null ? DEFAULT_LAYER_HEIGHT_MM : clampLayerHeight(Number(raw))
}

export function loadMixSublayers(storage: Store = localStorage): boolean {
  return storage.getItem(SUBLAYERS_KEY) === '1'
}

/**
 * Loaded filaments from stored or backed-up JSON, made safe; null when there
 * are fewer than MIN_FILAMENTS usable ones.
 */
export function sanitizeLoadedFilaments(raw: unknown): Filament[] | null {
  const parsed = sanitizeFilaments(raw)
  if (parsed.length < MIN_FILAMENTS) return null
  return resizeFilaments(parsed, Math.min(MAX_FILAMENTS, Math.max(MIN_FILAMENTS, parsed.length)))
}

export function loadFilaments(storage: Store = localStorage): Filament[] {
  try {
    const raw = storage.getItem(FILAMENT_KEY)
    if (!raw) return starterFilaments()
    return sanitizeLoadedFilaments(JSON.parse(raw)) ?? starterFilaments()
  } catch {
    return starterFilaments()
  }
}

export function loadSlicerTarget(storage: Store = localStorage): SlicerTarget {
  const v = storage.getItem(SLICER_KEY)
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
