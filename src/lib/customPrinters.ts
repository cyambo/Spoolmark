import type { PrinterProfile } from './printerProfiles'
import { MAX_FILAMENTS, type FilamentSetup } from './printerSetups'

/**
 * A printer the user describes by hand: a machine the slicers ship no preset
 * for, or one they've changed. It has a bed and a build height, so the model
 * is centered on its bed and Spoolmark warns when the model won't fit, and a
 * filament count for the Filament setup.
 *
 * The 3MF names no printer preset for it: the slicer keeps the printer it has
 * selected (the user's own preset). Naming a user preset doesn't work: Orca
 * and Bambu Studio only fill a project's missing printer keys from a system
 * preset, so a user preset would open with default values over it.
 */
export type CustomPrinter = {
  /** Always starts with CUSTOM_PRINTER_PREFIX. */
  id: string
  name: string
  /** Build plate width × depth (mm). */
  bed: [number, number]
  /** Build height (mm). */
  height: number
  /** Filaments it holds at once. */
  filaments: number
}

export const CUSTOM_PRINTERS_KEY = 'spoolmark-custom-printers'
export const CUSTOM_PRINTER_PREFIX = 'custom-'
/** Biggest bed side or height accepted (mm). */
export const MAX_PRINTER_MM = 2000
/** Smallest. */
export const MIN_PRINTER_MM = 10

export function newCustomPrinterId(): string {
  return `${CUSTOM_PRINTER_PREFIX}${crypto.randomUUID()}`
}

export function isCustomPrinterId(id: string | null | undefined): boolean {
  return !!id && id.startsWith(CUSTOM_PRINTER_PREFIX)
}

/** A size in mm within range, to 0.1 mm; null if it isn't a number in range. */
export function parsePrinterMm(raw: unknown): number | null {
  const n = typeof raw === 'string' ? Number(raw.trim().replace(',', '.')) : Number(raw)
  if (!Number.isFinite(n) || n < MIN_PRINTER_MM || n > MAX_PRINTER_MM) return null
  return Math.round(n * 10) / 10
}

/** Filament count clamped to 1–MAX_FILAMENTS; null if it isn't a whole number. */
export function parseFilamentCount(raw: unknown): number | null {
  const n = typeof raw === 'string' ? Number(raw.trim()) : Number(raw)
  if (!Number.isInteger(n)) return null
  return Math.min(MAX_FILAMENTS, Math.max(1, n))
}

function sanitizeOne(raw: unknown): CustomPrinter | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 60) : ''
  if (!name) return null
  const bed = Array.isArray(r.bed) ? r.bed : []
  const w = parsePrinterMm(bed[0])
  const d = parsePrinterMm(bed[1])
  const h = parsePrinterMm(r.height)
  if (w == null || d == null || h == null) return null
  return {
    id: isCustomPrinterId(r.id as string) ? (r.id as string) : newCustomPrinterId(),
    name,
    bed: [w, d],
    height: h,
    filaments: parseFilamentCount(r.filaments) ?? 1,
  }
}

/** Custom printers from storage JSON; drops entries that can't be used. */
export function sanitizeCustomPrinters(raw: unknown): CustomPrinter[] {
  if (!Array.isArray(raw)) return []
  const out: CustomPrinter[] = []
  const ids = new Set<string>()
  for (const entry of raw) {
    const p = sanitizeOne(entry)
    if (!p) continue
    if (ids.has(p.id)) p.id = newCustomPrinterId()
    ids.add(p.id)
    out.push(p)
  }
  return out
}

export function loadCustomPrinters(
  storage: Pick<Storage, 'getItem'> = localStorage,
): CustomPrinter[] {
  try {
    return sanitizeCustomPrinters(JSON.parse(storage.getItem(CUSTOM_PRINTERS_KEY) ?? '[]'))
  } catch {
    return []
  }
}

/** Add the printer, or replace the one with its id. */
export function upsertCustomPrinter(list: CustomPrinter[], entry: CustomPrinter): CustomPrinter[] {
  const i = list.findIndex((p) => p.id === entry.id)
  if (i < 0) return [...list, entry]
  const next = [...list]
  next[i] = entry
  return next
}

/** The one Filament setup a custom printer has. */
export function customPrinterSetup(p: CustomPrinter): FilamentSetup {
  return {
    id: 'own',
    label: `As set for this printer (${p.filaments} ${p.filaments === 1 ? 'filament' : 'filaments'})`,
    slots: p.filaments,
  }
}

/** The custom printer as the Printer menu and the export see it (the same for every slicer). */
export function customPrinterProfile(p: CustomPrinter): PrinterProfile {
  return {
    id: p.id,
    brand: 'Custom',
    label: p.name,
    model: p.name,
    bed: p.bed,
    origin: [0, 0],
    height: p.height,
    nozzles: [],
    presets: null,
    custom: true,
    setups: [customPrinterSetup(p)],
  }
}
