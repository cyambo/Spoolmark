import assert from 'node:assert/strict'
import type { Filament } from '../types'
import {
  duplicateIds,
  editSpool,
  filterSpools,
  planProjectSync,
  setSpoolField,
  sortSpools,
  spoolValues,
} from './spoolLibrary'

const spool = (id: string, name: string, color: string, extra: Partial<Filament> = {}): Filament => ({
  id,
  name,
  color,
  source: 'manual',
  ...extra,
})

const list = [
  spool('a', 'PLA Red', '#CC0000', { brand: 'Jayo', material: 'PLA', td: 4 }),
  spool('b', 'PLA Red (2)', '#AA0000'),
  spool('c', 'Ivory', '#EEEEDD', { brand: 'Sunlu', material: 'PETG' }),
  spool('d', 'Cream', '#EEEEDD', { brand: 'sunlu', material: 'petg', td: 2 }),
  spool('e', 'Black', '#000000'),
]
const loaded = [spool('p1', 'PLA Red', '#CC0000', { brand: 'Jayo', material: 'PLA', td: 4 })]
const all = { query: '', brand: '', material: '', show: 'all' as const }
const ids = (l: Filament[]) => l.map((f) => f.id).join('')

assert.equal(ids(filterSpools(list, loaded, { ...all, query: 'red' })), 'ab')
assert.equal(ids(filterSpools(list, loaded, { ...all, brand: 'Sunlu' })), 'cd')
assert.equal(ids(filterSpools(list, loaded, { ...all, show: 'no-td' })), 'bce')
assert.equal(ids(filterSpools(list, loaded, { ...all, show: 'loaded' })), 'a')
assert.equal([...duplicateIds(list)].sort().join(''), 'abcd')
assert.deepEqual(spoolValues(list, 'material'), ['PETG', 'PLA'])

assert.equal(ids(sortSpools(list, 'td')), 'dabce')
assert.equal(ids(sortSpools(list, 'td', true)), 'adbce', 'spools with no TD stay last')
assert.equal(ids(sortSpools(list, 'name')), 'edcab')
assert.equal(ids(sortSpools(list, 'color')).slice(0, 1), 'e')
assert.equal(ids(sortSpools(list, 'added', true)), 'edcba')

assert.ok('error' in editSpool(list, 'a', { name: ' ' }))
assert.ok('error' in editSpool(list, 'a', { name: 'ivory' }))
const approx = [spool('z', 'Z', '#000000', { td: 3, tdApprox: true, brand: 'X' })]
const edited = editSpool(approx, 'z', { td: 5, brand: '' })
assert.ok('list' in edited)
assert.deepEqual(edited.list[0], spool('z', 'Z', '#000000', { td: 5 }))

assert.equal(setSpoolField(list, new Set(['b', 'e']), 'brand', ' Jayo ')[4]!.brand, 'Jayo')
assert.equal(setSpoolField(list, new Set(['a']), 'brand', '')[0]!.brand, undefined)

// A change reaches the project filament saved as that spool, changed fields only.
const tdEdit = editSpool(list, 'a', { td: 6 })
assert.ok('list' in tdEdit)
assert.deepEqual(planProjectSync(list, tdEdit.list, loaded), [
  { filamentId: 'p1', name: 'PLA Red', patch: { td: 6 } },
])
const renamed = editSpool(list, 'a', { name: 'Crimson' })
assert.ok('list' in renamed)
assert.deepEqual(planProjectSync(list, renamed.list, loaded)[0]!.patch, { name: 'Crimson' })
// Another spool, a removal, or a project already matching: nothing to ask.
const other = editSpool(list, 'e', { td: 1 })
assert.ok('list' in other)
assert.deepEqual(planProjectSync(list, other.list, loaded), [])
assert.deepEqual(planProjectSync(list, list.slice(1), loaded), [])
assert.deepEqual(planProjectSync(list, tdEdit.list, [{ ...loaded[0]!, td: 6 }]), [])

console.log('spoolLibrary.test.ts: ok')
