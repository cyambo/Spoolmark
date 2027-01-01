import { SLICER_TARGETS, type BbsSlicer, type SlicerTarget } from '../types'
import { PRINTER_CATALOG } from './printerCatalog.generated'
import type { CatalogPrinter, CatalogSlicerPresets } from './printerCatalogTypes'
import { clampLayerHeight } from './mixLayers'
import type { FilamentSetup } from './printerSetups'

/**
 * Printers the 3MF can name, so the slicer opens it with that printer
 * selected and the model centered on that printer's bed.
 *
 * The list is generated from the system presets shipped with Orca Slicer and
 * Bambu Studio (npm run data:printers, see scripts/update-printer-profiles.ts).
 * Preset names must match exactly: the slicer looks the printer up by
 * `printer_settings_id`, which for most printers is `${model} ${nozzle} nozzle`
 * and for some is spelled differently (e.g. "Snapmaker U1 (0.4 nozzle)").
 */
export type PrinterProfile = {
  id: string
  /** Maker, for grouping the Printer menu. */
  brand: string
  /** Shown in the Printer menu. */
  label: string
  /** The slicer's `printer_model`. */
  model: string
  /** Build plate width × depth (mm). */
  bed: [number, number]
  /** Front-left corner of the build plate (mm); usually 0,0. */
  origin: [number, number]
  /** `printable_height` (mm), as the 0.4 mm system preset has it. */
  height: number
  /** Nozzle sizes (mm) that have a system preset in this slicer (empty for PrusaSlicer). */
  nozzles: number[]
  /** This slicer's presets; null for PrusaSlicer, which only gets the bed center. */
  presets: CatalogSlicerPresets | null
  /**
   * A printer the user made (see customPrinters.ts): the 3MF names no preset
   * for it and keeps the slicer's printer; only its bed is used.
   */
  custom?: true
  /** Its own Filament setups, instead of printerSetups.ts's by id (custom printers). */
  setups?: FilamentSetup[]
}

/** Id for "leave the printer the slicer already has selected". */
export const NO_PRINTER = 'none'

export { PRINTER_CATALOG }

/** Bounding box of a `printable_area` outline ("XxY" corners). */
function areaBox(area: string[]): { origin: [number, number]; bed: [number, number] } {
  const pts = area.map((c) => c.split('x').map(Number))
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  const round = (v: number) => Math.round(v * 1000) / 1000
  const x0 = Math.min(...xs)
  const y0 = Math.min(...ys)
  return {
    origin: [round(x0), round(y0)],
    bed: [round(Math.max(...xs) - x0), round(Math.max(...ys) - y0)],
  }
}

/** The catalog printer as one slicer sees it; null if that slicer has no preset for it. */
function profileFor(p: CatalogPrinter, slicer: SlicerTarget): PrinterProfile | null {
  // PrusaSlicer only gets the model centered: any printer with a known bed will do.
  // Snapmaker Orca is an Orca fork and names printers as Orca does.
  const presets =
    slicer === 'prusa' ? null : (p.presets[slicer === 'snapmaker' ? 'orca' : slicer] ?? null)
  const geometry = presets ?? p.presets.orca ?? p.presets.bambu
  if (!geometry || (slicer !== 'prusa' && !presets)) return null
  return {
    id: p.id,
    brand: p.brand,
    label: p.label,
    model: p.model,
    ...areaBox(geometry.area),
    height: geometry.height,
    nozzles: presets ? Object.keys(presets.nozzles).map(Number) : [],
    presets,
  }
}

const cache = new Map<SlicerTarget, PrinterProfile[]>()

export function printersFor(slicer: SlicerTarget): PrinterProfile[] {
  let list = cache.get(slicer)
  if (!list) {
    list = PRINTER_CATALOG.map((p) => profileFor(p, slicer)).filter((p): p is PrinterProfile => p != null)
    cache.set(slicer, list)
  }
  return list
}

/**
 * Every printer in the catalog, whichever slicer has it. PrusaSlicer takes any
 * printer with a known bed, so its list is the whole catalog.
 */
export function allPrinters(): PrinterProfile[] {
  return printersFor('prusa')
}

/** Printers grouped by brand, in catalog order: the slicer's, or every printer. */
export function printersByBrand(
  slicer: SlicerTarget | 'all',
): { brand: string; printers: PrinterProfile[] }[] {
  const groups: { brand: string; printers: PrinterProfile[] }[] = []
  for (const p of slicer === 'all' ? allPrinters() : printersFor(slicer)) {
    const last = groups[groups.length - 1]
    if (last?.brand === p.brand) last.printers.push(p)
    else groups.push({ brand: p.brand, printers: [p] })
  }
  return groups
}

