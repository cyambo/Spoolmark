import assert from 'node:assert/strict'
import type { Filament } from '../types'
import { buildFilamentMixPalette } from './color.js'
import { applyColorPins, mixKey, solidFilamentMix, withColorPin } from './colorPins.js'

const filaments: Filament[] = [
  { id: 'w', name: 'White', color: '#FFFFFF', source: 'manual' },
  { id: 'k', name: 'Black', color: '#000000', source: 'manual' },
  { id: 'r', name: 'Red', color: '#FF0000', source: 'manual' },
]
const palette = buildFilamentMixPalette(filaments, 64)
const pure = (id: string) => palette.find((m) => m.isPure && filaments[m.components[0]!.filamentIndex]!.id === id)!
const grey = palette.find(
  (m) => m.components.length === 2 && m.components.every((c) => c.ratio === 0.5) &&
    m.components.some((c) => filaments[c.filamentIndex]!.id === 'w') &&
    m.components.some((c) => filaments[c.filamentIndex]!.id === 'k'),
)!

// Keys use filament ids, so they survive a reorder.
{
  const key = mixKey(grey, filaments)!
  assert.equal(key, 'k:0.5000|w:0.5000')
  const reordered = [filaments[2]!, filaments[1]!, filaments[0]!]
  const greyReordered = buildFilamentMixPalette(reordered, 64).find(
    (m) => m.components.length === 2 && m.components.every((c) => c.ratio === 0.5) &&
      m.components.every((c) => reordered[c.filamentIndex]!.id !== 'r'),
  )!
  assert.equal(mixKey(greyReordered, reordered), key)
  // A component whose filament is gone has no key.
  assert.equal(mixKey(grey, filaments.slice(0, 1)), null)
}

// No pins: identity.
{
  const chosen = [pure('w'), pure('k'), grey]
  const { mixes, target } = applyColorPins(chosen, palette, undefined, filaments)
  assert.equal(mixes, chosen)
  assert.deepEqual([...target], [0, 1, 2])
}

// Pin grey → black (merge into a chosen colour) and white → red (a colour the
// match didn't choose: appended). Pins are one step: black's cells stay black.
{
  const chosen = [pure('w'), pure('k'), grey]
  let pins = withColorPin(undefined, mixKey(grey, filaments)!, mixKey(pure('k'), filaments)!)
  pins = withColorPin(pins, mixKey(pure('w'), filaments)!, mixKey(pure('r'), filaments)!)
  pins = withColorPin(pins, mixKey(pure('k'), filaments)!, 'no-such-mix')
  const { mixes, target } = applyColorPins(chosen, palette, pins, filaments)
  assert.equal(mixes.length, 4)
  assert.equal(mixes[3], pure('r'))
  assert.deepEqual([...target], [3, 1, 1], 'unknown pin target is ignored')
}

// withColorPin clears a pin set back to auto or to itself, and empties to undefined.
{
  const a = withColorPin(undefined, 'x', 'y')
  assert.deepEqual(a, { x: 'y' })
  assert.equal(withColorPin(a, 'x', null), undefined)
  assert.equal(withColorPin(a, 'x', 'x'), undefined)
}

// solidFilamentMix: the chosen filament's pure mix; null when unset or removed.
{
  assert.equal(solidFilamentMix({}, palette, filaments), null)
  assert.equal(solidFilamentMix({ solidFilamentId: 'r' }, palette, filaments), pure('r'))
  assert.equal(solidFilamentMix({ solidFilamentId: 'gone' }, palette, filaments), null)
  // Found by id, so a reorder still finds the same filament.
  const reordered = [filaments[2]!, filaments[0]!, filaments[1]!]
  const p2 = buildFilamentMixPalette(reordered, 64)
  const m = solidFilamentMix({ solidFilamentId: 'k' }, p2, reordered)!
  assert.equal(reordered[m.components[0]!.filamentIndex]!.id, 'k')
}

console.log('colorPins.test.ts: ok')
