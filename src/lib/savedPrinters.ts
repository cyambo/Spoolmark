import type { Filament, SlicerTarget } from '../types'
import { DEFAULT_NOZZLE_MM, NOZZLE_OPTIONS_MM } from './printCheck'
import { NO_PRINTER } from './printerProfiles'
import { sanitizeFilaments } from './projectFile'
import { MAX_FILAMENTS } from './limits'

/**
 * A printer the user saved for later: the slicer, printer preset, nozzle and
 * the filaments loaded in it, so switching between machines is one click.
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
  filaments: Filament[]
  /** Index into `filaments` of the object filament. */
  baseFilamentIndex: number
}

export const SAVED_PRINTERS_KEY = 'spoolmark-saved-printers'

const SLICERS = new Set<SlicerTarget>(['orca', 'bambu', 'prusa'])

function sanitizeOne(raw: unknown): SavedPrinter | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const name = typeof r.name === 'string' ? r.name.trim() : ''
  if (!name) return null
  const slicerTarget = SLICERS.has(r.slicerTarget as SlicerTarget)
    ? (r.slicerTarget as SlicerTarget)
    : 'orca'
  const filaments = sanitizeFilaments(r.filaments).slice(0, MAX_FILAMENTS)
  if (filaments.length < 2) return null
  const nozzle = Number(r.nozzleMm)
  const nozzleMm = (NOZZLE_OPTIONS_MM as readonly number[]).includes(nozzle)
    ? nozzle
    : DEFAULT_NOZZLE_MM
  const base = Number(r.baseFilamentIndex)
  return {
    id: typeof r.id === 'string' && r.id ? r.id : crypto.randomUUID(),
    name,
    slicerTarget,
    printerId: typeof r.printerId === 'string' && r.printerId ? r.printerId : NO_PRINTER,
    ...(typeof r.filamentSetupId === 'string' && r.filamentSetupId
      ? { filamentSetupId: r.filamentSetupId }
      : {}),
    nozzleMm,
    filaments,
    baseFilamentIndex:
      Number.isInteger(base) && base >= 0 && base < filaments.length ? base : 0,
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