/**
 * The printer with this id: one of `custom` (the user's own printers, for
 * every slicer), else a catalog printer the slicer has a preset for.
 */
export function findPrinter(
  id: string | null | undefined,
  slicer: SlicerTarget,
  custom: readonly PrinterProfile[] = [],
): PrinterProfile | null {
  if (!id || id === NO_PRINTER) return null
  return custom.find((p) => p.id === id) ?? printersFor(slicer).find((p) => p.id === id) ?? null
}

/**
 * The printer a 3MF for `target` names: the one in use when that slicer has
 * a preset for it (an X1 Carbon moves from Bambu Studio to Orca), else the
 * one last picked for that slicer.
 */
export function printerForSlicer(
  current: PrinterProfile | null,
  lastPickedId: string | undefined,
  target: SlicerTarget,
  custom: PrinterProfile[] = [],
): PrinterProfile | null {
  return (
    (current ? findPrinter(current.id, target, custom) : null) ?? findPrinter(lastPickedId, target, custom)
  )
}

/**
 * The maker's own slicer for printers whose maker has one Spoolmark writes
 * for. Every other printer opens in Orca, which ships presets for nearly all
 * of them.
 */
const MAKER_SLICER: Record<string, SlicerTarget> = {
  'Bambu Lab': 'bambu',
  Prusa: 'prusa',
  Snapmaker: 'snapmaker',
}

/**
 * The slicer to switch to when this printer is picked: its maker's own, else
 * Orca, else the first slicer that has a preset for it. A custom printer, or
 * "keep the slicer's printer", works in every slicer, so `current` stays.
 */
export function printerSlicer(
  id: string,
  current: SlicerTarget,
  custom: readonly PrinterProfile[] = [],
): SlicerTarget {
  if (id === NO_PRINTER || custom.some((p) => p.id === id)) return current
  const entry = PRINTER_CATALOG.find((p) => p.id === id)
  if (!entry) return current
  const has = (s: SlicerTarget) => printersFor(s).some((p) => p.id === id)
  const own = MAKER_SLICER[entry.brand] ?? 'orca'
  if (has(own)) return own
  return SLICER_TARGETS.find(has) ?? current
}

/**
 * The slicer to use for this printer when some slicers are hidden in
 * Preferences: its own (printerSlicer) if shown, else the current slicer,
 * then Orca, then any shown slicer that has a preset for it. Falls back to
 * its own slicer if no shown one can take it.
 */
export function shownPrinterSlicer(
  id: string,
  current: SlicerTarget,
  custom: readonly PrinterProfile[] = [],
  hidden: readonly SlicerTarget[] = [],
): SlicerTarget {
  const own = printerSlicer(id, current, custom)
  if (!hidden.includes(own)) return own
  const has = (s: SlicerTarget) => printersFor(s).some((p) => p.id === id)
  const order: SlicerTarget[] = [current, 'orca', ...SLICER_TARGETS]
  return order.find((s) => !hidden.includes(s) && has(s)) ?? own
}

/** Bed center (mm) when no printer is chosen: a 256 mm Bambu plate, or a Prusa MK4. */
const DEFAULT_BED_CENTER: Record<SlicerTarget, [number, number]> = {
  bambu: [128, 128],
  orca: [128, 128],
  snapmaker: [128, 128],
  prusa: [125, 105],
}

export function bedCenter(printer: PrinterProfile | null, slicer: SlicerTarget): [number, number] {
  if (!printer) return DEFAULT_BED_CENTER[slicer]
  return [printer.origin[0] + printer.bed[0] / 2, printer.origin[1] + printer.bed[1] / 2]
}

/** The nozzle the preset is for: the one asked for, else 0.4 mm, else the first there is. */
export function presetNozzle(printer: PrinterProfile, nozzleMm: number): number {
  if (printer.nozzles.includes(nozzleMm)) return nozzleMm
  if (printer.nozzles.includes(0.4) || !printer.nozzles.length) return 0.4
  return printer.nozzles[0]
}

/** The system preset used for this nozzle: its name, bed outline and height. */
export function printerPreset(
  printer: PrinterProfile,
  nozzleMm: number,
): { nozzle: number; name: string; area: string[]; height: number } {
  const nozzle = presetNozzle(printer, nozzleMm)
  const own = printer.presets?.nozzles[String(nozzle)]
  const [w, d] = printer.bed
  const [x, y] = printer.origin
  return {
    nozzle,
    name: own?.name ?? `${printer.model} ${nozzle} nozzle`,
    area: own?.area ??
      printer.presets?.area ?? [`${x}x${y}`, `${x + w}x${y}`, `${x + w}x${y + d}`, `${x}x${y + d}`],
    height: own?.height ?? printer.height,
  }
}

