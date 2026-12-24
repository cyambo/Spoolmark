import { materialFamily } from './materials'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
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
  rgbToHex,
  rgbToLab,
  selectMixIndicesForPixels,
  matchColorHex,
  matchDistance,
  nearestLabIndex,
  rgbToOklab,
  HUE_KEEP_GAP_START,
  transmissionThrough,
  matchDistancesLab,
} from './color'
import type { Filament } from '../types'
import { stickerMatchThicknessMm } from './stickerFrame'

function testEstimateTdDarkIsOpaque() {
  for (const hex of ['#000000', '#1A1A1A', '#2A2A2A']) {
    const td = estimateTd(hex)
    assert.ok(td <= 0.4, `${hex} should be near opaque, got ${td}`)
  }
}

function testEstimateTdRisesWithLightness() {
  const greys = ['#202020', '#606060', '#A0A0A0', '#D8D8D8'].map((h) => estimateTd(h))
  for (let i = 1; i < greys.length; i++) {
    assert.ok(greys[i] > greys[i - 1], `grays should transmit more as they lighten: ${greys.join(', ')}`)
  }
}

function testEstimateTdVividMoreTranslucentThanGrey() {
  // Same lightness (L* ≈ 54): pigmented colors let far more light through than grays.
  const red = estimateTd('#E0201C')
  const grey = estimateTd('#848484')
  assert.ok(red > grey * 2, `red ${red} vs gray ${grey}`)
}

function testEstimateTdBounded() {
  for (const hex of ['#000000', '#FFFFFF', '#FFFF00', '#00FFFF', '#FF00FF', 'nonsense']) {
    const td = estimateTd(hex)
    assert.ok(Number.isFinite(td) && td >= 0.15 && td <= 12, `${hex}: ${td}`)
  }
}

/** Against the FilamentColors swatches with a measured TD (the data it was fitted to). */
function testEstimateTdMatchesLibrary() {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../public/data/filamentcolors-swatches.json')
  const { swatches } = JSON.parse(fs.readFileSync(file, 'utf8')) as {
    swatches: { hex: string; td: number | null; filamentType: string }[]
  }
  const measured = swatches.filter((s) => s.td != null && s.td > 0 && s.td < 100)
  assert.ok(measured.length > 500, `expected the library's TD swatches, got ${measured.length}`)
  const ratio = (s: (typeof measured)[number]) => estimateTd(s.hex, s.filamentType) / s.td!
  const log2Err = measured.map((s) => Math.abs(Math.log2(ratio(s)))).sort((a, b) => a - b)
  const within2 = log2Err.filter((e) => e <= 1).length / measured.length
  const median = log2Err[log2Err.length >> 1]
  assert.ok(within2 >= 0.5, `within 2× for ${(within2 * 100).toFixed(0)}%`)
  assert.ok(median < 1, `median |log2 error| ${median.toFixed(2)}`)
  // Unbiased by material: PETG estimates aren't systematically too opaque.
  for (const family of ['PLA', 'PETG'] as const) {
    const ratios = measured
      .filter((s) => materialFamily(s.filamentType) === family)
      .map(ratio)
      .sort((a, b) => a - b)
    const mid = ratios[ratios.length >> 1]!
    assert.ok(mid > 0.85 && mid < 1.15, `${family} median estimate/real ${mid.toFixed(2)}`)
  }
}

function testEstimateTdByMaterial() {
  const hex = '#3070C0'
  assert.equal(estimateTd(hex, 'PLA'), estimateTd(hex))
  assert.ok(estimateTd(hex, 'PETG') > estimateTd(hex) * 1.3, 'PETG reads more translucent')
  assert.ok(estimateTd(hex, 'PETG-CF') === estimateTd(hex, 'PETG'), 'typed variants use their base material')
  assert.ok(estimateTd(hex, 'ABS') < estimateTd(hex) * 0.85, 'ABS reads more opaque')
  assert.equal(estimateTd(hex, 'TPU'), estimateTd(hex))
  assert.equal(estimateTd(hex, 'Silk PLA'), estimateTd(hex))
}

