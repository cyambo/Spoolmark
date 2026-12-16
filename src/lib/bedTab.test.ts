import assert from 'node:assert/strict'
import { bedTabLabel, modelWithoutBrand, plateTabOffset, plateTabSize } from './bedTab'
import { printersFor } from './printerProfiles'
import { customPrinterProfile } from './customPrinters'

// The brand comes off the front, in full or in part, case ignored.
assert.equal(modelWithoutBrand('Bambu Lab X1 Carbon', 'Bambu Lab'), 'X1 Carbon')
assert.equal(modelWithoutBrand('Bambu A1 mini', 'Bambu Lab'), 'A1 mini')
assert.equal(modelWithoutBrand('BLOCKS RF50', 'Blocks'), 'RF50')
// Only whole words: "Prusament" isn't "Prusa" plus "ment".
assert.equal(modelWithoutBrand('Prusament Box', 'Prusa'), 'Prusament Box')
// A label that is only the brand stays whole, and others are left alone.
assert.equal(modelWithoutBrand('Voron', 'Voron'), 'Voron')
assert.equal(modelWithoutBrand('Construct 1', 'CONSTRUCT3D'), 'Construct 1')

const x1 = { id: 'x', brand: 'Bambu Lab', label: 'Bambu X1 Carbon', model: 'Bambu Lab X1 Carbon', bed: [256, 256] as [number, number], origin: [0, 0] as [number, number], height: 250, nozzles: [0.4], presets: null }
assert.deepEqual(bedTabLabel(x1, 0.4), { name: 'Bambu Lab', model: 'X1 Carbon', nozzle: '0.4 mm nozzle' })
assert.equal(bedTabLabel(x1, 0.25).nozzle, '0.25 mm nozzle')
assert.equal(bedTabLabel(x1, 0.6000000001).nozzle, '0.6 mm nozzle')

// A custom printer is named by its own name, not "Custom".
const custom = customPrinterProfile({ id: 'custom-1', name: 'My Voron', bed: [300, 300], height: 280, filaments: 1 })
assert.deepEqual(bedTabLabel(custom, 0.4), { name: 'My Voron', model: '', nozzle: '0.4 mm nozzle' })

// Every catalog printer gets a non-empty model line.
for (const slicer of ['orca', 'bambu', 'prusa'] as const) {
  for (const p of printersFor(slicer)) assert.ok(bedTabLabel(p, 0.4).model, p.label)
}

// The tab stays inside its edge and doesn't swamp a small bed, and its outer
// side (narrowed by half its depth at each end) is still there.
for (const [len, across] of [[180, 180], [256, 256], [350, 350], [40, 40], [1000, 1000], [200, 350], [350, 120]]) {
  const t = plateTabSize(len, across)
  assert.ok(t.width <= len && t.width <= 150, `width ${len}`)
  assert.ok(t.depth > 0 && t.depth <= across * 0.2, `depth ${across}`)
  assert.ok(t.width - t.depth > t.width * 0.5, `outer ${len}×${across}`)
}

// Towards the right corner, never past it; a tab as wide as the plate stays centred.
for (const w of [40, 180, 256, 350, 1000]) {
  const t = plateTabSize(w, w)
  const x = plateTabOffset(w, t.width)
  assert.ok(x >= 0 && x + t.width / 2 <= w / 2, `offset ${w}`)
}
assert.equal(plateTabOffset(256, plateTabSize(256, 256).width), 256 / 2 - 7.68 - plateTabSize(256, 256).width / 2)
assert.equal(plateTabOffset(40, 40), 0)

console.log('bedTab tests passed')
