import assert from 'node:assert/strict'
import { allPrinters, findPrinter, NO_PRINTER, PRINTER_CATALOG, printerSlicer, printersByBrand } from './printerProfiles'
import type { PrinterProfile } from './printerProfiles'
import { SLICER_TARGETS } from '../types'

const idOf = (label: string) => {
  const p = PRINTER_CATALOG.find((c) => c.label === label)
  assert.ok(p, label)
  return p.id
}

// Picking a printer switches to its maker's slicer, whatever slicer is on now.
for (const current of SLICER_TARGETS) {
  assert.equal(printerSlicer(idOf('Bambu X1 Carbon'), current), 'bambu')
  assert.equal(printerSlicer(idOf('Snapmaker U1'), current), 'snapmaker')
  assert.equal(printerSlicer(PRINTER_CATALOG.find((c) => c.brand === 'Prusa')!.id, current), 'prusa')
  // A maker with no slicer Spoolmark writes for opens in Orca.
  assert.equal(printerSlicer(PRINTER_CATALOG.find((c) => c.brand === 'Creality')!.id, current), 'orca')
  // Keeping the slicer's printer, a custom printer or an unknown id keeps the slicer.
  assert.equal(printerSlicer(NO_PRINTER, current), current)
  assert.equal(printerSlicer('no-such-printer', current), current)
  const custom = { id: 'custom-1' } as PrinterProfile
  assert.equal(printerSlicer('custom-1', current, [custom]), current)
}

// Every printer in the menu is found in the slicer picking it switches to,
// so the menu never shows a printer that comes back as "none".
assert.equal(allPrinters().length, PRINTER_CATALOG.length)
assert.equal(
  printersByBrand('all').reduce((n, g) => n + g.printers.length, 0),
  PRINTER_CATALOG.length,
)
for (const p of allPrinters()) {
  const slicer = printerSlicer(p.id, 'orca')
  assert.ok(findPrinter(p.id, slicer), `${p.label} in ${slicer}`)
  // Orca is the slicer for every maker without its own, unless Orca lacks it.
  if (!['Bambu Lab', 'Prusa', 'Snapmaker'].includes(p.brand) && findPrinter(p.id, 'orca')) {
    assert.equal(slicer, 'orca', p.label)
  }
}

console.log('printerProfiles: ok')