/** `printer_settings_id` of the system preset, e.g. "Bambu Lab X1 Carbon 0.4 nozzle". */
export function printerPresetName(printer: PrinterProfile, nozzleMm: number): string {
  return printerPreset(printer, nozzleMm).name
}

/** Snapmaker Orca spells some of Orca's process preset names its own way. */
const SNAPMAKER_PROCESS_NAMES: Record<string, string> = {
  '0.20 Standard @Snapmaker U1 (0.4 nozzle)': '0.20mm Standard @Snapmaker U1 (0.4 nozzle)',
}

/**
 * Process keys for the same file: the printer's default process preset, with
 * the layer height the preview was worked out for. Without a named preset the
 * slicer makes one up from its built-in defaults (no prime tower, slow
 * speeds). As with the printer below, the keys listed in the first entry of
 * `different_settings_to_system` are the file's; the rest are the preset's.
 */
export function bbsProcessSettings(
  printer: PrinterProfile,
  nozzleMm: number,
  slicer: BbsSlicer,
  layerHeightMm: number,
): { settings: Record<string, string>; different: string } {
  const named = printer.presets?.nozzles[String(presetNozzle(printer, nozzleMm))]?.process
  if (printer.custom || !named) return { settings: {}, different: '' }
  const height = String(clampLayerHeight(layerHeightMm))
  const settings: Record<string, string> = { layer_height: height }
  // Snapmaker Orca picks a mix's filament by the layer number from the bed,
  // which the preview counts with a first layer as tall as the others.
  if (slicer === 'snapmaker') settings.initial_layer_print_height = height
  return {
    settings: {
      print_settings_id: slicer === 'snapmaker' ? (SNAPMAKER_PROCESS_NAMES[named] ?? named) : named,
      ...settings,
    },
    different: Object.keys(settings).join(';'),
  }
}

/**
 * Printer keys for a Bambu Studio / Orca project_settings.config.
 *
 * The slicer fills every key the file leaves out with built-in defaults, not
 * the named preset's values, unless `different_settings_to_system` lists
 * something for the printer (its last entry): then every key not listed is
 * taken from the system preset. So we list one key whose value matches the
 * preset exactly, and the slicer selects the system preset unmodified.
 */
export function bbsPrinterSettings(
  printer: PrinterProfile,
  nozzleMm: number,
  filamentCount: number,
): Record<string, unknown> {
  // A custom printer has no system preset to name: keep the slicer's printer.
  if (printer.custom) return {}
  const preset = printerPreset(printer, nozzleMm)
  const different = Array.from({ length: filamentCount + 2 }, () => '')
  different[filamentCount + 1] = 'printable_height'
  return {
    printer_settings_id: preset.name,
    printer_model: printer.model,
    printer_variant: String(preset.nozzle),
    printable_area: preset.area,
    printable_height: String(preset.height),
    different_settings_to_system: different,
  }
}

/**
 * Where the model (width × depth × height in mm, as exported) is bigger than
 * the printer's build volume; empty when it fits. Only for a warning: the
 * export goes ahead either way.
 */
export function printerOverflow(
  printer: PrinterProfile,
  size: [number, number, number],
): { axis: 'width' | 'depth' | 'height'; model: number; max: number }[] {
  const max = [printer.bed[0], printer.bed[1], printer.height]
  const axes = ['width', 'depth', 'height'] as const
  // A hair of slack so a model sized exactly to the bed doesn't warn.
  return axes
    .map((axis, i) => ({ axis, model: size[i], max: max[i] }))
    .filter((o) => o.model > o.max + 0.01)
}

/** Lower case with spaces and punctuation dropped, so "kobra2" finds "Kobra 2" and "mk4" "MK4S". */
const compact = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/**
 * Whether the printer matches a search typed in the Printer panel: every word
 * of the query must appear somewhere in its maker and name, in any order.
 * An empty query matches everything.
 */
export function printerMatches(p: Pick<PrinterProfile, 'brand' | 'label'>, query: string): boolean {
  const words = query.split(/\s+/).map(compact).filter(Boolean)
  if (!words.length) return true
  const hay = compact(`${p.brand} ${p.label}`)
  return words.every((w) => hay.includes(w))
}

/** Brand groups with only the printers matching the query; groups left empty are dropped. */
export function filterPrinterGroups(
  groups: { brand: string; printers: PrinterProfile[] }[],
  query: string,
): { brand: string; printers: PrinterProfile[] }[] {
  if (!query.trim()) return groups
  return groups
    .map((g) => ({ brand: g.brand, printers: g.printers.filter((p) => printerMatches(p, query)) }))
    .filter((g) => g.printers.length > 0)
}
