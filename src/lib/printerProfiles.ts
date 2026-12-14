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
  /**
   * How the printer can be fed: the printer alone first, then with each
   * multi-material unit (AMS, MMU3, …) or toolhead option it takes.
   */
  setups: FilamentSetup[]
}

/** One way a printer can be fed, and how many filaments that holds. */
export type FilamentSetup = {
  id: string
  /** Shown in the Filament setup menu. */
  label: string
  /** Filaments loaded at once (external spools plus unit slots). */
  slots: number
}

/** Most filaments a project can have. */
export const MAX_FILAMENTS = 16
/** Fewest: the object plus one sticker colour. */
export const MIN_FILAMENTS = 2
/** Setup id for "any number of filaments, set with the slider". */
export const CUSTOM_SETUP = 'custom'

/** Id for "leave the printer the slicer already has selected". */
export const NO_PRINTER = 'none'

const BBS: SlicerTarget[] = ['bambu', 'orca']
const ALL_BAMBU_NOZZLES = [0.2, 0.4, 0.6, 0.8]

function plural(n: number, word: string) {
  return n === 1 ? word : `${word}s`
}

/** The printer on its own: one external spool per nozzle. */
function alone(spools: number): FilamentSetup {
  return {
    id: 'none',
    label: `No multi-material unit (${spools} ${plural(spools, 'filament')})`,
    slots: spools,
  }
}

/**
 * One to `maxUnits` units of `perUnit` slots each, on top of nothing: the
 * unit takes over the nozzle's spool. Capped at MAX_FILAMENTS.
 */
function units(id: string, name: string, perUnit: number, maxUnits: number): FilamentSetup[] {
  return Array.from({ length: maxUnits }, (_, i) => {
    const n = i + 1
    const slots = Math.min(MAX_FILAMENTS, n * perUnit)
    return {
      id: n === 1 ? id : `${id}-${n}`,
      label: `${n === 1 ? '' : `${n} × `}${name} (${slots} filaments)`,
      slots,
    }
  })
}

const AMS_LITE = units('ams-lite', 'AMS lite', 4, 1)
/** AMS / AMS 2 Pro: up to four on X1, P1, P2, H2 and X2 printers. */
const AMS = units('ams', 'AMS', 4, 4)
const MMU3 = units('mmu3', 'MMU3', 5, 1)
const CFS = units('cfs', 'CFS', 4, 4)

function bambu(
  model: string,
  bed: [number, number],
  height: number,
  setups: FilamentSetup[],
): PrinterProfile {
  return {
    id: model.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    label: model.replace(/^Bambu Lab /, 'Bambu '),
    model,
    slicers: BBS,
    bed,
    height,
    nozzles: ALL_BAMBU_NOZZLES,
    setups,
  }
}

const SINGLE_AMS = [alone(1), ...AMS]
/** H2D, H2C and X2D: two nozzles, so two spools without an AMS. */
const DUAL_AMS = [alone(2), ...AMS]

