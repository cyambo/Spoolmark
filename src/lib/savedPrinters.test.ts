import assert from 'node:assert/strict'
import { isCurrentSavedPrinter, sanitizeSavedPrinters, upsertSavedPrinter, type SavedPrinter } from './savedPrinters'

const fil = [
  { id: 'a', name: 'White', color: '#ffffff', source: 'manual' },
  { id: 'b', name: 'Black', color: '#000000', source: 'manual', td: 0.5 },
]

// A good entry survives; junk fields are fixed up.
{
  const [p, ...rest] = sanitizeSavedPrinters([
    { id: 'x', name: ' X1C ', slicerTarget: 'bambu', printerId: 'bambu-lab-x1-carbon', nozzleMm: 0.4, filaments: fil, baseFilamentIndex: 1 },
    { id: 'y', name: 'Bad', slicerTarget: 'cura', nozzleMm: 7, filaments: fil, baseFilamentIndex: 9 },
    { id: 'z', name: 'U1', slicerTarget: 'snapmaker', printerId: 'snapmaker-u1', nozzleMm: 0.4, filaments: fil, baseFilamentIndex: 0 },
  ])
  assert.equal(rest[1]!.slicerTarget, 'snapmaker')
  assert.equal(p!.name, 'X1C')
  assert.equal(p!.slicerTarget, 'bambu')
  // Filaments saved by older versions are not kept with the printer.
  assert.ok(!('filaments' in p!))
  assert.ok(!('baseFilamentIndex' in p!))
  const bad = rest[0]!
  assert.equal(bad.slicerTarget, 'orca')
  assert.equal(bad.printerId, 'none')
  assert.ok([0.2, 0.4, 0.6, 0.8].includes(bad.nozzleMm))
}

// Entries without a name are dropped, with or without filaments; not an array → empty.
{
  assert.equal(sanitizeSavedPrinters([{ name: '', filaments: fil }, { name: ' ' }]).length, 0)
  assert.equal(sanitizeSavedPrinters([{ name: 'One' }]).length, 1)
  assert.deepEqual(sanitizeSavedPrinters({}), [])
}

// Duplicate ids are made unique.
{
  const list = sanitizeSavedPrinters([
    { id: 'same', name: 'A', filaments: fil },
    { id: 'same', name: 'B', filaments: fil },
  ])
  assert.notEqual(list[0]!.id, list[1]!.id)
}

// Saving under an existing name (any case) replaces it and keeps its id.
{
  const base: SavedPrinter = {
    id: '1', name: 'Prusa', slicerTarget: 'prusa', printerId: 'prusa-xl', nozzleMm: 0.4,
  }
  let list = upsertSavedPrinter([], base)
  list = upsertSavedPrinter(list, { ...base, id: '2', name: 'prusa', nozzleMm: 0.6 })
  assert.equal(list.length, 1)
  assert.equal(list[0]!.id, '1')
  assert.equal(list[0]!.nozzleMm, 0.6)
  list = upsertSavedPrinter(list, { ...base, id: '3', name: 'Other' })
  assert.equal(list.length, 2)
}

// Layer height and Sub-layers are kept; an entry saved without them matches any.
{
  const [kept, old] = sanitizeSavedPrinters([
    { name: 'Fine', nozzleMm: 0.4, layerHeightMm: 0.12, mixSublayers: true },
    { name: 'Old', nozzleMm: 0.4 },
  ])
  assert.equal(kept!.layerHeightMm, 0.12)
  assert.equal(kept!.mixSublayers, true)
  assert.ok(!('layerHeightMm' in old!))
  const now = { slicerTarget: 'orca' as const, printerId: 'none', nozzleMm: 0.4, layerHeightMm: 0.2, mixSublayers: true }
  assert.ok(!isCurrentSavedPrinter(kept!, now))
  assert.ok(isCurrentSavedPrinter(kept!, { ...now, layerHeightMm: 0.12 }))
  assert.ok(isCurrentSavedPrinter(old!, now))
}

console.log('savedPrinters tests passed')
