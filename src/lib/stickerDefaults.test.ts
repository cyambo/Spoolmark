import assert from 'node:assert/strict'
import { DEFAULT_BRUSH } from './stickerBrush'
import { defaultStickerFields, nextStamp, placeStamp, sizeKeepingHeight } from './stickerDefaults'

const hit = {
  position: [1, 2, 3] as [number, number, number],
  normal: [0, -1, 0] as [number, number, number],
  up: [0, 0, 1] as [number, number, number],
  size: 24,
  aspect: 2,
}
const base = { image: 'data:a', chosen: {}, template: null, filamentCount: 4, nozzleMm: 0.4 }

/**
 * The preview under the pointer used to have defaults of its own: 8 colors
 * whatever the filaments, no Detail, and none of the Choose colors settings.
 */
function testFirstStamp() {
  const placed = placeStamp(nextStamp({ ...base, chosen: { maxColors: 5, smoothing: 2, text: undefined } }), DEFAULT_BRUSH, hit)
  const fresh = defaultStickerFields('data:a', '', 4, 0.4)
  assert.equal(placed.maxColors, 5)
  assert.equal(placed.smoothing, 2)
  assert.equal(placed.cellMm, fresh.cellMm)
  assert.equal(placed.speckMm2, fresh.speckMm2)
  assert.deepEqual([placed.width, placed.height], [24, 12], "takes the image's shape")
  assert.deepEqual(placed.position, [1, 2, 3])
}

/** Later stamps copy the last one's settings and shape, not its lock, group or hiding. */
function testLaterStamps() {
  const template = {
    ...defaultStickerFields('data:a', 'A', 4, 0.4),
    width: 30,
    height: 10,
    mapping: 'project' as const,
    locked: true,
    hidden: true,
    groupId: 'g',
  }
  const placed = placeStamp(nextStamp({ ...base, chosen: { mapping: 'wrap' }, template }), DEFAULT_BRUSH, hit)
  assert.equal(placed.mapping, 'project')
  assert.deepEqual([placed.width, placed.height], [24, 8])
  assert.deepEqual([placed.locked, placed.hidden, placed.groupId], [undefined, undefined, undefined])
}

testFirstStamp()
testLaterStamps()
console.log('ok - stamps: the preview and the click build the same sticker')

// Redrawn text keeps its height to the hundredth and its shape, and only gets lower when it is too long.
assert.deepEqual(sizeKeepingHeight(3.3, 4), { width: 13.2, height: 3.3 })
assert.deepEqual(sizeKeepingHeight(10, 48), { width: 240, height: 5 })
assert.deepEqual(sizeKeepingHeight(480, 0.25), { width: 60, height: 240 })
