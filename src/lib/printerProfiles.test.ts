import assert from 'node:assert/strict'
import { filterPrinterGroups, printerMatches, printersByBrand } from './printerProfiles'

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
const all = printersByBrand('orca')
assert.equal(filterPrinterGroups(all, ''), all)
const anycubic = filterPrinterGroups(all, 'kobra')
assert.ok(anycubic.length > 0)
assert.ok(anycubic.every((g) => g.printers.length > 0))
assert.ok(anycubic.every((g) => g.printers.every((p) => printerMatches(p, 'kobra'))))
assert.ok(anycubic.some((g) => g.brand === 'Anycubic'))
assert.deepEqual(filterPrinterGroups(all, 'no such printer zzz'), [])

console.log('printerProfiles: ok')
