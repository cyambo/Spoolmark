import assert from 'node:assert/strict'
import type { Sticker } from '../types'
import { sameStickers } from './stickerHistory'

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
    mode: 'raise',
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

console.log('stickerHistory.test.ts: ok')
