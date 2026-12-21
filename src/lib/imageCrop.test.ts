import assert from 'node:assert/strict'
import {
  aspectRatioOf,
  clampCrop,
  cropPixelRect,
  croppedStickerSize,
  dragCrop,
  fitCropToAspect,
  FULL_CROP,
  isFullCrop,
  minCropFraction,
  type CropRect,
} from './imageCrop'
import { SIZE_MIN } from './stickerSize'

const near = (a: number, b: number, msg?: string) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} ≈ ${b}`)
const nearRect = (a: CropRect, b: CropRect, msg?: string) => {
  near(a.x, b.x, `${msg} x`)
  near(a.y, b.y, `${msg} y`)
  near(a.w, b.w, `${msg} w`)
  near(a.h, b.h, `${msg} h`)
}
const inside = (c: CropRect) =>
  c.x >= -1e-9 && c.y >= -1e-9 && c.x + c.w <= 1 + 1e-9 && c.y + c.h <= 1 + 1e-9 && c.w > 0 && c.h > 0

// The whole image is no crop; anything cut is.
{
  assert.ok(isFullCrop(FULL_CROP))
  assert.ok(!isFullCrop({ x: 0.1, y: 0, w: 0.9, h: 1 }))
  assert.ok(isFullCrop({ x: 0.0001, y: 0, w: 0.9999, h: 1 }), 'under half a pixel of a 2048 px image')
}

// Clamping keeps the box inside the image and at least the smallest size.
{
  nearRect(clampCrop({ x: 0.8, y: -0.2, w: 0.5, h: 0.3 }), { x: 0.5, y: 0, w: 0.5, h: 0.3 }, 'pushed back in')
  nearRect(clampCrop({ x: 0.5, y: 0.5, w: 0.001, h: 2 }, 0.05, 0.05), { x: 0.5, y: 0, w: 0.05, h: 1 }, 'min and max')
  nearRect(clampCrop({ x: NaN, y: 0, w: NaN, h: 1 }), FULL_CROP, 'junk reads as the whole image')
  assert.equal(minCropFraction(100), 0.08, '8 px of a 100 px image')
  assert.equal(minCropFraction(4000), 0.02, 'never under 2 %')
  assert.equal(minCropFraction(4), 1)
}

// Aspect choices: Original is the image's own; Free locks nothing.
{
  assert.equal(aspectRatioOf('free', 1.5), null)
  assert.equal(aspectRatioOf('original', 1.5), 1.5)
  assert.equal(aspectRatioOf('square', 1.5), 1)
  near(aspectRatioOf('16:9', 1)!, 16 / 9)
}

// Fitting to an aspect: the largest box of that shape, about the old center.
{
  // A 2:1 image cut square: half its width, all its height.
  const sq = fitCropToAspect(FULL_CROP, 1, 2)
  nearRect(sq, { x: 0.25, y: 0, w: 0.5, h: 1 }, 'square of 2:1')
  // Off-center crop: the square follows it, as far as the image allows.
  const right = fitCropToAspect({ x: 0.8, y: 0, w: 0.2, h: 1 }, 1, 2)
  nearRect(right, { x: 0.5, y: 0, w: 0.5, h: 1 }, 'kept inside')
  // 16:9 of a square image: full width.
  const wide = fitCropToAspect(FULL_CROP, 16 / 9, 1)
  near(wide.w, 1)
  near(wide.h, 9 / 16)
  near(wide.y, (1 - 9 / 16) / 2)
}

const free = { ratio: null, imageAspect: 1, minW: 0.05, minH: 0.05 }

// Free drags: a corner moves its two sides, an edge one, move shifts the box.
{
  const start: CropRect = { x: 0.2, y: 0.2, w: 0.6, h: 0.6 }
  nearRect(dragCrop(start, 'se', 0.1, -0.1, free), { x: 0.2, y: 0.2, w: 0.7, h: 0.5 }, 'se')
  nearRect(dragCrop(start, 'nw', 0.1, 0.1, free), { x: 0.3, y: 0.3, w: 0.5, h: 0.5 }, 'nw')
  nearRect(dragCrop(start, 'e', 0.5, 0.3, free), { x: 0.2, y: 0.2, w: 0.8, h: 0.6 }, 'e stops at the edge')
  nearRect(dragCrop(start, 'n', 0, 0.9, free), { x: 0.2, y: 0.75, w: 0.6, h: 0.05 }, 'n stops at the smallest size')
  nearRect(dragCrop(start, 'move', 0.5, -0.5, free), { x: 0.4, y: 0, w: 0.6, h: 0.6 }, 'move stays inside')
}

// Locked drags keep the aspect and stay inside, whichever way they go.
{
  const opts = { ratio: 1, imageAspect: 2, minW: 0.05, minH: 0.05 }
  // A square (in pixels) of a 2:1 image, with room all round.
  const start: CropRect = { x: 0.4, y: 0.3, w: 0.2, h: 0.4 }
  const handles = ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'] as const
  for (const h of handles) {
    for (const [dx, dy] of [
      [0.3, 0.3],
      [-0.3, -0.3],
      [0.9, -0.9],
      [-0.02, 0.01],
    ] as const) {
      const c = dragCrop(start, h, dx, dy, opts)
      assert.ok(inside(c), `${h} ${dx},${dy} inside: ${JSON.stringify(c)}`)
      // Square in pixels on a 2:1 image: w is half of h in fractions.
      near(c.w * 2, c.h, `${h} ${dx},${dy} square`)
      assert.ok(c.h >= 0.05 - 1e-9, `${h} at least the smallest size`)
    }
  }
  // A corner grows away from the opposite corner, which stays put.
  const grown = dragCrop(start, 'se', 0.05, 0.05, opts)
  near(grown.x, start.x)
  near(grown.y, start.y)
  assert.ok(grown.w > start.w)
}

// Pixels: whole, inside the image, at least one.
{
  assert.deepEqual(cropPixelRect(FULL_CROP, 300, 200), { sx: 0, sy: 0, sw: 300, sh: 200 })
  assert.deepEqual(cropPixelRect({ x: 0.25, y: 0.5, w: 0.5, h: 0.5 }, 300, 200), { sx: 75, sy: 100, sw: 150, sh: 100 })
  assert.deepEqual(cropPixelRect({ x: 0.999, y: 0.999, w: 0.0001, h: 0.0001 }, 10, 10), { sx: 9, sy: 9, sw: 1, sh: 1 })
}

// The sticker shrinks with its image, so the rest keeps its size on the model.
{
  assert.deepEqual(croppedStickerSize({ width: 40, height: 20 }, 0.5, 0.75), { width: 20, height: 15 })
  // Too small an edge scales both up, keeping the new shape.
  const tiny = croppedStickerSize({ width: 10, height: 10 }, 0.1, 0.5)
  assert.equal(tiny.width, SIZE_MIN)
  assert.equal(tiny.height, SIZE_MIN * 5)
}

console.log('imageCrop tests passed')
