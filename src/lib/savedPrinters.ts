import { isSlicerTarget, type SlicerTarget } from '../types'
import { DEFAULT_NOZZLE_MM, NOZZLE_OPTIONS_MM } from './printCheck'
import { NO_PRINTER } from './printerProfiles'
import { clampLayerHeight } from './mixLayers'

/**
 * A printer the user saved for later: the slicer, printer preset, filament
 * setup, nozzle and layer settings, so switching between machines is one click. Filaments are
 * not part of it: spools move between printers, and My filaments is where
 * they are kept.
 */
export type SavedPrinter = {
  id: string
  name: string
  slicerTarget: SlicerTarget
  /** Printer preset id, or NO_PRINTER for "keep the slicer's printer". */
  printerId: string
  /** The printer's filament setup (AMS, MMU3, …, or "custom"); missing = as last chosen. */
  filamentSetupId?: string
  nozzleMm: number
  /** Missing (saved before these were kept) = the current values stay. */
  layerHeightMm?: number
  mixSublayers?: boolean
}

export const SAVED_PRINTERS_KEY = 'spoolmark-saved-printers'

function sanitizeOne(raw: unknown): SavedPrinter | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const name = typeof r.name === 'string' ? r.name.trim() : ''
  if (!name) return null
  const slicerTarget = isSlicerTarget(r.slicerTarget) ? r.slicerTarget : 'orca'
  const nozzle = Number(r.nozzleMm)
  const nozzleMm = (NOZZLE_OPTIONS_MM as readonly number[]).includes(nozzle)
    ? nozzle
    : DEFAULT_NOZZLE_MM
  return {
    id: typeof r.id === 'string' && r.id ? r.id : crypto.randomUUID(),
    name,
    slicerTarget,
    printerId: typeof r.printerId === 'string' && r.printerId ? r.printerId : NO_PRINTER,
    ...(typeof r.filamentSetupId === 'string' && r.filamentSetupId
      ? { filamentSetupId: r.filamentSetupId }
      : {}),
    // Entries saved before printers stopped keeping filaments still have
    // `filaments` and `baseFilamentIndex`: they are dropped here.
    nozzleMm,
    ...(typeof r.layerHeightMm === 'number' && Number.isFinite(r.layerHeightMm)
      ? { layerHeightMm: clampLayerHeight(r.layerHeightMm) }
      : {}),
    ...(typeof r.mixSublayers === 'boolean' ? { mixSublayers: r.mixSublayers } : {}),
  }
}

/** Saved printers from storage JSON; drops entries that can't be used. */
export function sanitizeSavedPrinters(raw: unknown): SavedPrinter[] {
  if (!Array.isArray(raw)) return []
  const out: SavedPrinter[] = []
  const ids = new Set<string>()
  for (const entry of raw) {
    const p = sanitizeOne(entry)
    if (!p) continue
    if (ids.has(p.id)) p.id = crypto.randomUUID()
    ids.add(p.id)
    out.push(p)
  }
  return out
}

export function loadSavedPrinters(storage: Pick<Storage, 'getItem'> = localStorage): SavedPrinter[] {
  try {
    return sanitizeSavedPrinters(JSON.parse(storage.getItem(SAVED_PRINTERS_KEY) ?? '[]'))
  } catch {
    return []
  }
}

/**
 * Whether this saved printer is what is set up now, for the check mark in the
 * Printer menu. An entry without a filament setup matches any.
 */
export function isCurrentSavedPrinter(
  saved: SavedPrinter,
  current: Pick<
    SavedPrinter,
    'slicerTarget' | 'printerId' | 'filamentSetupId' | 'nozzleMm' | 'layerHeightMm' | 'mixSublayers'
  >,
): boolean {
  return (
    saved.slicerTarget === current.slicerTarget &&
    saved.printerId === current.printerId &&
    saved.nozzleMm === current.nozzleMm &&
    (saved.layerHeightMm === undefined || saved.layerHeightMm === current.layerHeightMm) &&
    (saved.mixSublayers === undefined || saved.mixSublayers === current.mixSublayers) &&
    (!saved.filamentSetupId || saved.filamentSetupId === current.filamentSetupId)
  )
}

/**
 * Add a saved printer, or replace the one with the same name (case
 * insensitive) so saving twice under one name updates it.
 */
export function upsertSavedPrinter(list: SavedPrinter[], entry: SavedPrinter): SavedPrinter[] {
  const key = entry.name.trim().toLowerCase()
  const i = list.findIndex((p) => p.name.trim().toLowerCase() === key)
  if (i < 0) return [...list, entry]
  const next = [...list]
  next[i] = { ...entry, id: list[i]!.id }
  return next
}
