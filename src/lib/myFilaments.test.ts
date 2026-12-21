import assert from 'node:assert/strict'
import type { Filament } from '../types'
import {
  filamentsToSave,
  findLoadedFilament,
  myFilamentState,
  sanitizeMyFilaments,
  upsertMyFilaments,
  countUpserted,
  MAX_MY_FILAMENTS,
} from './myFilaments'

const white: Filament = { id: 'a', name: 'Bambu White', color: '#FFFFFF', source: 'manual', td: 4.2 }
const black: Filament = { id: 'b', name: 'Black', color: '#000000', source: 'td1s', td: 0.5, brand: 'Elegoo' }

// Saving adds a new entry with its own id; saving under the same name replaces it in place.
{
  let list = upsertMyFilaments([], [white, black])
  assert.equal(list.length, 2)
  assert.notEqual(list[0]!.id, 'a')
  const firstId = list[0]!.id
  list = upsertMyFilaments(list, [{ ...white, id: 'z', name: ' bambu white ', td: 3.9 }])
  assert.equal(list.length, 2)
  assert.equal(list[0]!.id, firstId)
  assert.equal(list[0]!.td, 3.9)
  assert.equal(list[0]!.name, 'bambu white')
}

// Unnamed filaments aren't saved.
assert.equal(upsertMyFilaments([], [{ ...white, name: '  ' }]).length, 0)

// State: none, saved, or saved with other values.
{
  const list = upsertMyFilaments([], [white])
  assert.equal(myFilamentState(list, black), 'none')
  assert.equal(myFilamentState(list, { ...white, id: 'other' }), 'saved')
  assert.equal(myFilamentState(list, { ...white, td: 1 }), 'changed')
  assert.equal(myFilamentState(list, { ...white, material: 'PETG' }), 'changed')
}

// Sanitize: reads a plain list or an exported file, drops junk and repeated names.
{
  const list = sanitizeMyFilaments([
    white,
    { name: 'No color' },
    { ...black, name: 'BLACK ' },
    { ...black, id: 'c' },
    { name: '', color: '#123456' },
  ])
  assert.deepEqual(
    list.map((f) => f.name),
    ['Bambu White', 'BLACK'],
  )
  assert.equal(sanitizeMyFilaments({ filaments: list }).length, 2)
  assert.deepEqual(sanitizeMyFilaments('nope'), [])
}

// A library entry is found in the project by name and color.
{
  const [entry] = upsertMyFilaments([], [white])
  assert.equal(findLoadedFilament([black, white], entry!)?.id, 'a')
  assert.equal(findLoadedFilament([{ ...white, color: '#EEEEEE' }], entry!), undefined)
}

// Filaments about to be dropped: only named ones not saved as they are, and
// never the untouched starter filaments.
{
  const saved = upsertMyFilaments([], [white])
  const starterRed: Filament = { id: 'r', name: 'Red', color: '#c0392b', source: 'manual' }
  const extra: Filament = { id: 'x', name: 'Filament 4', color: '#2471A3', source: 'manual' }
  const renamedStarter: Filament = { ...starterRed, id: 'r2', color: '#AA0000' }
  const unnamed: Filament = { id: 'u', name: ' ', color: '#123456', source: 'manual' }
  const changedWhite: Filament = { ...white, id: 'w2', td: 5 }
  assert.deepEqual(
    filamentsToSave(saved, [white, black, starterRed, extra, renamedStarter, unnamed, changedWhite]).map(
      (f) => f.id,
    ),
    ['b', 'r2', 'w2'],
  )
  assert.deepEqual(filamentsToSave(upsertMyFilaments(saved, [black]), [white, black]), [])
}

console.log('myFilaments tests passed')

// Regression: a full list drops new names, so an import counts only what was saved.
{
  const full = Array.from({ length: MAX_MY_FILAMENTS }, (_, i) => ({ ...white, id: `f${i}`, name: `Spool ${i}` }))
  assert.equal(countUpserted(full, [{ ...white, name: 'Brand new' }]), 0)
  assert.equal(countUpserted(full, [{ ...white, name: ' spool 3 ' }, { ...white, name: 'Brand new' }]), 1)
  assert.equal(countUpserted(full.slice(0, 2), [white, { ...white, name: '  ' }]), 1)
  console.log('countUpserted tests passed')
}
