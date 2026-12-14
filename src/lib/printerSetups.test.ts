import assert from 'node:assert/strict'
import { PRINTER_CATALOG } from './printerCatalog.generated'
import {
  CUSTOM_SETUP,
  defaultSetup,
  findSetup,
  MAX_FILAMENTS,
  MIN_FILAMENTS,
  setupCapacity,
  setupsFor,
  setupShortName,
} from './printerSetups'

const ids = new Set(PRINTER_CATALOG.map((p) => p.id))

// Every catalog printer has setups: unique ids, within range, none named custom.
for (const p of PRINTER_CATALOG) {
  const setups = setupsFor(p.id)
  assert.ok(setups.length >= 1, `${p.label} has setups`)
  const sids = setups.map((s) => s.id)
  assert.equal(new Set(sids).size, sids.length, `${p.label} setup ids are unique`)
  assert.ok(!sids.includes(CUSTOM_SETUP), `${p.label} doesn't reuse the custom id`)
  for (const s of setups) assert.ok(s.slots >= 1 && s.slots <= MAX_FILAMENTS, `${p.label} ${s.label}`)
}

// The hand-kept table names printers the catalog has.
for (const id of [
  'bambu-lab-p1s', 'bambu-lab-a1-mini', 'bambu-lab-h2d', 'prusa-mk4s-mmu3',
  'prusa-xl-5t', 'prusa-core-one-indx-8t', 'creality-k1c-cfs-c', 'creality-k2-plus', 'snapmaker-u1',
]) {
  assert.ok(ids.has(id), `${id} is in the catalog`)
}

assert.deepEqual(setupsFor('bambu-lab-p1s').map((s) => s.slots), [1, 4, 8, 12, 16])
assert.equal(setupsFor('bambu-lab-p1s')[2]!.label, '2 × AMS (8 filaments)')
assert.equal(setupShortName(setupsFor('bambu-lab-p1s')[0]!), 'no multi-material unit')

// Smallest setup that holds what's loaded, else the biggest.
assert.equal(defaultSetup('bambu-lab-p1s', 3).id, 'ams')
assert.equal(defaultSetup('bambu-lab-p1s', 5).id, 'ams-2')
assert.equal(defaultSetup('bambu-lab-p1s', 1).id, 'none')
assert.equal(defaultSetup('bambu-lab-a1-mini', 6).id, 'ams-lite')
assert.equal(defaultSetup('bambu-lab-h2d', 2).id, 'none', 'H2D holds two without an AMS')
assert.equal(defaultSetup('prusa-mk4s-mmu3', 3).id, 'mmu3')
assert.equal(defaultSetup('anycubic-kobra', 3).id, 'none', 'unlisted printers: one filament')

// Capacity: never below two (object + one sticker colour); Custom is the max.
assert.equal(setupCapacity(findSetup('bambu-lab-p1s', 'none')), MIN_FILAMENTS)
assert.equal(setupCapacity(findSetup('bambu-lab-p1s', 'ams-3')), 12)
assert.equal(findSetup('bambu-lab-p1s', CUSTOM_SETUP), null)
assert.equal(findSetup('bambu-lab-p1s', 'nope'), null)
assert.equal(setupCapacity(null), MAX_FILAMENTS)
assert.equal(setupCapacity(findSetup('prusa-xl-5t', 'tools-5')), 5)
assert.equal(setupCapacity(findSetup('prusa-core-one-indx-8t', 'tools-8')), 8)

console.log('printerSetups tests passed')
