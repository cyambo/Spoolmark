import assert from 'node:assert/strict'
import { serializeHueForge } from './filamentInterchange'
import { readFilamentFile } from './filamentLibrary'
import { sameFilament } from './myFilaments'
import type { Filament } from '../types'

const read = (s: string) => {
  const r = readFilamentFile(new TextEncoder().encode(s))
  assert.ok('left' in r)
  return r
}
const brief = (s: string) =>
  read(s).filaments.map((f) => [f.name, f.color, f.td, f.material, f.brand])

// HueForge: only owned entries; two brands' "Black" are told apart.
const hf = JSON.stringify({
  Filaments: [
    { Brand: 'A', Color: '#000000', Name: 'Black', Owned: true, Transmissivity: 0.4, Type: 'PLA' },
    { Brand: 'B', Color: '#111111', Name: 'Black', Owned: true, Transmissivity: 0.6, Type: 'PETG' },
    { Brand: 'C', Color: '#ff0000', Name: 'Red', Owned: false, Transmissivity: 2, Type: 'PLA' },
  ],
})
assert.deepEqual(brief(hf), [
  ['A Black', '#000000', 0.4, 'PLA', 'A'],
  ['B Black', '#111111', 0.6, 'PETG', 'B'],
])
assert.equal(read(hf).left, 1)

// HueForge CSV, with a quoted comma and nothing marked owned.
assert.deepEqual(brief('Brand,Type,Color,Name,TD,Owned,Uuid\r\nA,PLA,#abcdef,"Sky, pale",3.5,false,x\r\n'), [
  ['Sky, pale', '#ABCDEF', 3.5, 'PLA', 'A'],
])

// Spoolman spools: flattened keys, archived left out, one filament on two spools once.
const spool = {
  id: 1,
  archived: false,
  'filament.id': 2,
  'filament.name': 'Galaxy',
  'filament.color_hex': '3d3e3dff',
  'filament.material': 'PLA',
  'filament.vendor.name': 'Prusament',
  'filament.extra.td': '"0.3"',
}
const spools = JSON.stringify([spool, { ...spool, id: 3 }, { ...spool, id: 4, archived: true }])
assert.equal(read(spools).kind, 'spoolman')
assert.deepEqual(brief(spools), [['Galaxy', '#3D3E3D', 0.3, 'PLA', 'Prusament']])

// Spoolman filament CSV.
assert.deepEqual(brief('color_hex,density,diameter,id,material,name,vendor.name\nFFFFFF,1.24,1.75,1,PLA,Snow,V\n'), [
  ['Snow', '#FFFFFF', undefined, 'PLA', 'V'],
])

// A HueForge export reads back as the same spools, TD flags included.
const mine: Filament[] = [
  { id: crypto.randomUUID(), name: 'No TD', color: '#112233', source: 'manual' },
  { id: 'x', name: 'Rough', color: '#445566', source: 'manual', td: 2, tdApprox: true, material: 'PETG', brand: 'B', libraryId: 42 },
]
const back = read(serializeHueForge(mine)).filaments
assert.equal(back.length, 2)
mine.forEach((f, i) => assert.ok(sameFilament(f, back[i]!), f.name))

// A library longer than My filaments holds says it was cut.
const long = Array.from({ length: 301 }, (_, i) => ({ Name: `S${i}`, Color: '#000000', Owned: true }))
const cut = readFilamentFile(new TextEncoder().encode(JSON.stringify({ Filaments: long })))
assert.ok('cut' in cut && cut.cut && cut.filaments.length === 300)
assert.equal((read(hf) as { cut?: boolean }).cut, false)

assert.throws(() => readFilamentFile(new TextEncoder().encode('a,color\n1,2\n')), /HueForge or Spoolman/)

console.log('filamentInterchange tests passed')
