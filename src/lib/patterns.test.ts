import assert from 'node:assert/strict'
import { DEFAULT_PATTERN, PATTERN_KINDS, patternPixels } from './patterns'

const marks = (p: ReturnType<typeof patternPixels>) => {
  let n = 0
  for (let i = 3; i < p.data.length; i += 4) if (p.data[i]) n++
  return n / (p.width * p.height)
}

// Every built-in pattern marks some of the sticker, not all of it, and leaves the rest clear.
for (const { kind } of PATTERN_KINDS) {
  if (kind === 'image') continue
  const share = marks(patternPixels({ ...DEFAULT_PATTERN, kind }, 20, 20))
  assert.ok(share > 0.1 && share < 0.9, `${kind}: ${share}`)
  // With a background every pixel prints.
  assert.equal(marks(patternPixels({ ...DEFAULT_PATTERN, kind, background: '#fff' }, 10, 10)), 1)
}

// A bigger sticker has more repeats of the same size, not bigger ones: the middle is unchanged.
const small = patternPixels({ ...DEFAULT_PATTERN, angle: 0 }, 10, 10)
const big = patternPixels({ ...DEFAULT_PATTERN, angle: 0 }, 20, 20)
assert.equal(small.width, 240)
assert.equal(big.width, 480)
const pixel = (p: typeof small, x: number, y: number) => p.data[(y * p.width + x) * 4 + 3]
for (let x = 0; x < small.width; x += 7) assert.equal(pixel(big, x + 120, 240), pixel(small, x, 120))

// A picture repeats at the tile width.
const tile = { data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0]), width: 2, height: 1 }
const tiled = patternPixels({ ...DEFAULT_PATTERN, kind: 'image', angle: 0, tileMm: 5 }, 10, 10, tile)
assert.equal(marks(tiled), 0.5)

console.log('patterns tests passed')
