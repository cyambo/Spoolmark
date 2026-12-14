import assert from 'node:assert/strict'
import { flattenPixels, mainColors } from './flattenImage'

type Px = [number, number, number, number]

function image(pixels: Px[]): Uint8ClampedArray {
  return Uint8ClampedArray.from(pixels.flat())
}

function repeat(px: Px, n: number): Px[] {
  return Array.from({ length: n }, () => [...px] as Px)
}

/** A checker's anti-aliased edge: half-transparent red becomes solid red or clear. */
function testAlphaSnaps() {
  const data = image([
    ...repeat([240, 0, 0, 255], 400),
    ...repeat([240, 0, 0, 130], 40),
    ...repeat([240, 0, 0, 60], 40),
    ...repeat([0, 0, 0, 0], 400),
  ])
  flattenPixels(data)
  for (let o = 0; o < data.length; o += 4) {
    assert.ok(data[o + 3] === 0 || data[o + 3] === 255, `alpha ${data[o + 3]} left`)
  }
  assert.deepEqual([...data.slice(400 * 4, 400 * 4 + 4)], [240, 0, 0, 255], 'alpha 130 kept as solid red')
  assert.equal(data[440 * 4 + 3], 0, 'alpha 60 cleared')
}

/** Blends on the edge between two colours snap to one of them, not a third colour. */
function testBlendsMerge() {
  const red: Px = [230, 20, 20, 255]
  const blue: Px = [20, 20, 230, 255]
  const pixels: Px[] = [...repeat(red, 500), ...repeat(blue, 500)]
  // 6% purple-ish edge pixels: big enough to be their own k-means colour.
  for (let t = 1; t <= 3; t++) {
    const f = t / 4
    pixels.push(...repeat([230 * (1 - f) + 20 * f, 20, 20 * (1 - f) + 230 * f, 255] as Px, 20))
  }
  const colors = mainColors(image(pixels), 128)
  assert.equal(colors.length, 2, `kept ${JSON.stringify(colors)}`)
  const data = image(pixels)
  flattenPixels(data)
  const seen = new Set<string>()
  for (let o = 0; o < data.length; o += 4) seen.add(`${data[o]},${data[o + 1]},${data[o + 2]}`)
  assert.equal(seen.size, 2, `colours after flatten: ${[...seen].join(' | ')}`)
}

/** A genuine third colour (not between the other two) is kept. */
function testThirdColourKept() {
  const pixels: Px[] = [
    ...repeat([230, 20, 20, 255], 400),
    ...repeat([20, 20, 230, 255], 400),
    ...repeat([20, 200, 20, 255], 200),
  ]
  assert.equal(mainColors(image(pixels), 128).length, 3)
}

/** Fully clear images stay clear. */
function testAllClear() {
  const data = image(repeat([10, 10, 10, 0], 50))
  assert.deepEqual(flattenPixels(data), [])
  assert.ok(data.every((v) => v === 0))
}

const tests: [string, () => void][] = [
  ['alphaSnaps', testAlphaSnaps],
  ['blendsMerge', testBlendsMerge],
  ['thirdColourKept', testThirdColourKept],
  ['allClear', testAllClear],
]
let failed = 0
for (const [name, fn] of tests) {
  try {
    fn()
    console.log(`ok - ${name}`)
  } catch (err) {
    failed++
    console.error(`fail - ${name}`)
    console.error(err)
  }
}
if (failed) process.exit(1)
console.log(`All ${tests.length} passed`)
