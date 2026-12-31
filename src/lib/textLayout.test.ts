import assert from 'node:assert/strict'
import { layoutText, type LineMetrics } from './textLayout'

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

console.log('textLayout tests passed')
