import assert from 'node:assert/strict'
import { layoutText, redrawnHeightScale, spacedLine, TEXT_LONG_SIDE, type LineMetrics } from './textLayout'

const line = (m: Partial<LineMetrics>): LineMetrics => ({
  width: 80,
  actualBoundingBoxLeft: -4,
  actualBoundingBoxRight: 70,
  actualBoundingBoxAscent: -20,
  actualBoundingBoxDescent: 110,
  ...m,
})

/** Gaps left around the ink: left, right, top, bottom. */
function margins(lines: LineMetrics[], lineHeight = 150, padding = 24) {
  const { width, height, x, y } = layoutText(lines, lineHeight, padding)
  const inked = lines.map((m, i) => ({ m, i })).filter(({ m }) => m.actualBoundingBoxRight + m.actualBoundingBoxLeft > 0)
  return {
    width,
    height,
    left: x + Math.min(...inked.map(({ m }) => -m.actualBoundingBoxLeft)),
    right: width - x - Math.max(...inked.map(({ m }) => m.actualBoundingBoxRight)),
    top: y + Math.min(...inked.map(({ m, i }) => i * lineHeight - m.actualBoundingBoxAscent)),
    bottom: height - y - Math.max(...inked.map(({ m, i }) => i * lineHeight + m.actualBoundingBoxDescent)),
  }
}

// Ink high and left in its line box is moved to the middle; the box keeps its size.
const digit = margins([line({})])
assert.equal(digit.width, 128)
assert.equal(digit.height, 198)
assert.equal(digit.left, digit.right)
assert.equal(digit.top, digit.bottom)

// Several lines are centered as one block, and a blank line draws nothing.
const block = margins([line({}), line({ width: 0, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 0 }), line({})])
assert.equal(block.top, block.bottom)
assert.equal(block.left, block.right)

// Glyphs larger than the line box grow the canvas instead of being cut off.
const tall = margins([line({ actualBoundingBoxLeft: 30, actualBoundingBoxAscent: 40, actualBoundingBoxDescent: 180 })])
assert.ok(tall.left >= 24 && tall.right >= 24 && tall.top >= 24 && tall.bottom >= 24)
assert.equal(tall.top, tall.bottom)

// A shorter line moves over by the room left beside the widest one.
const two = [line({}), line({ width: 40, actualBoundingBoxRight: 30 })]
assert.deepEqual(layoutText(two, 150, 24, 'left').offsets, [0, 0])
assert.deepEqual(layoutText(two, 150, 24, 'center').offsets, [0, 20])
assert.deepEqual(layoutText(two, 150, 24, 'right').offsets, [0, 40])

// Letter spacing goes between letters only.
const spaced = spacedLine([line({ width: 10, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 10 }), line({ width: 10, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 10 })], 5)
assert.deepEqual(spaced.starts, [0, 15])
assert.equal(spaced.metrics.width, 25)
assert.equal(spaced.metrics.actualBoundingBoxRight, 25)
assert.equal(spacedLine([], 5).metrics.width, 0)

// Text too long for one canvas is drawn smaller.
const long = layoutText([line({ width: 50_000, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 50_000 })], 150, 24)
assert.equal(long.width, TEXT_LONG_SIDE)
assert.ok(Math.abs(long.scale - TEXT_LONG_SIDE / 50_048) < 1e-9)
assert.equal(layoutText([line({})], 150, 24).scale, 1)

// A redrawn sticker keeps its letter size: a taller image makes it taller.
assert.equal(redrawnHeightScale({ height: 200, fontPx: 128 }, { height: 350, fontPx: 128 }), 1.75)
assert.equal(redrawnHeightScale({ height: 200, fontPx: 128 }, { height: 100, fontPx: 64 }), 1)

console.log('textLayout tests passed')
