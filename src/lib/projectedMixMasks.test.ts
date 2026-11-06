import assert from 'node:assert/strict'
import { masksByMixIndex } from './projectedStickers'

function testMasksByMixIndexSplitsRegions() {
  // 2×2 grid: mix0, mix1 / transparent, mix0
  const indices = Int16Array.from([0, 1, -1, 0])
  const masks = masksByMixIndex(indices, 2, 2)
  assert.equal(masks.size, 2)
  assert.deepEqual(
    masks.get(0)?.map((c) => c.alpha),
    [255, 0, 0, 255],
  )
  assert.deepEqual(
    masks.get(1)?.map((c) => c.alpha),
    [0, 255, 0, 0],
  )
}

function testMasksSkipEmptyPaletteSlots() {
  const indices = Int16Array.from([2, 2, -1, 2])
  const masks = masksByMixIndex(indices, 2, 2)
  assert.equal(masks.size, 1)
  assert.ok(masks.has(2))
  assert.equal(masks.has(0), false)
}

const tests: [string, () => void][] = [
  ['masksByMixIndexSplitsRegions', testMasksByMixIndexSplitsRegions],
  ['masksSkipEmptyPaletteSlots', testMasksSkipEmptyPaletteSlots],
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
if (failed) {
  console.error(`${failed} failed`)
  process.exit(1)
}
console.log(`All ${tests.length} passed`)
