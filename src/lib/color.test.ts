import assert from 'node:assert/strict'
import {
  apparentOverBase,
  apparentOverBaseWithAlpha,
  buildFilamentMixPalette,
  hidingDistanceMm,
  linearToSrgb,
  srgbToLinear,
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

function testTransmissionUsesHueForgeHidingDistance() {
  // Front-lit hiding distance is TD / 10: 10% of the base shows at that thickness.
  assert.ok(Math.abs(transmissionThrough(3, 0.3) - 0.1) < 1e-9)
  assert.ok(Math.abs(transmissionThrough(3, 0.6) - 0.01) < 1e-9)
  assert.equal(transmissionThrough(3, 0), 1)
  // HueForge calls TD 1–3 opaque: a 0.4 mm layer at TD 3 hides ~95% of the base.
  const t = transmissionThrough(3, 0.4)
  assert.ok(t > 0.03 && t < 0.07, `TD3 @ 0.4mm should leave ~5% base, got ${t}`)
  // Translucent TD 6 at one 0.2 mm layer still lets plenty through.
  assert.ok(transmissionThrough(6, 0.2) > 0.4)
}

function testMixesInLinearLight() {
  // 50/50 red + green: sRGB average would be #808000; linear light gives ~#BCBC00.
  const half = buildFilamentMixPalette(
    [
      { id: 'r', name: 'Red', color: '#FF0000', source: 'manual' },
      { id: 'g', name: 'Green', color: '#00FF00', source: 'manual' },
    ],
    32,
  ).find((m) => m.components.length === 2 && m.components[0].ratio === 0.5)
  assert.ok(half, 'expected a 50/50 mix')
  assert.equal(half!.color, '#BCBC00')
  // Black/white midpoint in linear light is #BCBCBC, not #808080.
  assert.equal(apparentOverBase('#000000', '#FFFFFF', 3, hidingDistanceMm(3) * Math.log10(2)), '#BCBCBC')
  // Round trip is exact on all 8-bit values.
  for (let c = 0; c <= 255; c++) assert.equal(Math.round(linearToSrgb(srgbToLinear(c))), c)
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
  ['transmissionUsesHueForgeHidingDistance', testTransmissionUsesHueForgeHidingDistance],
  ['mixesInLinearLight', testMixesInLinearLight],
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
