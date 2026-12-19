import assert from 'node:assert/strict'
import { adjustKey, adjustPixels, isNeutralAdjust, normalizeAdjust, stickerAdjust } from './imageAdjust'
import { parseProject } from './projectFile'

const px = (...rgba: number[]) => new Uint8ClampedArray(rgba)

// Neutral: the same array back, untouched.
{
  const data = px(10, 200, 30, 128)
  assert.equal(adjustPixels(data, undefined), data)
  assert.deepEqual([...adjustPixels(data, { brightness: 0 })], [10, 200, 30, 128])
  assert.ok(isNeutralAdjust({}))
  assert.equal(normalizeAdjust({ brightness: 0, contrast: 0 }), undefined, 'all 0 is stored as nothing')
  assert.equal(adjustKey(undefined), '')
}

// Brightness shifts every channel; alpha never changes.
{
  const up = adjustPixels(px(100, 100, 100, 77, 250, 0, 0, 255), { brightness: 50 })
  assert.deepEqual([...up], [164, 164, 164, 77, 255, 64, 64, 255])
  const down = adjustPixels(px(100, 100, 100, 255), { brightness: -100 })
  assert.deepEqual([...down.slice(0, 3)], [0, 0, 0])
}

// Contrast stretches about mid-grey; −100 flattens to grey.
{
  const more = adjustPixels(px(64, 128, 192, 255), { contrast: 50 })
  assert.deepEqual([...more.slice(0, 3)], [0, 128, 255])
  const flat = adjustPixels(px(0, 77, 255, 255), { contrast: -100 })
  assert.deepEqual([...flat.slice(0, 3)], [128, 128, 128])
}

// Saturation: −100 is greyscale, + pushes colours apart, grey stays grey.
{
  const grey = adjustPixels(px(255, 0, 0, 255), { saturation: -100 })
  assert.equal(grey[0], grey[1])
  assert.equal(grey[1], grey[2])
  assert.equal(grey[0], 54, 'red’s luminance')
  const vivid = adjustPixels(px(200, 100, 100, 255), { saturation: 50 })
  assert.ok(vivid[0]! > 200 && vivid[1]! < 100)
  assert.deepEqual([...adjustPixels(px(90, 90, 90, 255), { saturation: 100 }).slice(0, 3)], [90, 90, 90])
}

// Out-of-range and junk values are clamped or dropped.
{
  assert.deepEqual(stickerAdjust({ adjust: { brightness: 400, contrast: -2.6, saturation: NaN } }), {
    brightness: 100,
    contrast: -3,
    saturation: 0,
  })
  assert.deepEqual(normalizeAdjust({ brightness: 12, saturation: 0 }), { brightness: 12 })
  assert.equal(adjustKey({ contrast: 5 }), '0,5,0')
}

// Projects keep adjustments; older projects open without them.
{
  const base = {
    format: 'spoolmark',
    version: '1.0',
    filaments: [],
    stickers: [
      { id: 'a', name: 'A', imageDataUrl: 'data:x', position: [0, 0, 0], normal: [0, 0, 1], widthMm: 10, heightMm: 10, adjust: { brightness: 20, contrast: 'x' } },
      { id: 'b', name: 'B', imageDataUrl: 'data:x', position: [0, 0, 0], normal: [0, 0, 1], widthMm: 10, heightMm: 10 },
    ],
  }
  const p = parseProject(JSON.stringify(base))
  assert.deepEqual(p.stickers[0]!.adjust, { brightness: 20 })
  assert.equal(p.stickers[1]!.adjust, undefined)
}

console.log('imageAdjust tests passed')
