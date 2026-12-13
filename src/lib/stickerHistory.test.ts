import assert from 'node:assert/strict'
import type { Sticker } from '../types'
import { hasDistinct, HISTORY_LIMIT, popDistinct, pushSnapshot, sameStickers } from './stickerHistory'

function sticker(id: string, patch: Partial<Sticker> = {}): Sticker {
  return {
    id,
    name: id,
    imageDataUrl: 'data:x',
    position: [0, 0, 0],
    normal: [0, 0, 1],
    rotation: 0,
    width: 20,
    height: 20,
    mode: 'color',
    raiseMm: 0.4,
    shellMm: 0.4,
    maxColors: 8,
    ...patch,
  }
}

const A = [sticker('a')]
const B = [sticker('a'), sticker('b')]

assert.ok(sameStickers(A, [sticker('a')]), 'equal by value, not identity')
assert.ok(!sameStickers(A, [sticker('a', { position: [0, 0, 1] })]))
assert.ok(!sameStickers(A, [sticker('a', { cellMm: 0.6 })]), 'optional fields count')
assert.ok(
  sameStickers([sticker('a', { colorPins: { x: 'y' } })], [sticker('a', { colorPins: { x: 'y' } })]),
  'colour pins compare by value',
)
assert.ok(
  !sameStickers([sticker('a', { colorPins: { x: 'y' } })], [sticker('a', { colorPins: { x: 'z' } })]),
)
assert.ok(!sameStickers(A, B))

// A repeated checkpoint doesn't add a step.
{
  let past: Sticker[][] = []
  past = pushSnapshot(past, A)
  past = pushSnapshot(past, [sticker('a')])
  assert.equal(past.length, 1)
}

// Undo skips steps equal to the current state (a checkpoint with no edit after it).
{
  const past = [[], A, B, B]
  const { snapshot, rest } = popDistinct(past, B)
  assert.deepEqual(snapshot, A)
  assert.equal(rest.length, 1)
  assert.ok(!hasDistinct([B, B], B), 'nothing to undo when every step matches')
  assert.ok(hasDistinct([A, B], B))
  assert.equal(popDistinct([B], B).snapshot, null)
}

// The history stays bounded.
{
  let past: Sticker[][] = []
  for (let i = 0; i < HISTORY_LIMIT + 10; i++) past = pushSnapshot(past, [sticker(String(i))])
  assert.equal(past.length, HISTORY_LIMIT)
  assert.equal(past[past.length - 1][0].id, String(HISTORY_LIMIT + 9))
}

console.log('stickerHistory.test.ts: ok')
