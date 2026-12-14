import assert from 'node:assert/strict'
import {
  cloneStickers,
  defaultStickerFields,
  sizeKeepingHeight,
  splitCopyName,
  stampTemplate,
} from './stickerDefaults'
import { SIZE_MAX } from './stickerSize'

const a = defaultStickerFields('data:,', 'A', 3, 0.4)
assert.equal(a.mode, 'raise')
assert.equal(a.mapping, 'wrap')
assert.equal(a.cellMm, 0.4, 'Detail starts at one nozzle line')
assert.equal(a.maxColors, 12, 'Mix colors: four per filament')
assert.equal(defaultStickerFields('data:,', 'B', 16, 0.4).maxColors, 16)
assert.notEqual(a.id, defaultStickerFields('data:,', 'A', 3, 0.4).id)

// Copies for the history don't share their vectors.
const [copy] = cloneStickers([a])
assert.deepEqual(copy, a)
assert.notEqual(copy!.position, a.position)
assert.notEqual(copy!.normal, a.normal)

// Keeping the height: the width follows the aspect, within the size limits.
assert.deepEqual(sizeKeepingHeight(10, 3), { width: 30, height: 10 })
const wide = sizeKeepingHeight(100, 10)
assert.equal(wide.width, SIZE_MAX)
assert.ok(Math.abs(wide.width / wide.height - 10) < 1e-9, 'aspect kept when the width is capped')

// The next stamp copies the live sticker, or its snapshot once it is gone.
const b = { ...a, id: 'b', name: 'B' }
assert.equal(stampTemplate([b], 'b', a), b)
assert.equal(stampTemplate([], 'b', a), a)
assert.equal(stampTemplate([b], null, a), null)

// Names for copies split off a group.
assert.equal(splitCopyName('Logo', ['Logo']), 'Logo 2')
assert.equal(splitCopyName('Logo 2', ['Logo', 'Logo 2']), 'Logo 3')
assert.equal(splitCopyName('Sticker 1', ['Sticker 1', 'Sticker 2']), 'Sticker 3')

console.log('stickerDefaults.test.ts: ok')
