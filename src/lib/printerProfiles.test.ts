import assert from 'node:assert/strict'
import { allPrinters, filterPrinterGroups, findPrinter, NO_PRINTER, PRINTER_CATALOG, printerForSlicer, printerMatches, printerSlicer, printersByBrand, shownPrinterSlicer } from './printerProfiles'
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

// Slicers hidden in Preferences: a printer whose own slicer is hidden goes to
// the current slicer when that has a preset for it, else Orca, else any shown one.
{
  const x1 = idOf('Bambu X1 Carbon')
  assert.equal(shownPrinterSlicer(x1, 'orca', [], []), 'bambu', 'nothing hidden: its own')
  assert.equal(shownPrinterSlicer(x1, 'orca', [], ['bambu']), 'orca')
  assert.equal(shownPrinterSlicer(x1, 'prusa', [], ['bambu']), 'prusa', 'the current one first')
  assert.equal(shownPrinterSlicer(x1, 'prusa', [], ['bambu', 'prusa']), 'orca')
  // The fallback always has a preset for the printer.
  for (const s of SLICER_TARGETS) {
    const hidden = SLICER_TARGETS.filter((t) => t !== s)
    const got = shownPrinterSlicer(x1, 'orca', [], hidden)
    if (got !== 'bambu') assert.ok(findPrinter(x1, got), `X1 Carbon in ${got}`)
  }
  // A maker without its own slicer, with Orca hidden: a shown slicer that has it.
  const creality = PRINTER_CATALOG.find((c) => c.brand === 'Creality')!.id
  const got = shownPrinterSlicer(creality, 'bambu', [], ['orca'])
  assert.notEqual(got, 'orca')
  assert.ok(findPrinter(creality, got), `Creality in ${got}`)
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

const x1c = { brand: 'Bambu Lab', label: 'Bambu Lab X1 Carbon' }
const kobra2 = { brand: 'Anycubic', label: 'Anycubic Kobra 2 Neo' }

// Empty and blank queries match everything.
assert.ok(printerMatches(x1c, ''))
assert.ok(printerMatches(x1c, '   '))

// Case-insensitive, words in any order, maker included.
assert.ok(printerMatches(x1c, 'carbon x1'))
assert.ok(printerMatches(x1c, 'BAMBU'))
assert.ok(!printerMatches(x1c, 'x1 prusa'))

// Spaces and punctuation don't matter.
assert.ok(printerMatches(kobra2, 'kobra2'))
assert.ok(printerMatches(kobra2, 'kobra-2 neo'))
assert.ok(!printerMatches(kobra2, 'kobra 3'))

// Groups: only matching printers kept, empty brands dropped.
const all = printersByBrand('all')
assert.equal(filterPrinterGroups(all, ''), all)
const anycubic = filterPrinterGroups(all, 'kobra')
assert.ok(anycubic.length > 0)
assert.ok(anycubic.every((g) => g.printers.length > 0))
assert.ok(anycubic.every((g) => g.printers.every((p) => printerMatches(p, 'kobra'))))
assert.ok(anycubic.some((g) => g.brand === 'Anycubic'))
assert.deepEqual(filterPrinterGroups(all, 'no such printer zzz'), [])

// Exporting for another slicer keeps the printer in use where that slicer has
// it, else takes the one last picked there.
const x1Id = idOf('Bambu X1 Carbon')
const u1Id = idOf('Snapmaker U1')
assert.equal(printerForSlicer(findPrinter(x1Id, 'bambu'), undefined, 'orca')?.id, x1Id)
assert.equal(findPrinter(u1Id, 'bambu'), null)
assert.equal(printerForSlicer(findPrinter(u1Id, 'orca'), x1Id, 'bambu')?.id, x1Id)
assert.equal(printerForSlicer(findPrinter(u1Id, 'orca'), undefined, 'bambu'), null)
assert.equal(printerForSlicer(null, undefined, 'orca'), null)

console.log('printerProfiles: ok')
