import assert from 'node:assert/strict'
import type { Filament } from '../types'
import {
  findLoadedFilament,
  myFilamentState,
  myFilamentsFile,
  sanitizeMyFilaments,
  upsertMyFilaments,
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
    { name: 'No colour' },
    { ...black, name: 'BLACK ' },
    { ...black, id: 'c' },
    { name: '', color: '#123456' },
  ])
  assert.deepEqual(
    list.map((f) => f.name),
    ['Bambu White', 'BLACK'],
  )
  const file = JSON.parse(JSON.stringify(myFilamentsFile(list)))
  assert.equal(file.kind, 'my-filaments')
  assert.equal(sanitizeMyFilaments(file).length, 2)
  assert.deepEqual(sanitizeMyFilaments('nope'), [])
}

// A library entry is found in the project by name and colour.
{
  const [entry] = upsertMyFilaments([], [white])
  assert.equal(findLoadedFilament([black, white], entry!)?.id, 'a')
  assert.equal(findLoadedFilament([{ ...white, color: '#EEEEEE' }], entry!), undefined)
}

console.log('myFilaments tests passed')
