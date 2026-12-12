import assert from 'node:assert/strict'
import {
  clampSize,
  linkedSize,
  parseSizeInput,
  SIZE_MAX,
  SIZE_MIN,
  wrapRotation,
} from './stickerSize'

const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps

// Aspect lock: hitting the minimum stops the resize instead of squashing.
{
  const small = linkedSize(SIZE_MIN, 40, 10, 'width')
  assert.equal(small.height, SIZE_MIN)
  assert.equal(small.width, 8, 'width stops where the height reaches the minimum')
  const back = linkedSize(40, small.width, small.height, 'width')
  assert.deepEqual(back, { width: 40, height: 10 }, 'dragging back restores the shape')
}

// Same at the maximum, driven by height.
{
  const big = linkedSize(SIZE_MAX, 30, 60, 'height')
  assert.deepEqual(big, { width: 120, height: SIZE_MAX })
  const wide = linkedSize(SIZE_MAX, 200, 100, 'width')
  assert.deepEqual(wide, { width: SIZE_MAX, height: 120 })
}

// The derived edge isn't snapped to 0.5 mm, so the ratio survives a long drag.
{
  let s = { width: 21, height: 13 }
  const ratio = s.width / s.height
  for (let w = 21.5; w <= 120; w += 0.5) s = linkedSize(w, s.width, s.height, 'width')
  for (let w = 119.5; w >= 3; w -= 0.5) s = linkedSize(w, s.width, s.height, 'width')
  assert.ok(Math.abs(s.width / s.height - ratio) / ratio < 0.02, `ratio drifted: ${s.width}x${s.height}`)
}

// Typed text: partial values aren't applied (or clamped) mid-typing.
assert.equal(parseSizeInput('1'), null, '"1" on the way to "15" waits')
assert.equal(parseSizeInput(''), null)
assert.equal(parseSizeInput('15'), 15)
assert.equal(parseSizeInput('12,5'), 12.5)
assert.equal(parseSizeInput('999'), null)
assert.equal(parseSizeInput('abc'), null)
assert.equal(clampSize(1), SIZE_MIN)
assert.equal(clampSize(Number.NaN), SIZE_MIN)
assert.equal(clampSize(12.3), 12.5)

// Rotation stays in (−π, π].
assert.ok(near(wrapRotation(Math.PI * 1.5), -Math.PI / 2))
assert.ok(near(wrapRotation(-Math.PI * 1.5), Math.PI / 2))
assert.ok(near(wrapRotation(Math.PI), Math.PI))
assert.ok(near(wrapRotation(-Math.PI), Math.PI))
assert.equal(wrapRotation(Math.PI * 4), 0)
assert.equal(wrapRotation(Number.NaN), 0)
{
  let r = 0
  for (let i = 0; i < 30; i++) r = wrapRotation(r + Math.PI / 12)
  assert.ok(near(r, Math.PI / 2, 1e-6), `30 × +15° = 450° ≡ 90°, got ${r}`)
}

console.log('stickerSize.test.ts: ok')
