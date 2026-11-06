import assert from 'node:assert/strict'
import {
  apparentOverBaseWithAlpha,
  colorDistance,
  estimateTd,
  hexToRgb,
  rgbToLab,
  transmissionThrough,
} from './color'
import { stickerMatchThicknessMm } from './stickerFrame'

function testEstimateTdNearBlackIsOpaque() {
  const black = estimateTd('#000000')
  const nearBlack = estimateTd('#1A1A1A')
  const darkGray = estimateTd('#2A2A2A')
  assert.ok(black <= 0.4, `pure black TD should be ~0.35, got ${black}`)
  assert.ok(nearBlack <= 0.55, `near-black TD should stay opaque, got ${nearBlack}`)
  assert.ok(darkGray < 1.0, `dark gray should be < 1.0, got ${darkGray}`)
  // Regression: old formula returned ~1.15 for #000
  assert.ok(black < 0.5, `black must not regress to ~1.15, got ${black}`)
}

function testEstimateTdBrightPastelsTransmit() {
  const white = estimateTd('#FFFFFF')
  const pastel = estimateTd('#F5D0C5')
  assert.ok(white >= 5.0, `white should be high TD, got ${white}`)
  assert.ok(pastel >= 3.5, `pastel should transmit, got ${pastel}`)
  assert.ok(pastel <= 6, `pastel clamped to 6, got ${pastel}`)
}

function testEstimateTdSaturatedMid() {
  const red = estimateTd('#C0392B')
  assert.ok(red > 0.8 && red < 3.5, `signal red in mid range, got ${red}`)
}

function testLabRoundTripSanity() {
  const white = rgbToLab(hexToRgb('#FFFFFF'))
  const black = rgbToLab(hexToRgb('#000000'))
  assert.ok(white.L > 95, `white L≈100, got ${white.L}`)
  assert.ok(black.L < 5, `black L≈0, got ${black.L}`)
}

function testLabDistancePreferPerceptual() {
  // Saturated red vs desaturated pinkish-red of similar RGB magnitude:
  // Lab should separate hue better than treating them as near-equal.
  const pure = hexToRgb('#E02020')
  const muddy = hexToRgb('#A06060')
  const green = hexToRgb('#20E020')
  const dMuddy = colorDistance(pure, muddy)
  const dGreen = colorDistance(pure, green)
  assert.ok(dGreen > dMuddy, `red↔green (${dGreen}) should exceed red↔muddy (${dMuddy})`)
}

function testMatchThicknessUsesRaiseOrShell() {
  assert.equal(
    stickerMatchThicknessMm({ mode: 'color', raiseMm: 0.8, shellMm: 0.4 }),
    0.4,
  )
  assert.equal(
    stickerMatchThicknessMm({ mode: 'raise', raiseMm: 0.8, shellMm: 0.4 }),
    0.8,
  )
}

function testDefaultShellLessTransmissiveThanOld02() {
  // At TD 1.2, 0.4 mm shell transmits less base than the old 0.2 mm default.
  const thin = transmissionThrough(1.2, 0.2)
  const thick = transmissionThrough(1.2, 0.4)
  assert.ok(thick < thin)
  assert.ok(thick < 0.75, `0.4mm @ TD1.2 should be under 75% transmit, got ${thick}`)
}

function testApparentWithAlpha() {
  assert.equal(apparentOverBaseWithAlpha('#FF0000', '#00FF00', 1, 0.4, 0), '#00FF00')
  const solid = apparentOverBaseWithAlpha('#FF0000', '#00FF00', 100, 0.4, 255)
  // Very high TD ≈ transparent top → mostly base; use low TD for opaque top
  const opaque = apparentOverBaseWithAlpha('#FF0000', '#00FF00', 0.2, 0.8, 255)
  const o = hexToRgb(opaque)
  assert.ok(o.r > 200 && o.g < 80, `opaque red-over-green got ${opaque}`)
  void solid
}

const tests: [string, () => void][] = [
  ['estimateTdNearBlackIsOpaque', testEstimateTdNearBlackIsOpaque],
  ['estimateTdBrightPastelsTransmit', testEstimateTdBrightPastelsTransmit],
  ['estimateTdSaturatedMid', testEstimateTdSaturatedMid],
  ['labRoundTripSanity', testLabRoundTripSanity],
  ['labDistancePreferPerceptual', testLabDistancePreferPerceptual],
  ['matchThicknessUsesRaiseOrShell', testMatchThicknessUsesRaiseOrShell],
  ['defaultShellLessTransmissiveThanOld02', testDefaultShellLessTransmissiveThanOld02],
  ['apparentWithAlpha', testApparentWithAlpha],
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
