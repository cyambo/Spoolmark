import assert from 'node:assert/strict'
import { suggestedPreset, type PresetCard } from './suggestedPreset'

const card = (maxColors: number, colours: number, extra: Partial<PresetCard> = {}): PresetCard => ({
  maxColors,
  colours,
  clean: true,
  shapesLost: false,
  ...extra,
})

// Fewer colors aren't worth a plainer picture; more mixes aren't worth one more shade.
assert.equal(suggestedPreset([card(4, 2), card(8, 7), card(16, 8)]), 8)
// A clean one wins over an equally rich one with problems.
assert.equal(suggestedPreset([card(8, 6, { clean: false }), card(16, 6)]), 16)
// Never one that loses the picture or prints nothing.
assert.equal(suggestedPreset([card(4, 5, { shapesLost: true }), card(8, 3)]), 8)
assert.equal(suggestedPreset([card(4, 0), card(8, 0)]), null)
assert.equal(suggestedPreset([]), null)

console.log('suggestedPreset: ok')
