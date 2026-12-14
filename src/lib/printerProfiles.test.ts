import assert from 'node:assert/strict'
import {
  CUSTOM_SETUP,
  defaultSetup,
  findPrinter,
  findSetup,
  MAX_FILAMENTS,
  MIN_FILAMENTS,
  PRINTER_PROFILES,
  setupCapacity,
} from './printerProfiles'

// Every printer can be chosen on its own, setups are unique and within range.
for (const p of PRINTER_PROFILES) {
  assert.ok(p.setups.length >= 1, `${p.label} has setups`)
  const ids = p.setups.map((s) => s.id)
  assert.equal(new Set(ids).size, ids.length, `${p.label} setup ids are unique`)
  assert.ok(!ids.includes(CUSTOM_SETUP), `${p.label} doesn't reuse the custom id`)
  for (const s of p.setups) {
    assert.ok(s.slots >= 1 && s.slots <= MAX_FILAMENTS, `${p.label} ${s.label} slots`)
  }
}

const p1s = findPrinter('bambu-lab-p1s', 'bambu')!
assert.deepEqual(
  p1s.setups.map((s) => s.slots),
  [1, 4, 8, 12, 16],
)
assert.equal(p1s.setups[2]!.label, '2 × AMS (8 filaments)')

// Smallest setup that holds what's loaded, else the biggest.
assert.equal(defaultSetup(p1s, 3).id, 'ams')
assert.equal(defaultSetup(p1s, 5).id, 'ams-2')
assert.equal(defaultSetup(p1s, 1).id, 'none')
const mini = findPrinter('bambu-lab-a1-mini', 'bambu')!
assert.equal(defaultSetup(mini, 6).id, 'ams-lite')
const h2d = findPrinter('bambu-lab-h2d', 'orca')!
assert.equal(defaultSetup(h2d, 2).id, 'none', 'H2D holds two filaments without an AMS')

// Capacity: never below two (object + one sticker colour); Custom is the max.
assert.equal(setupCapacity(findSetup(p1s, 'none')), MIN_FILAMENTS)
assert.equal(setupCapacity(findSetup(p1s, 'ams-3')), 12)
assert.equal(findSetup(p1s, CUSTOM_SETUP), null)
assert.equal(setupCapacity(null), MAX_FILAMENTS)
assert.equal(findSetup(p1s, 'nope'), null)

const xl = findPrinter('prusa-xl', 'prusa')!
assert.equal(setupCapacity(findSetup(xl, 'xl-5')), 5)
const mk4s = findPrinter('prusa-mk4s', 'orca')!
assert.equal(setupCapacity(findSetup(mk4s, 'mmu3')), 5)

console.log('printerProfiles tests passed')
