import assert from 'node:assert/strict'
import { layeredMixHex, mixLayerFilaments } from './mixCadence'
import type { Filament } from '../types'

const mix = (...ratios: number[]) => ratios.map((ratio, filamentIndex) => ({ filamentIndex, ratio }))
const top = (ratios: number[], layer: number) => mixLayerFilaments(mix(...ratios), 'bed', layer, 1)[0]

// Read off a thickness ladder printed with Snapmaker Orca: 2 mm plate, 0.2 mm
// layers, so a sticker's layers start at number 10.
assert.equal(top([0.5, 0.5], 11), 1, '50/50, 0.4 mm band: second filament on top')
assert.equal(top([0.5, 0.5], 15), 1, '50/50, 1.2 mm band')
assert.equal(top([0.375, 0.625], 12), 0, '38/62, 0.6 mm band: first on top')
assert.equal(top([0.375, 0.625], 15), 0, '38/62, 1.2 mm band')
assert.equal(top([0.75, 0.25], 12), 0, '75/25, 0.6 mm band')
assert.equal(top([0.75, 0.25], 13), 0, '75/25, 0.8 mm band')
assert.equal(top([0.75, 0.25], 15), 1, '75/25, 1.2 mm band: second on top')

assert.deepEqual(mixLayerFilaments(mix(0.625, 0.375), 'bed', 0, 4), [0, 0, 1, 0], 'prints as 2:1')
assert.deepEqual(mixLayerFilaments(mix(0.5, 0.5), 'turns', 7, 4), [0, 1, 0, 1], 'turns ignore the bed')
assert.deepEqual(mixLayerFilaments(mix(0.75, 0.25), 'turns', 0, 4), [0, 0, 1, 0])
assert.equal(new Set(mixLayerFilaments(mix(1 / 3, 1 / 3, 1 / 3), 'bed', 0, 3)).size, 3)

// An opaque top layer hides the other filament.
const filaments: Filament[] = [
  { id: 'm', name: 'M', color: '#D6007E', td: 0.5, source: 'manual' },
  { id: 'c', name: 'C', color: '#00A3E0', td: 0.5, source: 'manual' },
]
const look = (thicknessMm: number) =>
  layeredMixHex({
    components: mix(0.5, 0.5),
    filaments,
    underHex: '#FFFFFF',
    thicknessMm,
    layerHeightMm: 0.2,
    cadence: 'bed',
    firstLayer: 0,
    sublayers: false,
  })
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
assert.ok(channels(look(0.4))[2]! > channels(look(0.4))[0]!, 'two layers: cyan on top')
assert.ok(channels(look(0.6))[0]! > channels(look(0.6))[2]!, 'three layers: magenta on top')

console.log('mixCadence: ok')
