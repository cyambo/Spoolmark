import assert from 'node:assert/strict'
import type { Filament } from '../types'
import {
  filamentsToSave,
  findLoadedFilament,
  myFilamentState,
  sanitizeMyFilaments,
  upsertMyFilaments,
  importClashes,
  mergeImport,
  saveLoadedFilaments,
  savedEntry,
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

// Sanitize: reads a plain list or an exported file, drops junk and repeats of one spool.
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
  const none = mergeImport(full, [{ ...white, name: 'Brand new', td: 1 }])
  assert.deepEqual([none.imported, none.dropped], [0, 1])
  const one = mergeImport(full, [{ ...white, name: ' spool 3 ' }, { ...white, name: 'Brand new', td: 1 }])
  assert.deepEqual([one.imported, one.dropped], [1, 1])
}

// Regression: one name with another color or TD is a second spool, not lost.
{
  const red: Filament = { id: 'r', name: 'PLA Red', color: '#FF0000', td: 2, source: 'manual' }
  const dark: Filament = { ...red, id: 'd', name: 'pla red ', color: '#AA0000', td: 5 }
  const read = sanitizeMyFilaments([red, dark, { ...red, id: 'again' }])
  assert.deepEqual(
    read.map((f) => [f.name, f.color]),
    [
      ['PLA Red', '#FF0000'],
      ['pla red (2)', '#AA0000'],
    ],
  )
  // Reading the result again changes nothing.
  assert.deepEqual(sanitizeMyFilaments(read), read)
  // Two identical spools the user numbered stay two.
  assert.equal(sanitizeMyFilaments([red, { ...red, id: 'twin', name: 'PLA Red (2)' }]).length, 2)

  const mine = upsertMyFilaments([], [{ ...red, color: '#CC1111', td: 3 }])
  assert.deepEqual(
    importClashes(mine, read).map((c) => [c.key, c.saved.color, c.incoming.color]),
    [['pla red', '#CC1111', '#FF0000']],
  )
  const names = (r: ReturnType<typeof mergeImport>) => r.list.map((f) => `${f.name} ${f.color}`)

  const kept = mergeImport(mine, read)
  assert.deepEqual(names(kept), ['PLA Red #CC1111', 'pla red (2) #AA0000', 'PLA Red (3) #FF0000'])
  // The same file again asks nothing and adds nothing.
  assert.deepEqual(importClashes(kept.list, read), [])
  assert.deepEqual(names(mergeImport(kept.list, read)), names(kept))

  const replaced = mergeImport(mine, read, { 'pla red': 'replace' })
  assert.deepEqual(names(replaced), ['PLA Red #FF0000', 'pla red (2) #AA0000'])
  assert.equal(replaced.list[0]!.id, mine[0]!.id)

  const skipped = mergeImport(mine, read, { 'pla red': 'skip' })
  assert.deepEqual(names(skipped), ['PLA Red #CC1111', 'pla red (2) #AA0000'])
  assert.deepEqual([skipped.imported, skipped.skipped], [1, 1])
}

console.log('myFilaments import tests passed')

// Regression: an edit updates the saved spool; two loaded under one name are two.
{
  const red: Filament = { id: 'r', name: 'PLA Red', color: '#FF0000', td: 2, source: 'manual' }
  const dark: Filament = { ...red, id: 'd', color: '#AA0000', td: 5 }
  const show = (l: Filament[]) => l.map((f) => `${f.name} ${f.td}`)

  // Edit one and save it, by ☆ or Save all: changed, not copied.
  const one = saveLoadedFilaments([], [red])
  const edited = saveLoadedFilaments(one, [{ ...red, td: 3 }])
  assert.deepEqual(show(edited), ['PLA Red 3'])
  assert.equal(edited[0]!.id, one[0]!.id)

  const two = saveLoadedFilaments([], [red, dark])
  assert.deepEqual(show(two), ['PLA Red 2', 'PLA Red (2) 5'])
  assert.equal(myFilamentState(two, dark), 'saved')
  assert.deepEqual(filamentsToSave(two, [red, dark]), [])
  assert.equal(savedEntry(two, dark)?.name, 'PLA Red (2)')
  assert.equal(findLoadedFilament([red, dark], two[1]!)?.id, 'd')
  // Editing either of the two updates its own entry.
  const darker = { ...dark, td: 6 }
  assert.deepEqual(show(saveLoadedFilaments(two, [red, darker])), ['PLA Red 2', 'PLA Red (2) 6'])
  assert.deepEqual(show(saveLoadedFilaments(two, [red, darker], [darker])), ['PLA Red 2', 'PLA Red (2) 6'])
  const redder = { ...red, td: 1 }
  assert.deepEqual(show(saveLoadedFilaments(two, [redder, dark], [redder])), ['PLA Red 1', 'PLA Red (2) 5'])
  // Saving only the second of two doesn't take over the first's entry.
  assert.deepEqual(show(saveLoadedFilaments(one, [red, dark], [dark])), ['PLA Red 2', 'PLA Red (2) 5'])
  assert.deepEqual(show(saveLoadedFilaments([], [red, dark], [dark])), ['PLA Red 5'])
}

console.log('myFilaments save tests passed')
