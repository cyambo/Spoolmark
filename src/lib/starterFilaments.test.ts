import assert from 'node:assert/strict'
import { isStarterFilamentSet, starterColor, starterFilaments, starterName } from './starterFilaments'

// The first-run set is the starter set.
{
  const set = starterFilaments()
  assert.deepEqual(
    set.map((f) => [f.name, f.color]),
    [
      ['White', '#F2F2F0'],
      ['Black', '#1A1A1A'],
      ['Red', '#C0392B'],
    ],
  )
  assert.equal(isStarterFilamentSet(set), true)
  // Fewer or more slots Spoolmark filled itself still count.
  assert.equal(isStarterFilamentSet(set.slice(0, 2)), true)
  const more = [...set, { id: 'x', name: starterName(3), color: starterColor(3), source: 'manual' as const }]
  assert.equal(more[3]!.name, 'Filament 4')
  assert.equal(isStarterFilamentSet(more), true)
  // Colour case from the picker doesn't matter.
  assert.equal(isStarterFilamentSet(set.map((f) => ({ ...f, color: f.color.toLowerCase() }))), true)
}

// Any change by the user makes them the user's filaments.
{
  const set = starterFilaments()
  const edit = (i: number, patch: object) => set.map((f, j) => (j === i ? { ...f, ...patch } : f))
  assert.equal(isStarterFilamentSet(edit(0, { name: 'Bambu White' })), false)
  assert.equal(isStarterFilamentSet(edit(1, { color: '#000000' })), false)
  assert.equal(isStarterFilamentSet(edit(2, { td: 3.2 })), false)
  assert.equal(isStarterFilamentSet(edit(2, { source: 'td1s' })), false)
  assert.equal(isStarterFilamentSet(edit(2, { libraryId: 12 })), false)
  assert.equal(isStarterFilamentSet(edit(0, { material: 'PETG' })), false)
  assert.equal(isStarterFilamentSet(edit(1, { brand: 'Bambu Lab' })), false)
  // Reordered: Black first isn't the starter set.
  assert.equal(isStarterFilamentSet([set[1]!, set[0]!, set[2]!]), false)
  assert.equal(isStarterFilamentSet([]), false)
}

console.log('starterFilaments tests passed')
