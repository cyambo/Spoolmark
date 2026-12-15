/**
 * How each printer can be fed: on its own, or with the multi-material units
 * (AMS, MMU3, CFS, …) or toolheads it takes, and how many filaments each
 * setup holds. The printer catalog is generated from slicer presets, which
 * don't say this, so it is kept by hand here, keyed by catalog id. Printers
 * not listed get one filament on their own; Custom covers anything else.
 *
 * Where the slicers ship a separate preset for a printer with its unit
 * ("Prusa MK4S MMU3", "Creality K1C CFS-C", "Prusa XL 5T"), that preset is
 * the one with the unit, and the plain one has no unit to choose.
 */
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

/** A fixed number of toolheads, each with its own spool. */
function toolheads(n: number): FilamentSetup {
  return { id: `tools-${n}`, label: `${n} ${plural(n, 'toolhead')} (${n} ${plural(n, 'filament')})`, slots: n }
}

/**
 * One to `maxUnits` units of `perUnit` slots each. The unit takes over the
 * nozzle's own spool. Capped at MAX_FILAMENTS.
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
/** AMS / AMS 2 Pro: up to four (AMS HT units on top: use Custom). */
const AMS = units('ams', 'AMS', 4, 4)
const SINGLE_AMS = [alone(1), ...AMS]
/** Two nozzles, so two spools without an AMS. */
const DUAL_AMS = [alone(2), ...AMS]
const CFS = [alone(1), ...units('cfs', 'CFS', 4, 4)]
const MMU3 = units('mmu3', 'MMU3', 5, 1)
const CFS_C = units('cfs-c', 'CFS-C', 4, 1)

const SETUPS: Record<string, FilamentSetup[]> = {
  'bambu-lab-a1-mini': [alone(1), ...AMS_LITE],
  'bambu-lab-a1': [alone(1), ...AMS_LITE],
  'bambu-lab-a2l': [alone(1), ...AMS_LITE, ...AMS],
  'bambu-lab-p1p': SINGLE_AMS,
  'bambu-lab-p1s': SINGLE_AMS,
  'bambu-lab-p2s': SINGLE_AMS,
  'bambu-lab-x1': SINGLE_AMS,
  'bambu-lab-x1-carbon': SINGLE_AMS,
  'bambu-lab-x1e': SINGLE_AMS,
  'bambu-lab-h2s': SINGLE_AMS,
  'bambu-lab-x2d': DUAL_AMS,
  'bambu-lab-h2d': DUAL_AMS,
  'bambu-lab-h2d-pro': DUAL_AMS,
  'bambu-lab-h2c': DUAL_AMS,
  'prusa-mk4-mmu3': MMU3,
  'prusa-mk4-mmu3-hf': MMU3,
  'prusa-mk4s-mmu3': MMU3,
  'prusa-mk4s-mmu3-hf': MMU3,
  'prusa-core-one-mmu3': MMU3,
  'prusa-core-one-indx-4t': [toolheads(4)],
  'prusa-core-one-indx-8t': [toolheads(8)],
  'prusa-xl': [toolheads(1), toolheads(2)],
  'prusa-xl-5t': [toolheads(5)],
  'creality-k1-cfs-c': CFS_C,
  'creality-k1c-cfs-c': CFS_C,
  'creality-k1-max-cfs-c': CFS_C,
  'creality-k1-se-cfs-c': CFS_C,
  'creality-k2': CFS,
  'creality-k2-plus': CFS,
  'creality-k2-pro': CFS,
  'snapmaker-u1': [toolheads(4)],
  'snapmaker-j1': [alone(2)],
}

/** Every other Bambu printer takes an AMS. */
function fallback(printerId: string): FilamentSetup[] {
  if (printerId.startsWith('bambu-lab-')) return SINGLE_AMS
  if (/^snapmaker-a[0-9]+-dual/.test(printerId)) return [alone(2)]
  return [alone(1)]
}

/** A catalog printer id, or a printer that may carry its own setups (custom printers). */
export type SetupPrinter = string | { id: string; setups?: FilamentSetup[] }

/** The setups a printer can have, the printer on its own (or its fixed setup) first. */
export function setupsFor(printer: SetupPrinter): FilamentSetup[] {
  if (typeof printer !== 'string') {
    if (printer.setups?.length) return printer.setups
    printer = printer.id
  }
  return SETUPS[printer] ?? fallback(printer)
}

/** The setup with this id; null means Custom (or an id the printer doesn't have). */
export function findSetup(printer: SetupPrinter, id: string | null | undefined): FilamentSetup | null {
  if (!id || id === CUSTOM_SETUP) return null
  return setupsFor(printer).find((s) => s.id === id) ?? null
}

/**
 * Setup to start a newly picked printer on: the smallest that holds
 * `filamentCount`, else the biggest it has.
 */
export function defaultSetup(printer: SetupPrinter, filamentCount: number): FilamentSetup {
  const bySize = [...setupsFor(printer)].sort((a, b) => a.slots - b.slots)
  return bySize.find((s) => s.slots >= filamentCount) ?? bySize[bySize.length - 1]!
}

/** Filaments the setup holds (never below MIN_FILAMENTS); MAX_FILAMENTS for Custom. */
export function setupCapacity(setup: FilamentSetup | null): number {
  if (!setup) return MAX_FILAMENTS
  return Math.min(MAX_FILAMENTS, Math.max(MIN_FILAMENTS, setup.slots))
}

/** "no multi-material unit", "AMS lite", "2 × AMS": the label without its count. */
export function setupShortName(setup: FilamentSetup): string {
  return setup.label.replace(/ \(.*\)$/, '').replace(/^No /, 'no ')
}