export const PRINTER_PROFILES: PrinterProfile[] = [
  bambu('Bambu Lab A1 mini', [180, 180], 180, [alone(1), ...AMS_LITE]),
  bambu('Bambu Lab A1', [256, 256], 256, [alone(1), ...AMS_LITE]),
  bambu('Bambu Lab A2L', [330, 320], 325, [alone(1), ...AMS_LITE, ...AMS]),
  bambu('Bambu Lab P1P', [256, 256], 250, SINGLE_AMS),
  bambu('Bambu Lab P1S', [256, 256], 250, SINGLE_AMS),
  bambu('Bambu Lab P2S', [256, 256], 256, SINGLE_AMS),
  bambu('Bambu Lab X1', [256, 256], 250, SINGLE_AMS),
  bambu('Bambu Lab X1 Carbon', [256, 256], 250, SINGLE_AMS),
  bambu('Bambu Lab X1E', [256, 256], 250, SINGLE_AMS),
  bambu('Bambu Lab X2D', [256, 256], 261, DUAL_AMS),
  bambu('Bambu Lab H2S', [340, 320], 340, SINGLE_AMS),
  bambu('Bambu Lab H2D', [350, 320], 325, DUAL_AMS),
  bambu('Bambu Lab H2D Pro', [350, 320], 325, DUAL_AMS),
  bambu('Bambu Lab H2C', [330, 320], 325, DUAL_AMS),
  // Orca's own presets for other makes (Bambu Studio has none of these).
  {
    id: 'prusa-mk4s',
    label: 'Prusa MK4S',
    model: 'Prusa MK4S',
    slicers: ['orca', 'prusa'],
    bed: [250, 210],
    height: 220,
    nozzles: [0.4, 0.6, 0.8],
    setups: [alone(1), ...MMU3],
  },
  {
    id: 'prusa-mk3s',
    label: 'Prusa MK3S',
    model: 'Prusa MK3S',
    slicers: ['orca', 'prusa'],
    bed: [250, 210],
    height: 210,
    nozzles: [0.4, 0.6, 0.8],
    setups: [alone(1), ...MMU3],
  },
  {
    id: 'prusa-core-one',
    label: 'Prusa CORE One',
    model: 'Prusa CORE One',
    slicers: ['orca', 'prusa'],
    bed: [250, 220],
    height: 270,
    nozzles: [0.4, 0.6, 0.8],
    setups: [alone(1), ...MMU3],
  },
  {
    id: 'prusa-xl',
    label: 'Prusa XL',
    model: 'Prusa XL',
    slicers: ['orca', 'prusa'],
    bed: [360, 360],
    height: 360,
    nozzles: [0.4, 0.6, 0.8],
    setups: [
      { id: 'xl-1', label: '1 toolhead (1 filament)', slots: 1 },
      { id: 'xl-2', label: '2 toolheads (2 filaments)', slots: 2 },
      { id: 'xl-5', label: '5 toolheads (5 filaments)', slots: 5 },
    ],
  },
  {
    id: 'prusa-mini',
    label: 'Prusa MINI',
    model: 'Prusa MINI',
    slicers: ['orca', 'prusa'],
    bed: [180, 180],
    height: 180,
    nozzles: [0.4, 0.6, 0.8],
    setups: [alone(1)],
  },
  {
    id: 'creality-k1c',
    label: 'Creality K1C',
    model: 'Creality K1C',
    slicers: ['orca'],
    bed: [220, 220],
    height: 250,
    nozzles: [0.4, 0.6, 0.8],
    setups: [alone(1)],
  },
  {
    id: 'creality-k2-plus',
    label: 'Creality K2 Plus',
    model: 'Creality K2 Plus',
    slicers: ['orca'],
    bed: [350, 350],
    height: 350,
    nozzles: [0.2, 0.4, 0.6, 0.8],
    setups: [alone(1), ...CFS],
  },
  {
    id: 'creality-ender-3-v3',
    label: 'Creality Ender-3 V3',
    model: 'Creality Ender-3 V3',
    slicers: ['orca'],
    bed: [220, 220],
    height: 250,
    nozzles: [0.4, 0.6, 0.8],
    setups: [alone(1)],
  },
  {
    id: 'elegoo-centauri-carbon',
    label: 'Elegoo Centauri Carbon',
    model: 'Elegoo Centauri Carbon',
    slicers: ['orca'],
    bed: [256, 256],
    height: 256,
    nozzles: [0.2, 0.4, 0.6, 0.8],
    setups: [alone(1)],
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

/** The setup with this id; null means Custom (the slider sets the count). */
export function findSetup(printer: PrinterProfile, id: string | null | undefined): FilamentSetup | null {
  if (id === CUSTOM_SETUP) return null
  return printer.setups.find((s) => s.id === id) ?? null
}

/**
 * Setup to start a newly picked printer on: the smallest that holds
 * `filamentCount`, else the biggest it has.
 */
export function defaultSetup(printer: PrinterProfile, filamentCount: number): FilamentSetup {
  const bySize = [...printer.setups].sort((a, b) => a.slots - b.slots)
  return bySize.find((s) => s.slots >= filamentCount) ?? bySize[bySize.length - 1]!
}

/** Most filaments the setup allows (never below MIN_FILAMENTS); null = Custom. */
export function setupCapacity(setup: FilamentSetup | null): number {
  if (!setup) return MAX_FILAMENTS
  return Math.min(MAX_FILAMENTS, Math.max(MIN_FILAMENTS, setup.slots))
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
