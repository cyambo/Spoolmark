import type { PrinterProfile } from './printerProfiles'

/** What the tab on the front of the drawn build plate says. */
export type BedTabLabel = {
  /** The maker, or the printer's own name for a custom printer. */
  name: string
  /** The model without the maker's name in front; empty when there is none. */
  model: string
  /** "0.4 mm nozzle". */
  nozzle: string
}

/**
 * The model name with the brand taken off the front, so the tab doesn't say
 * "Bambu Lab / Bambu X1 Carbon". Catalog labels repeat the brand in full or in
 * part ("Bambu A1" under "Bambu Lab", "BLOCKS RF50" under "Blocks"), so the
 * longest leading run of the brand's words is removed, case ignored.
 */
export function modelWithoutBrand(label: string, brand: string): string {
  const words = brand.trim().split(/\s+/).filter(Boolean)
  for (let n = words.length; n > 0; n--) {
    const prefix = words.slice(0, n).join(' ').toLowerCase()
    const lower = label.toLowerCase()
    if (lower.startsWith(prefix) && (lower.length === prefix.length || /[\s\-_]/.test(lower[prefix.length]))) {
      const rest = label.slice(prefix.length).replace(/^[\s\-_]+/, '')
      if (rest) return rest
    }
  }
  return label
}

/** Trims a nozzle size to at most two decimals ("0.4", "0.25"). */
function nozzleText(mm: number): string {
  return `${Number(mm.toFixed(2))} mm nozzle`
}

/** The tab's three lines for the chosen printer and nozzle. */
export function bedTabLabel(printer: PrinterProfile, nozzleMm: number): BedTabLabel {
  if (printer.custom) return { name: printer.label, model: '', nozzle: nozzleText(nozzleMm) }
  return {
    name: printer.brand,
    model: modelWithoutBrand(printer.label, printer.brand),
    nozzle: nozzleText(nozzleMm),
  }
}

/**
 * Size of the tab on an edge of the plate `length` mm long, the plate being
 * `across` mm the other way (mm). `width` is along the edge where it meets
 * the plate, `depth` how far it sticks out. Real flexible plates have
 * a small one to peel them off by; this one is drawn a little larger than
 * life so its three lines of text can be read with the whole bed in view.
 */
export function plateTabSize(length: number, across: number): { width: number; depth: number } {
  const width = Math.min(Math.max(length * 0.34, 50), 150, length)
  return { width, depth: Math.min(width * 0.3, across * 0.2) }
}

/**
 * How far right of the plate's centre the tab's middle sits (mm): its wide
 * end stops a little short of the right corner, as on a real plate.
 */
export function plateTabOffset(plateWidth: number, tabWidth: number): number {
  const margin = Math.min(10, plateWidth * 0.03)
  return Math.max(0, plateWidth / 2 - margin - tabWidth / 2)
}
