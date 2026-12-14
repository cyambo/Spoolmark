import type { SlicerTarget } from '../types'

/**
 * Printers the 3MF can name, so the slicer opens it with that printer
 * selected and the model centred on that printer's bed.
 *
 * Names, bed sizes and heights are copied from the system presets shipped
 * with Bambu Studio and Orca Slicer (resources/profiles/<vendor>/machine).
 * Preset names must match exactly: the slicer looks the printer up by
 * `printer_settings_id`, which is `${model} ${nozzle} nozzle`.
 */
export type PrinterProfile = {
  id: string
  /** Shown in the Printer menu. */
  label: string
  /** The slicer's `printer_model`. */
  model: string
  /** Slicers that ship a system preset for this printer. */
  slicers: SlicerTarget[]
  /** Build plate width × depth (mm), origin at the front-left corner. */
  bed: [number, number]
  /** `printable_height` (mm), exactly as the system preset has it. */
  height: number
  /** Nozzle sizes (mm) that have a system preset. */
  nozzles: number[]
}

/** Id for "leave the printer the slicer already has selected". */
export const NO_PRINTER = 'none'

const BBS: SlicerTarget[] = ['bambu', 'orca']
const ALL_BAMBU_NOZZLES = [0.2, 0.4, 0.6, 0.8]

function bambu(
  model: string,
  bed: [number, number],
  height: number,
  slicers: SlicerTarget[] = BBS,
): PrinterProfile {
  return {
    id: model.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    label: model.replace(/^Bambu Lab /, 'Bambu '),
    model,
    slicers,
    bed,
    height,
    nozzles: ALL_BAMBU_NOZZLES,
  }
}

export const PRINTER_PROFILES: PrinterProfile[] = [
  bambu('Bambu Lab A1 mini', [180, 180], 180),
  bambu('Bambu Lab A1', [256, 256], 256),
  bambu('Bambu Lab A2L', [330, 320], 325),
  bambu('Bambu Lab P1P', [256, 256], 250),
  bambu('Bambu Lab P1S', [256, 256], 250),
  bambu('Bambu Lab P2S', [256, 256], 256),
  // Bambu Studio only so far: Orca Slicer has no preset for it yet.
  bambu('Bambu Lab P3C', [256, 256], 260, ['bambu']),
  bambu('Bambu Lab X1', [256, 256], 250),
  bambu('Bambu Lab X1 Carbon', [256, 256], 250),
  bambu('Bambu Lab X1E', [256, 256], 250),
  bambu('Bambu Lab X2D', [256, 256], 261),
  bambu('Bambu Lab H2S', [340, 320], 340),
  bambu('Bambu Lab H2D', [350, 320], 325),
  bambu('Bambu Lab H2D Pro', [350, 320], 325),
  bambu('Bambu Lab H2C', [330, 320], 325),
  // Bambu Studio only so far: Orca Slicer has no preset for it yet.
  bambu('Bambu Lab H3C', [330, 320], 325, ['bambu']),
  // Other makes. `slicers` lists Bambu Studio only where its preset covers
  // every nozzle below (it ships some of these, but often only 0.4 mm).
  {
    id: 'prusa-mk4s',
    label: 'Prusa MK4S',
    model: 'Prusa MK4S',
    slicers: ['orca', 'prusa'],
    bed: [250, 210],
    height: 220,
    nozzles: [0.4, 0.6, 0.8],
  },
  {
    id: 'prusa-mk3s',
    label: 'Prusa MK3S',
    model: 'Prusa MK3S',
    slicers: ['orca', 'prusa'],
    bed: [250, 210],
    height: 210,
    nozzles: [0.4, 0.6, 0.8],
  },
  {
    id: 'prusa-core-one',
    label: 'Prusa CORE One',
    model: 'Prusa CORE One',
    slicers: ['orca', 'prusa'],
    bed: [250, 220],
    height: 270,
    nozzles: [0.4, 0.6, 0.8],
  },
  {
    id: 'prusa-xl',
    label: 'Prusa XL',
    model: 'Prusa XL',
    slicers: ['orca', 'prusa'],
    bed: [360, 360],
    height: 360,
    nozzles: [0.4, 0.6, 0.8],
  },
  {
    id: 'prusa-mini',
    label: 'Prusa MINI',
    model: 'Prusa MINI',
    slicers: ['orca', 'prusa'],
    bed: [180, 180],
    height: 180,
    nozzles: [0.4, 0.6, 0.8],
  },
  {
    id: 'creality-k1c',
    label: 'Creality K1C',
    model: 'Creality K1C',
    slicers: ['orca', 'bambu'],
    bed: [220, 220],
    height: 250,
    nozzles: [0.4, 0.6, 0.8],
  },
  {
    id: 'creality-k2-plus',
    label: 'Creality K2 Plus',
    model: 'Creality K2 Plus',
    slicers: ['orca'],
    bed: [350, 350],
    height: 350,
    nozzles: [0.2, 0.4, 0.6, 0.8],
  },
  {
    id: 'creality-ender-3-v3',
    label: 'Creality Ender-3 V3',
    model: 'Creality Ender-3 V3',
    slicers: ['orca'],
    bed: [220, 220],
    height: 250,
    nozzles: [0.4, 0.6, 0.8],
  },
  {
    id: 'elegoo-centauri-carbon',
    label: 'Elegoo Centauri Carbon',
    model: 'Elegoo Centauri Carbon',
    slicers: ['orca'],
    bed: [256, 256],
    height: 256,
    nozzles: [0.2, 0.4, 0.6, 0.8],
  },
]

export function printersFor(slicer: SlicerTarget): PrinterProfile[] {
  return PRINTER_PROFILES.filter((p) => p.slicers.includes(slicer))
}

/** The printer with this id, if the slicer has a preset for it. */
export function findPrinter(id: string | null | undefined, slicer: SlicerTarget): PrinterProfile | null {
  if (!id || id === NO_PRINTER) return null
  return printersFor(slicer).find((p) => p.id === id) ?? null
}

/** Bed centre (mm) when no printer is chosen: a 256 mm Bambu plate, or a Prusa MK4. */
const DEFAULT_BED_CENTER: Record<SlicerTarget, [number, number]> = {
  bambu: [128, 128],
  orca: [128, 128],
  prusa: [125, 105],
}

export function bedCenter(printer: PrinterProfile | null, slicer: SlicerTarget): [number, number] {
  if (!printer) return DEFAULT_BED_CENTER[slicer]
  return [printer.bed[0] / 2, printer.bed[1] / 2]
}

/** The nozzle the preset is for: the one asked for, else 0.4 mm. */
export function presetNozzle(printer: PrinterProfile, nozzleMm: number): number {
  return printer.nozzles.includes(nozzleMm) ? nozzleMm : 0.4
}

/** `printer_settings_id` of the system preset, e.g. "Bambu Lab X1 Carbon 0.4 nozzle". */
export function printerPresetName(printer: PrinterProfile, nozzleMm: number): string {
  return `${printer.model} ${presetNozzle(printer, nozzleMm)} nozzle`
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
  const nozzle = presetNozzle(printer, nozzleMm)
  const [w, d] = printer.bed
  const different = Array.from({ length: filamentCount + 2 }, () => '')
  different[filamentCount + 1] = 'printable_height'
  return {
    printer_settings_id: printerPresetName(printer, nozzle),
    printer_model: printer.model,
    printer_variant: String(nozzle),
    printable_area: ['0x0', `${w}x0`, `${w}x${d}`, `0x${d}`],
    printable_height: String(printer.height),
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