function testHexToRgbBadInput() {
  assert.deepEqual(hexToRgb('#1a2B3c'), { r: 0x1a, g: 0x2b, b: 0x3c })
  assert.deepEqual(hexToRgb('#abc'), { r: 0xaa, g: 0xbb, b: 0xcc })
  // Not a color: a usable gray instead of NaN channels ("#NANNANNAN").
  for (const bad of ['', '#', 'nope', '#12345g', 'rgb(1,2,3)']) {
    const rgb = hexToRgb(bad)
    assert.ok([rgb.r, rgb.g, rgb.b].every(Number.isFinite), `${bad} → ${JSON.stringify(rgb)}`)
    assert.equal(rgbToHex(rgb), '#CCCCCC')
  }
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

function testMatchThicknessUsesRaiseOrInset() {
  assert.equal(stickerMatchThicknessMm({ mode: 'raise', raiseMm: 0.8, insetMm: 0.3 }), 0.8)
  assert.equal(stickerMatchThicknessMm({ mode: 'inset', raiseMm: 0.8, insetMm: 0.3 }), 0.3)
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
  // Nothing more helps once every color is matched exactly: no wasted slots.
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
  // the gradient wants every free slot, but the blue is a distinct color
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

/** The Great Wave case: a dark-blue image, filaments with only a light cyan for blue. */
const WAVE_WHITE: Filament = { id: 'w', name: 'White', color: '#FFFFFF', td: 3.0, source: 'manual' }
const WAVE_FILAMENTS: Filament[] = [
  WAVE_WHITE,
  { id: 'm', name: 'Berry', color: '#9D3575', td: 3.1, source: 'manual' },
  { id: 'c', name: 'Cyan', color: '#30BBFF', td: 0.6, source: 'manual' },
  { id: 'y', name: 'Yellow', color: '#FFFF81', td: 4.4, source: 'manual' },
]
const WAVE_BLACK: Filament = { id: 'k', name: 'Black', color: '#1A1A1A', td: 0.5, source: 'manual' }

function wavePalette(filaments: Filament[]) {
  return buildFilamentMixPalette(filaments, 512, { objectFilament: WAVE_WHITE, thicknessMm: 0.45 })
}

function share(mix: ReturnType<typeof buildFilamentMixPalette>[number], filamentIndex: number) {
  return mix.components.find((c) => c.filamentIndex === filamentIndex)?.ratio ?? 0
}

/** Plain nearest by OKLab distance: how every color matched before hue keeping. */
function plainNearest(hex: string, palette: ReturnType<typeof buildFilamentMixPalette>) {
  let best = 0
  let bestD = Infinity
  palette.forEach((m, i) => {
    const d = matchDistance(hexToRgb(hex), hexToRgb(matchColorHex(m)))
    if (d < bestD) {
      bestD = d
      best = i
    }
  })
  return { index: best, dist: bestD }
}

function hueDeg(hex: string) {
  const { a, b } = rgbToOklab(hexToRgb(hex))
  return (Math.atan2(b, a) * 180) / Math.PI
}

function assertBlue(mix: ReturnType<typeof buildFilamentMixPalette>[number], target: string) {
  const what = `${target} → ${matchColorHex(mix)} (${mix.id})`
  // Cyan (2) leads, magenta (1) doesn't: a blue, not a purple.
  assert.ok(share(mix, 2) >= share(mix, 1), `should be a blue, not magenta-heavy: ${what}`)
  assert.ok(Math.abs(hueDeg(matchColorHex(mix)) - hueDeg(target)) < 10, `should keep the hue: ${what}`)
}

function testOutOfReachColoursKeepTheirHue() {
  const palette = wavePalette(WAVE_FILAMENTS)
  const labs = palette.map((m) => rgbToOklab(hexToRgb(matchColorHex(m))))
  const match = (hex: string) => palette[nearestLabIndex(rgbToOklab(hexToRgb(hex)), labs)]!
  // Plain distance kept the navy's lightness and gave up its hue: a dark purple.
  const before = palette[plainNearest('#30497B', palette).index]!
  assert.ok(share(before, 1) > 0.8, `plain match was magenta-heavy: ${before.id}`)
  assertBlue(match('#30497B'), '#30497B')
  assertBlue(match('#4172A9'), '#4172A9')
  // Within reach: the white/cyan mix, as before.
  const pale = match('#B3D7F1')
  assert.equal(pale.id, palette[plainNearest('#B3D7F1', palette).index]!.id)
  assert.ok(share(pale, 0) > 0 && share(pale, 2) > 0 && share(pale, 1) === 0, pale.id)
  // A wine red keeps the berry rather than drifting to a dusty pink.
  assert.equal(match('#7B3049').id, palette[1]!.id)
}

function testInReachMatchingUnchanged() {
  // With a Black spool the blues are within reach: exactly the old matches.
  const palette = wavePalette([...WAVE_FILAMENTS, WAVE_BLACK])
  const labs = palette.map((m) => rgbToOklab(hexToRgb(matchColorHex(m))))
  for (const hex of ['#30497B', '#4172A9', '#B3D7F1']) {
    const plain = plainNearest(hex, palette)
    assert.ok(plain.dist < HUE_KEEP_GAP_START, `${hex} should be in reach (${plain.dist})`)
    assert.equal(nearestLabIndex(rgbToOklab(hexToRgb(hex)), labs), plain.index, hex)
  }
  // And any color, with any filaments, whose best plain match is close.
  for (const pal of [palette, wavePalette(WAVE_FILAMENTS)]) {
    const palLabs = pal.map((m) => rgbToOklab(hexToRgb(matchColorHex(m))))
    for (let r = 0; r < 256; r += 17) {
      for (let g = 0; g < 256; g += 17) {
        for (let b = 0; b < 256; b += 17) {
          const hex = rgbToHex({ r, g, b })
          const plain = plainNearest(hex, pal)
          if (plain.dist >= HUE_KEEP_GAP_START) continue
          assert.equal(nearestLabIndex(rgbToOklab({ r, g, b }), palLabs), plain.index, hex)
        }
      }
    }
  }
}

function testMixChoiceKeepsHueOutOfReach() {
  // The mix choice must give the blues a slot, or cells can't match them.
  const palette = wavePalette(WAVE_FILAMENTS)
  const hexes: string[] = []
  for (let i = 0; i < 400; i++) hexes.push('#30497B')
  for (let i = 0; i < 300; i++) hexes.push('#4172A9')
  for (let i = 0; i < 300; i++) hexes.push('#B3D7F1')
  for (let i = 0; i < 200; i++) hexes.push('#F4EBD6')
  const picked = selectMixIndicesForPixels(rgbaOf(hexes), palette, 8).map((i) => palette[i]!)
  const labs = picked.map((m) => rgbToOklab(hexToRgb(matchColorHex(m))))
  for (const hex of ['#30497B', '#4172A9']) {
    assertBlue(picked[nearestLabIndex(rgbToOklab(hexToRgb(hex)), labs)]!, hex)
  }
}

function testGrayOptionsHaveNoHue() {
  // White and gray carry a few millionths of chroma from OKLab's rounding:
  // it must not count as a hue the target can clash with.
  const options = ['#000000', '#808080', '#FFFFFF'].map((h) => rgbToOklab(hexToRgb(h)))
  const neutral = options.map((o) => ({ L: o.L, a: 0, b: 0 }))
  for (const h of ['#0000FF', '#FF0000', '#00AAFF', '#2040C0', '#FFFF00']) {
    const target = rgbToOklab(hexToRgb(h))
    const got = matchDistancesLab(target, options)
    const want = matchDistancesLab(target, neutral)
    got.forEach((d, i) => assert.ok(Math.abs(d - want[i]!) < 0.001, `${h} option ${i}: ${d} vs ${want[i]}`))
  }
}

const tests: [string, () => void][] = [
  ['cappedPaletteKeepsBothDirectionsOfEachPair', testCappedPaletteKeepsBothDirectionsOfEachPair],
  ['greedySelectionCoversImageColors', testGreedySelectionCoversImageColors],
  ['estimateTdDarkIsOpaque', testEstimateTdDarkIsOpaque],
  ['estimateTdRisesWithLightness', testEstimateTdRisesWithLightness],
  ['estimateTdVividMoreTranslucentThanGrey', testEstimateTdVividMoreTranslucentThanGrey],
  ['estimateTdBounded', testEstimateTdBounded],
  ['estimateTdMatchesLibrary', testEstimateTdMatchesLibrary],
  ['estimateTdByMaterial', testEstimateTdByMaterial],
  ['hexToRgbBadInput', testHexToRgbBadInput],
  ['smallAccentKeepsItsSlot', testSmallAccentKeepsItsSlot],
  ['swapPassReachesLocalBest', testSwapPassReachesLocalBest],
  ['labRoundTripSanity', testLabRoundTripSanity],
  ['labDistancePreferPerceptual', testLabDistancePreferPerceptual],
  ['matchThicknessUsesRaiseOrInset', testMatchThicknessUsesRaiseOrInset],
  ['defaultShellLessTransmissiveThanOld02', testDefaultShellLessTransmissiveThanOld02],
  ['apparentWithAlpha', testApparentWithAlpha],
  ['transmissionUsesHueForgeHidingDistance', testTransmissionUsesHueForgeHidingDistance],
  ['mixesInLinearLight', testMixesInLinearLight],
  ['outOfReachColoursKeepTheirHue', testOutOfReachColoursKeepTheirHue],
  ['inReachMatchingUnchanged', testInReachMatchingUnchanged],
  ['mixChoiceKeepsHueOutOfReach', testMixChoiceKeepsHueOutOfReach],
  ['grayOptionsHaveNoHue', testGrayOptionsHaveNoHue],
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
