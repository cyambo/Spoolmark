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
  selectMixIndicesForPixels,
  matchColorHex,
  matchDistance,
  transmissionThrough,
} from './color'
import type { Filament } from '../types'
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
  // Old colour stickers (now On top) matched with their shell thickness.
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

const eight: Filament[] = ['#FFFFFF', '#000000', '#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#FF00FF', '#00FFFF'].map(
  (color, i) => ({ id: `f${i}`, name: `F${i}`, color, source: 'manual' as const }),
)

function testCappedPaletteKeepsBothDirectionsOfEachPair() {
  // With 8 filaments a 32 cap used to hold only 75/25 "mostly i" blends: no
  // 50/50s and nothing leaning toward the later filament of a pair.
  const palette = buildFilamentMixPalette(eight, 32)
  assert.equal(palette.length, 32)
  const halves = palette.filter((m) => m.components.length === 2 && m.components[0].ratio === 0.5)
  assert.equal(halves.length, 24)
  const full = buildFilamentMixPalette(eight, 512)
  for (const [a, b] of [[0.75, 0.25], [0.25, 0.75]]) {
    assert.ok(
      full.some((m) => m.components[0]?.ratio === a && m.components[1]?.ratio === b),
      `expected ${a}/${b} blends`,
    )
  }
  // Three-way blends with each filament leading.
  for (const lead of [0, 1, 2]) {
    assert.ok(full.some((m) => m.components.length === 3 && m.components[lead].ratio === 0.5))
  }
}

function testGreedySelectionCoversImageColors() {
  // Two filaments (red, white) and an image of pure pink #FF8080-ish plus red.
  const filaments: Filament[] = [
    { id: 'r', name: 'R', color: '#FF0000', source: 'manual' },
    { id: 'w', name: 'W', color: '#FFFFFF', source: 'manual' },
  ]
  const palette = buildFilamentMixPalette(filaments, 512)
  const pink = palette.find((m) => m.components.length === 2 && m.components[0].ratio === 0.5)!
  const px: number[] = []
  const pinkRgb = hexToRgb(pink.color)
  for (let i = 0; i < 90; i++) px.push(pinkRgb.r, pinkRgb.g, pinkRgb.b, 255)
  for (let i = 0; i < 10; i++) px.push(255, 0, 0, 255)
  for (let i = 0; i < 50; i++) px.push(0, 0, 255, 0) // transparent: ignored
  const picked = selectMixIndicesForPixels(px, palette, 3)
  assert.ok(picked.includes(palette.indexOf(pink)), 'should pick the 50/50 mix the image uses')
  // Pures always kept.
  assert.ok(picked.includes(0) && picked.includes(1))
  // Nothing more helps once every colour is matched exactly: no wasted slots.
  assert.equal(selectMixIndicesForPixels(px, palette, 10).length, 3)
}

function rgbaOf(hexes: string[]): number[] {
  const px: number[] = []
  for (const h of hexes) {
    const { r, g, b } = hexToRgb(h)
    px.push(r, g, b, 255)
  }
  return px
}

function totalError(px: number[], palette: ReturnType<typeof buildFilamentMixPalette>, picked: number[]) {
  let e = 0
  for (let o = 0; o < px.length; o += 4) {
    const c = { r: px[o]!, g: px[o + 1]!, b: px[o + 2]! }
    e += Math.min(...picked.map((i) => matchDistance(c, hexToRgb(matchColorHex(palette[i]!)))))
  }
  return e
}

function testSmallAccentKeepsItsSlot() {
  // A big red-to-white gradient and a 1% patch of a light blue mix: by area
  // the gradient wants every free slot, but the blue is a distinct colour
  // the sticker uses and gets one.
  const filaments: Filament[] = [
    { id: 'w', name: 'White', color: '#F2F2F0', source: 'manual' },
    { id: 'r', name: 'Red', color: '#C0392B', source: 'manual' },
    { id: 'b', name: 'Blue', color: '#1F4FB5', source: 'manual' },
  ]
  const palette = buildFilamentMixPalette(filaments, 64)
  const accent = palette.findIndex(
    (m) => m.components.length === 2 && m.components.some((c) => c.filamentIndex === 0 && c.ratio === 0.5) && m.components.some((c) => c.filamentIndex === 2),
  )
  assert.ok(accent >= 0)
  const hexes: string[] = []
  for (let i = 0; i < 1980; i++) {
    const t = (i % 99) / 98
    const r = Math.round(0xc0 + (0xf2 - 0xc0) * t)
    const g = Math.round(0x39 + (0xf2 - 0x39) * t)
    const b = Math.round(0x2b + (0xf0 - 0x2b) * t)
    hexes.push(`#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`)
  }
  for (let i = 0; i < 20; i++) hexes.push(matchColorHex(palette[accent]!))
  const picked = selectMixIndicesForPixels(rgbaOf(hexes), palette, 5)
  assert.ok(picked.includes(accent), `accent mix kept: ${picked}`)
  assert.equal(picked.length, 5)
}

function testSwapPassReachesLocalBest() {
  // After the choice, no single swap of a chosen (non-pure) mix for an unused
  // one lowers the total error on an image with no accents.
  const filaments: Filament[] = [
    { id: 'w', name: 'White', color: '#F2F2F0', source: 'manual' },
    { id: 'r', name: 'Red', color: '#C0392B', source: 'manual' },
    { id: 'y', name: 'Yellow', color: '#F2C318', source: 'manual' },
  ]
  const palette = buildFilamentMixPalette(filaments, 64)
  const hexes: string[] = []
  for (let i = 0; i < 600; i++) {
    const t = i / 599
    // Red → yellow → white, the middle weighted twice.
    const u = t < 0.5 ? t * 2 : (t - 0.5) * 2
    const from = t < 0.5 ? [0xc0, 0x39, 0x2b] : [0xf2, 0xc3, 0x18]
    const to = t < 0.5 ? [0xf2, 0xc3, 0x18] : [0xf2, 0xf2, 0xf0]
    // On the 5-bit grid the choice bins by, so bins are exact.
    const c = from.map((v, k) => Math.round(v + (to[k]! - v) * u) & ~7)
    hexes.push(`#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`)
  }
  const px = rgbaOf(hexes)
  const picked = selectMixIndicesForPixels(px, palette, 6)
  const base = totalError(px, palette, picked)
  for (const s of picked) {
    if (palette[s]!.isPure) continue
    for (let c = 0; c < palette.length; c++) {
      if (picked.includes(c)) continue
      const trial = picked.map((i) => (i === s ? c : i))
      // Bins round pixels to 5 bits: allow that much slack.
      assert.ok(totalError(px, palette, trial) >= base - 1e-6, `swap ${s}→${c} would help`)
    }
  }
}

const tests: [string, () => void][] = [
  ['cappedPaletteKeepsBothDirectionsOfEachPair', testCappedPaletteKeepsBothDirectionsOfEachPair],
  ['greedySelectionCoversImageColors', testGreedySelectionCoversImageColors],
  ['smallAccentKeepsItsSlot', testSmallAccentKeepsItsSlot],
  ['swapPassReachesLocalBest', testSwapPassReachesLocalBest],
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
