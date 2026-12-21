import assert from 'node:assert/strict'
import {
  ADJUST_FIELDS,
  adjustKey,
  adjustPixels,
  describeAdjust,
  isNeutralAdjust,
  normalizeAdjust,
  stickerAdjust,
} from './imageAdjust'
import type { ImageAdjust } from '../types'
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

// Contrast stretches about mid-gray; −100 flattens to gray.
{
  const more = adjustPixels(px(64, 128, 192, 255), { contrast: 50 })
  assert.deepEqual([...more.slice(0, 3)], [0, 128, 255])
  const flat = adjustPixels(px(0, 77, 255, 255), { contrast: -100 })
  assert.deepEqual([...flat.slice(0, 3)], [128, 128, 128])
}

// Saturation: −100 is grayscale, + pushes colors apart, gray stays gray.
{
  const gray = adjustPixels(px(255, 0, 0, 255), { saturation: -100 })
  assert.equal(gray[0], gray[1])
  assert.equal(gray[1], gray[2])
  assert.equal(gray[0], 54, 'red’s luminance')
  const vivid = adjustPixels(px(200, 100, 100, 255), { saturation: 50 })
  assert.ok(vivid[0]! > 200 && vivid[1]! < 100)
  assert.deepEqual([...adjustPixels(px(90, 90, 90, 255), { saturation: 100 }).slice(0, 3)], [90, 90, 90])
}

// Out-of-range and junk values are clamped or dropped.
{
  const a = stickerAdjust({ adjust: { brightness: 400, contrast: -2.6, saturation: NaN, fade: -30, tint: -250 } })
  assert.equal(a.brightness, 100)
  assert.equal(a.contrast, -3)
  assert.equal(a.saturation, 0)
  assert.equal(a.fade, 0, 'Fade only goes up from 0')
  assert.equal(a.tint, -100)
  assert.deepEqual(Object.keys(a), ADJUST_FIELDS.map((f) => f.key), 'every slider, 0 when unset')
  assert.deepEqual(normalizeAdjust({ brightness: 12, saturation: 0, warmth: 7 }), { brightness: 12, warmth: 7 })
  assert.equal(adjustKey({ contrast: 5 }), '0,0,5,0,0,0,0,0,0,0,0')
  assert.notEqual(adjustKey({ exposure: 5 }), adjustKey({ brightness: 5 }))
  assert.equal(describeAdjust({ exposure: 20, contrast: -10, fade: 15 }), 'Exposure +20, Contrast -10, Fade 15')
  assert.equal(describeAdjust(undefined), '')
}

const lum = (d: Uint8ClampedArray) => 0.2126 * d[0]! + 0.7152 * d[1]! + 0.0722 * d[2]!
const one = (rgb: [number, number, number], adjust: ImageAdjust) => adjustPixels(px(...rgb, 200), adjust)

// Every slider, at either end: alpha is untouched, and a mid gray moves the
// way the slider's name says.
{
  for (const f of ADJUST_FIELDS) {
    for (const v of [f.min, 100]) {
      if (v === 0) continue
      const out = one([120, 140, 160], { [f.key]: v } as ImageAdjust)
      assert.equal(out[3], 200, `${f.key} ${v} keeps alpha`)
    }
  }
  const mid = (adjust: ImageAdjust) => lum(one([128, 128, 128], adjust))
  assert.ok(mid({ exposure: 50 }) > 140, 'Exposure up brightens')
  assert.ok(mid({ exposure: -50 }) < 115, 'Exposure down darkens')
  assert.ok(mid({ blackPoint: 80 }) < 120, 'Black point up darkens the mids')
  assert.ok(mid({ blackPoint: -80 }) > 136, 'Black point down lifts them')
  assert.ok(lum(one([60, 60, 60], { shadows: 100 })) > 70, 'Shadows up lifts the darks')
  assert.ok(lum(one([200, 200, 200], { highlights: -100 })) < 190, 'Highlights down darkens the lights')
}

// Exposure leaves black black; Black point − and Fade lift it.
{
  assert.deepEqual([...one([0, 0, 0], { exposure: 100 }).slice(0, 3)], [0, 0, 0])
  assert.ok(one([0, 0, 0], { blackPoint: -100 })[0]! >= 50)
  const faded = one([0, 0, 0], { fade: 100 })
  assert.ok(faded[0]! > 30, 'Fade lifts black')
  assert.ok(one([255, 255, 255], { fade: 100 })[0]! < 225, 'and lowers white')
}

// Highlights and Shadows bend the curve without folding it: darker in stays darker out.
{
  for (const adjust of [{ shadows: -100 }, { shadows: 100 }, { highlights: -100 }, { highlights: 100 }, { shadows: 100, highlights: -100 }]) {
    let last = -1
    for (let v = 0; v < 256; v++) {
      const out = one([v, v, v], adjust)[0]!
      assert.ok(out >= last, `${JSON.stringify(adjust)} at ${v}`)
      last = out
    }
  }
}

// Warmth and Tint: white balance.
{
  const warm = one([128, 128, 128], { warmth: 100 })
  assert.ok(warm[0]! > 140 && warm[2]! < 115 && warm[1] === 128, 'warmer: more red, less blue')
  const cool = one([128, 128, 128], { warmth: -100 })
  assert.ok(cool[0]! < 115 && cool[2]! > 140)
  const magenta = one([128, 128, 128], { tint: 100 })
  assert.ok(magenta[1]! < 115 && magenta[0] === 128, '+ tint is less green')
  assert.ok(one([128, 128, 128], { tint: -100 })[1]! > 140, '− tint is greener')
}

// Vibrance moves muted colors more than strong ones; gray stays gray.
{
  const spread = (d: Uint8ClampedArray) => Math.max(d[0]!, d[1]!, d[2]!) - Math.min(d[0]!, d[1]!, d[2]!)
  const muted = one([150, 130, 120], { vibrance: 100 })
  const strong = one([250, 20, 20], { vibrance: 100 })
  assert.ok(spread(muted) - 30 > 20, 'a muted color gets much stronger')
  assert.ok(spread(strong) - 230 < 10, 'a strong one barely moves')
  assert.deepEqual([...one([90, 90, 90], { vibrance: 100 }).slice(0, 3)], [90, 90, 90])
  const dull = one([150, 130, 120], { vibrance: -100 })
  assert.ok(spread(dull) < 30)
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
      { id: 'c', name: 'C', imageDataUrl: 'data:x', position: [0, 0, 0], normal: [0, 0, 1], widthMm: 10, heightMm: 10, adjust: { exposure: 30, fade: -4, warmth: 12.4 } },
    ],
  }
  const p = parseProject(JSON.stringify(base))
  assert.deepEqual(p.stickers[0]!.adjust, { brightness: 20 })
  assert.equal(p.stickers[1]!.adjust, undefined)
  assert.deepEqual(p.stickers[2]!.adjust, { exposure: 30, warmth: 12 }, 'the 1.1 sliders, clamped and rounded')
}

console.log('imageAdjust tests passed')
