import assert from 'node:assert/strict'
import { colorHeightFraction, colorMatchMm, colorSkipped, stickerHasColorHeights, withColorHeight } from './colorHeights'

const s = { mode: 'raise' as const, raiseMm: 1, relief: undefined, colorHeights: { matchMm: 1, byColor: { a: 0.6, b: 0 } } }
assert.ok(stickerHasColorHeights(s))
assert.ok(colorSkipped(s, 'b') && !colorSkipped(s, 'a') && !colorSkipped(s, null))
assert.equal(colorHeightFraction(s, 'c'), 1)
assert.ok(Math.abs(colorHeightFraction(s, 'a') - 0.5) < 1e-9)
// Skipping alone shapes nothing, and neither does a Flush sticker or Relief.
assert.ok(!stickerHasColorHeights({ ...s, colorHeights: { matchMm: 1, byColor: { b: 0 } } }))
assert.ok(!stickerHasColorHeights({ ...s, mode: 'inset' }))
assert.ok(!stickerHasColorHeights({ ...s, relief: { source: 'luminance' } }))

// Lower, skip and reset one color.
assert.deepEqual(withColorHeight(s, 'c', 0.4, ['a', 'b', 'c']), { colorHeights: { matchMm: 1, byColor: { a: 0.6, b: 0, c: 0.4 } } })
assert.deepEqual(withColorHeight(s, 'a', null, []), { colorHeights: { matchMm: 1, byColor: { b: 0 } } })
assert.deepEqual(withColorHeight({ raiseMm: 1, colorHeights: { matchMm: 1, byColor: { a: 0.5 } } }, 'a', 1, []), { colorHeights: undefined })
// Raising one above the Thickness leaves the others at the old height.
assert.deepEqual(withColorHeight(s, 'c', 1.6, ['a', 'b', 'c', 'd']), {
  raiseMm: 1.6,
  colorHeights: { matchMm: 1, byColor: { a: 0.6, b: 0, d: 1 } },
})
// The match stays at the thickness it had, unless the sticker gets thinner.
assert.equal(colorMatchMm(s, 2), 1)
assert.equal(colorMatchMm(s, 0.4), 0.4)
assert.equal(colorMatchMm({ mode: 'raise' }, 2), 2)

console.log('colorHeights: ok')
