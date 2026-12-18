/**
 * Which filaments the whole print uses: the object filament, plus every
 * filament in a mix that a printed sticker cell is assigned to. Cells below
 * the print alpha cutoff don't print, so their mixes don't count.
 */
import assert from 'node:assert/strict'
import type { FilamentMix } from '../types'
import type { StackLayerCell } from './stickerStack'
import { filamentsUsedByLayer, unusedFilamentIds } from './filamentUsage'
import { PRINT_ALPHA_MIN } from './limits'

function mix(id: string, components: [number, number][]): FilamentMix {
  return {
    id,
    color: '#000000',
    apparentColor: '#000000',
    components: components.map(([filamentIndex, ratio]) => ({ filamentIndex, ratio })),
    isPure: components.length === 1,
  }
}

function cell(mixIndex: number, alpha = 255): StackLayerCell {
  return { recipeHex: '#000000', compositedHex: '#000000', td: 1, thicknessMm: 0.6, alpha, mixIndex }
}

function layer(mixes: FilamentMix[], cells: (StackLayerCell | null)[]) {
  return { mixes, cells, lifts: new Float32Array(cells.length) }
}

const filaments = [{ id: 'white' }, { id: 'red' }, { id: 'blue' }, { id: 'black' }]

// A pure red cell and a red/blue mix: red and blue are used, the mix chosen
// for no cell (black) isn't, and a transparent cell's mix doesn't count.
const a = layer(
  [mix('red', [[1, 1]]), mix('rb', [[1, 0.5], [2, 0.5]]), mix('black', [[3, 1]])],
  [cell(0), cell(1), null],
)
assert.deepEqual([...filamentsUsedByLayer(a)].sort(), [1, 2])

const faint = layer([mix('black', [[3, 1]])], [cell(0, PRINT_ALPHA_MIN - 1)])
assert.deepEqual([...filamentsUsedByLayer(faint)], [], 'cells below the alpha cutoff do not print')

// A zero share in a mix doesn't use that filament.
const zero = layer([mix('z', [[2, 1], [3, 0]])], [cell(0)])
assert.deepEqual([...filamentsUsedByLayer(zero)], [2])

// The object filament (white) is always used; black is in no printed cell.
assert.deepEqual(unusedFilamentIds(filaments, 'white', [a, faint]), ['black'])
// Usage is pooled across stickers.
assert.deepEqual(unusedFilamentIds(filaments, 'white', [a, layer([mix('k', [[3, 1]])], [cell(0)])]), [])
// The object filament counts even when no sticker prints in it.
assert.deepEqual(unusedFilamentIds(filaments, 'black', [a]), ['white'])
// No stickers: nothing is reported.
assert.deepEqual(unusedFilamentIds(filaments, 'white', []), [])

console.log('filamentUsage tests passed')
