import type { Filament, FilamentMix } from '../types'

export interface Rgb {
  r: number
  g: number
  b: number
}

export function hexToRgb(hex: string): Rgb {
  const h = hex.replace('#', '').trim()
  const full =
    h.length === 3
      ? h
          .split('')
          .map((c) => c + c)
          .join('')
      : h.padStart(6, '0').slice(0, 6)
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  }
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)))
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  )
}

/** sRGB 0–255 → CIE Lab (D65). Used for perceptual nearest-color matching. */
export function rgbToLab({ r, g, b }: Rgb): { L: number; a: number; b: number } {
  const R = srgbToLinear(r)
  const G = srgbToLinear(g)
  const B = srgbToLinear(b)
  // sRGB to XYZ (D65)
  let x = R * 0.4124564 + G * 0.3575761 + B * 0.1804375
  let y = R * 0.2126729 + G * 0.7151522 + B * 0.072175
  let z = R * 0.0193339 + G * 0.119192 + B * 0.9503041
  x /= 0.95047
  y /= 1
  z /= 1.08883
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const fx = f(x)
  const fy = f(y)
  const fz = f(z)
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) }
}

/** CIE76 ΔE in Lab — more perceptual than weighted sRGB for posterize matching. */
export function colorDistance(a: Rgb, b: Rgb): number {
  const A = rgbToLab(a)
  const B = rgbToLab(b)
  const dL = A.L - B.L
  const da = A.a - B.a
  const db = A.b - B.b
  return Math.sqrt(dL * dL + da * da + db * db)
}

type Lab = { L: number; a: number; b: number }

function labDistSq(A: Lab, B: Lab): number {
  const dL = A.L - B.L
  const da = A.a - B.a
  const db = A.b - B.b
  return dL * dL + da * da + db * db
}

/** Nearest palette entry to a colour, with the palette already in Lab. */
export function nearestLabIndex(target: Lab, paletteLab: Lab[]): number {
  let best = 0
  let bestDist = Infinity
  for (let i = 0; i < paletteLab.length; i++) {
    const d = labDistSq(target, paletteLab[i])
    if (d < bestDist) {
      bestDist = d
      best = i
    }
  }
  return best
}

export function nearestColorIndex(target: Rgb, palette: Rgb[]): number {
  return nearestLabIndex(rgbToLab(target), palette.map(rgbToLab))
}

export async function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Failed to load sticker image'))
    img.src = dataUrl
  })
}

/** sRGB channel 0–255 → linear light 0–1. */
export function srgbToLinear(c: number): number {
  const x = c / 255
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)
}

/** Linear light 0–1 → sRGB channel 0–255. */
export function linearToSrgb(v: number): number {
  const x = Math.max(0, Math.min(1, v))
  const s = x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055
  return s * 255
}

/**
 * Weighted mix of colours in linear light. Averaging gamma-encoded sRGB makes
 * blends too dark (50/50 red + green → #808000 instead of #BCBC00); light from
 * interleaved layers adds linearly.
 */
function mixRgb(components: { rgb: Rgb; ratio: number }[]): Rgb {
  let r = 0
  let g = 0
  let b = 0
  let sum = 0
  for (const c of components) {
    r += srgbToLinear(c.rgb.r) * c.ratio
    g += srgbToLinear(c.rgb.g) * c.ratio
    b += srgbToLinear(c.rgb.b) * c.ratio
    sum += c.ratio
  }
  if (sum <= 0) return { r: 0, g: 0, b: 0 }
  return { r: linearToSrgb(r / sum), g: linearToSrgb(g / sum), b: linearToSrgb(b / sum) }
}

/** Interpolate a → b in linear light (t = 0 → a, t = 1 → b). */
function lerpRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const u = Math.max(0, Math.min(1, t))
  const ch = (x: number, y: number) =>
    linearToSrgb(srgbToLinear(x) * (1 - u) + srgbToLinear(y) * u)
  return { r: ch(a.r, b.r), g: ch(a.g, b.g), b: ch(a.b, b.b) }
}

function normalizeRatios(ratios: number[]): number[] {
  const sum = ratios.reduce((a, b) => a + b, 0)
  if (sum <= 0) return ratios.map(() => 0)
  const out = ratios.map((r) => Math.round((r / sum) * 10000) / 10000)
  const drift = 1 - out.reduce((a, b) => a + b, 0)
  out[out.length - 1] = Math.round((out[out.length - 1] + drift) * 10000) / 10000
  return out
}

/**
 * Estimate TD (mm) when unscanned. Typical TD-1S range is roughly 0.2–8+.
 * Near-black / dark-neutral filaments are treated as opaque (TD-1 often ~0.3–0.5);
 * bright pastels transmit more. Prefer a real TD-1 reading when available.
 */
export function estimateTd(colorHex: string): number {
  const { r, g, b } = hexToRgb(colorHex)
  const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
  const max = Math.max(r, g, b) / 255
  const min = Math.min(r, g, b) / 255
  const sat = max === 0 ? 0 : (max - min) / max

  // Pure / near-black: old formula gave ~1.15 because (1-sat) fires when sat=0.
  if (max <= 0.06) return 0.35
  // Dark neutrals (charcoal / printer blacks) stay opaque — TD-1 often ~0.3–0.6.
  if (max <= 0.22 && sat <= 0.2) return Math.max(0.3, 0.28 + max * 1.2)

  // Scale the desaturation boost by luma so mid grays don't inflate TD the way
  // light pastels should.
  const td = 0.3 + luma * 4.8 + (1 - sat) * 0.9 * luma
  return Math.max(0.25, Math.min(6, td))
}

export function filamentTd(filament: Filament): number {
  return filament.td != null && Number.isFinite(filament.td) && filament.td > 0
    ? filament.td
    : estimateTd(filament.color)
}

/**
 * TD (HueForge / TD-1S) is measured backlit, with light passing through the
 * filament once. Viewed front-lit, light crosses the layer twice and reads
 * against reflection, so the thickness that hides the base is roughly TD / 10.
 * Tune this if test prints show more or less show-through than the preview.
 */
export const TD_TO_HIDING_DISTANCE = 0.1

/** Front-lit hiding distance (mm) for a TD in mm: 10% of the base shows at this thickness. */
export function hidingDistanceMm(tdMm: number): number {
  return Math.max(0.001, tdMm * TD_TO_HIDING_DISTANCE)
}

/**
 * Fraction of the base colour that shows through `thicknessMm` of a filament
 * with transmission distance `tdMm`, viewed front-lit.
 * Beer-Lambert in base 10 over the hiding distance: T = 10^(−t / (TD × 0.1)).
 */
export function transmissionThrough(tdMm: number, thicknessMm: number): number {
  const hd = hidingDistanceMm(Math.max(0.01, tdMm))
  const t = Math.max(0, thicknessMm)
  return Math.pow(10, -t / hd)
}

/**
 * Apparent RGB of a top color sitting over a base, given top-layer TD + thickness.
 * transmit→1 means the base shows through fully; 0 means fully opaque top.
 */
export function apparentOverBase(
  topHex: string,
  baseHex: string,
  topTdMm: number,
  thicknessMm: number,
): string {
  const transmit = transmissionThrough(topTdMm, thicknessMm)
  return rgbToHex(lerpRgb(hexToRgb(topHex), hexToRgb(baseHex), transmit))
}

/**
 * Apparent color of a top layer with coverage alpha (0–255) over a base.
 * alpha=255 → same as apparentOverBase; alpha=0 → pure base.
 * Model: coverage * lerp(top, base, transmit) + (1 − coverage) * base.
 */
export function apparentOverBaseWithAlpha(
  topHex: string,
  baseHex: string,
  topTdMm: number,
  thicknessMm: number,
  alpha: number,
): string {
  const coverage = Math.max(0, Math.min(1, alpha / 255))
  if (coverage <= 0) return baseHex
  const over = apparentOverBase(topHex, baseHex, topTdMm, thicknessMm)
  if (coverage >= 1) return over
  return rgbToHex(lerpRgb(hexToRgb(baseHex), hexToRgb(over), coverage))
}

/** An opaque colour laid over a base with coverage alpha (0–255), in linear light. */
export function coverOver(topHex: string, baseHex: string, alpha: number): string {
  return rgbToHex(lerpRgb(hexToRgb(baseHex), hexToRgb(topHex), Math.max(0, Math.min(1, alpha / 255))))
}

/** Harmonic-mean TD for a mix (optical depths add). */
export function mixEffectiveTd(
  components: { filamentIndex: number; ratio: number }[],
  filaments: Filament[],
): number {
  let optical = 0
  for (const c of components) {
    const f = filaments[c.filamentIndex]
    if (!f) continue
    optical += c.ratio / filamentTd(f)
  }
  if (optical <= 0) return 1
  return 1 / optical
}

export function matchColorHex(mix: FilamentMix): string {
  return mix.apparentColor || mix.color
}

/** Print settings that limit which blend ratios a thin shell can show. */
export type MixPrintSettings = {
  /** Slicer layer height (mm). */
  layerHeightMm: number
  /** Slicer splits each layer into two passes ("Mixed color sublayer"). */
  sublayers: boolean
  /** False when mixes print as solid colours (PrusaSlicer): no layer limit. */
  layerLimited: boolean
}

export const DEFAULT_LAYER_HEIGHT_MM = 0.2

/**
 * Layer counts at or above this print every ratio in the palette within
 * tolerance (tested), so they are all treated alike.
 */
export const UNLIMITED_LAYERS = 8

/** Largest error allowed between a mix's ratio and what its layers give (75/25 in 3 layers passes; 62.5/37.5 in 2 does not). */
const RATIO_TOLERANCE = 0.1

/**
 * Blend layers (or sub-layers) a shell of `thicknessMm` crosses where the
 * surface normal has build-axis component `normalZ`. Slicer mixes give each
 * filament a share of layers, so a flat top only `thickness / layerHeight`
 * layers deep can't show fine ratios; on a wall the shell spans many layers.
 */
export function blendLayersAt(
  thicknessMm: number,
  normalZ: number,
  print: MixPrintSettings,
): number {
  if (!print.layerLimited) return UNLIMITED_LAYERS
  const h = Math.max(0.01, print.layerHeightMm)
  const vertical = thicknessMm / Math.max(Math.abs(normalZ), 1e-3)
  const layers = Math.max(1, Math.floor(vertical / h + 1e-6)) * (print.sublayers ? 2 : 1)
  return Math.min(UNLIMITED_LAYERS, layers)
}

/**
 * Whether `layers` layers can be shared out close to the mix's ratios
 * (largest-remainder rounding, every filament at least one layer).
 */
export function mixPrintableInLayers(
  components: { ratio: number }[],
  layers: number,
): boolean {
  if (components.length <= 1) return true
  if (layers < components.length) return false
  const exact = components.map((c) => c.ratio * layers)
  const alloc = exact.map(Math.floor)
  let left = layers - alloc.reduce((a, b) => a + b, 0)
  const order = exact.map((e, i) => ({ i, r: e - Math.floor(e) })).sort((a, b) => b.r - a.r)
  for (const { i } of order) {
    if (left <= 0) break
    alloc[i]++
    left--
  }
  return alloc.every((n, i) => n >= 1 && Math.abs(n / layers - components[i].ratio) <= RATIO_TOLERANCE)
}

/**
 * Candidate pool size for choosing a sticker's mixes. Larger than the 32 slots
 * a sticker can use: the image decides which of these are worth a slot.
 */
export const MIX_CANDIDATE_LIMIT = 512

/**
 * Build printable colors from physical filaments: pures first, then 2-way and
 * 3-way mixes (coarse ratios first), capped at `maxColors`.
 *
 * When `objectFilament` is set, `apparentColor` is the recipe color as it would
 * look printed over that object filament at `thicknessMm` (TD-aware).
 */
export function buildFilamentMixPalette(
  filaments: Filament[],
  maxColors = 32,
  options?: {
    objectFilament?: Filament | null
    thicknessMm?: number
  },
): FilamentMix[] {
  if (filaments.length === 0) return []

  const objectFilament = options?.objectFilament ?? null
  const thicknessMm = options?.thicknessMm ?? 0.4
  const baseHex = objectFilament?.color ?? null

  const rgbs = filaments.map((f) => hexToRgb(f.color))
  const out: FilamentMix[] = []
  const seen = new Set<string>()

  const push = (components: { filamentIndex: number; ratio: number }[]) => {
    if (out.length >= maxColors) return
    const ratios = normalizeRatios(components.map((x) => x.ratio))
    const normalized = components.map((c, i) => ({ ...c, ratio: ratios[i] }))
    const key = normalized
      .map((c) => `${c.filamentIndex}:${c.ratio.toFixed(4)}`)
      .sort()
      .join('|')
    if (seen.has(key)) return
    seen.add(key)
    const color = rgbToHex(
      mixRgb(normalized.map((c) => ({ rgb: rgbs[c.filamentIndex], ratio: c.ratio }))),
    )

    let apparentColor = color
    if (baseHex) {
      // Pure object filament on itself → solid object color
      if (
        normalized.length === 1 &&
        objectFilament &&
        filaments[normalized[0].filamentIndex]?.id === objectFilament.id
      ) {
        apparentColor = objectFilament.color
      } else {
        const td = mixEffectiveTd(normalized, filaments)
        apparentColor = apparentOverBase(color, baseHex, td, thicknessMm)
      }
    }

    out.push({
      id: key,
      color,
      apparentColor,
      components: normalized,
      isPure: normalized.length === 1,
    })
  }

  for (let i = 0; i < filaments.length; i++) {
    push([{ filamentIndex: i, ratio: 1 }])
  }

  // Coarse blends first, for every pair (and both directions) before finer
  // ones, so the cap never keeps only the "mostly i" side of each pair. Fine
  // ratios come last: they need many layers, which a thin shell doesn't have.
  const pair = (a: number, b: number) => {
    for (let i = 0; i < filaments.length; i++) {
      for (let j = i + 1; j < filaments.length; j++) {
        push([
          { filamentIndex: i, ratio: a },
          { filamentIndex: j, ratio: b },
        ])
      }
    }
  }
  const triple = (ra: number, rb: number, rc: number) => {
    for (let i = 0; i < filaments.length; i++) {
      for (let j = i + 1; j < filaments.length; j++) {
        for (let k = j + 1; k < filaments.length; k++) {
          push([
            { filamentIndex: i, ratio: ra },
            { filamentIndex: j, ratio: rb },
            { filamentIndex: k, ratio: rc },
          ])
        }
      }
    }
  }

  pair(0.5, 0.5)
  pair(0.75, 0.25)
  pair(0.25, 0.75)
  triple(1 / 3, 1 / 3, 1 / 3)
  pair(0.625, 0.375)
  pair(0.375, 0.625)
  triple(0.5, 0.25, 0.25)
  triple(0.25, 0.5, 0.25)
  triple(0.25, 0.25, 0.5)
  pair(0.875, 0.125)
  pair(0.125, 0.875)

  return out
}

/**
 * Choose `maxColors` mixes from the palette for an image: every pure filament
 * (they're physical slots anyway), then greedily the mix that most lowers the
 * image's total colour error (ΔE to its nearest chosen colour, matched on
 * apparent colours). Picking by "most frequent nearest match" instead wasted
 * slots on near-duplicates of colours already covered.
 */
export async function selectMixesForImage(
  imageDataUrl: string,
  palette: FilamentMix[],
  maxColors: number,
  sampleSize = 64,
): Promise<FilamentMix[]> {
  if (palette.length === 0) return []
  const n = Math.max(1, Math.min(maxColors, palette.length))
  if (n >= palette.length) return palette

  const pureIdx = palette.flatMap((m, i) => (m.isPure ? [i] : []))
  if (n <= pureIdx.length) return pureIdx.slice(0, n).map((i) => palette[i])

  const img = await loadImage(imageDataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = sampleSize
  canvas.height = sampleSize
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return palette.slice(0, n)
  ctx.drawImage(img, 0, 0, sampleSize, sampleSize)
  const { data } = ctx.getImageData(0, 0, sampleSize, sampleSize)
  const picked = selectMixIndicesForPixels(data, palette, n)
  return picked.map((i) => palette[i])
}

/**
 * Greedy mix choice for RGBA pixels (pure, testable core of
 * selectMixesForImage). Returns palette indices in palette order.
 */
export function selectMixIndicesForPixels(
  rgba: ArrayLike<number>,
  palette: FilamentMix[],
  n: number,
  /** Per pixel: blend layers available there (see blendLayersAt). Omit = no limit. */
  layers?: ArrayLike<number>,
): number[] {
  const selected = new Set<number>()
  palette.forEach((m, i) => {
    if (m.isPure && selected.size < n) selected.add(i)
  })
  if (selected.size >= n || selected.size >= palette.length) return [...selected].sort((a, b) => a - b)

  // Histogram of opaque pixels on a 5-bit grid (and layer count) keeps the work small.
  const hist = new Map<number, { rgb: Rgb; layers: number; count: number }>()
  for (let o = 0; o + 3 < rgba.length; o += 4) {
    if (rgba[o + 3] < 24) continue
    const L = layers ? Math.max(1, Math.min(UNLIMITED_LAYERS, Math.round(layers[o / 4]))) : UNLIMITED_LAYERS
    const key = (((rgba[o] >> 3) << 10) | ((rgba[o + 1] >> 3) << 5) | (rgba[o + 2] >> 3)) * 16 + L
    const h = hist.get(key)
    if (h) h.count++
    else hist.set(key, { rgb: { r: rgba[o], g: rgba[o + 1], b: rgba[o + 2] }, layers: L, count: 1 })
  }
  const bins = [...hist.values()]
  const binLab = bins.map((b) => rgbToLab(b.rgb))
  const palLab = palette.map((m) => rgbToLab(hexToRgb(matchColorHex(m))))
  // printable[L][pi]: can mix pi print where only L blend layers exist?
  const printable = Array.from({ length: UNLIMITED_LAYERS + 1 }, (_, L) =>
    palette.map((m) => mixPrintableInLayers(m.components, Math.max(1, L))),
  )

  const dist = (bi: number, pi: number) =>
    printable[bins[bi].layers][pi] ? Math.sqrt(labDistSq(binLab[bi], palLab[pi])) : Infinity
  const best = bins.map((_, bi) => {
    let d = Infinity
    for (const pi of selected) d = Math.min(d, dist(bi, pi))
    return d
  })

  while (selected.size < n) {
    let bestGain = 0
    let bestIdx = -1
    for (let pi = 0; pi < palette.length; pi++) {
      if (selected.has(pi)) continue
      let gain = 0
      for (let bi = 0; bi < bins.length; bi++) {
        const d = dist(bi, pi)
        if (d < best[bi]) gain += (best[bi] - d) * bins[bi].count
      }
      if (gain > bestGain) {
        bestGain = gain
        bestIdx = pi
      }
    }
    // Nothing left improves the match: don't spend slots on unused mixes.
    if (bestIdx < 0) break
    selected.add(bestIdx)
    for (let bi = 0; bi < bins.length; bi++) best[bi] = Math.min(best[bi], dist(bi, bestIdx))
  }

  return [...selected].sort((a, b) => a - b)
}

/**
 * Sample a sticker into a grid of palette indices.
 * Transparent pixels become -1 (skip).
 */
export async function quantizeStickerToPalette(
  imageDataUrl: string,
  paletteHex: string[],
  gridW: number,
  gridH: number,
  maxColors: number,
): Promise<Int16Array> {
  const img = await loadImage(imageDataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = gridW
  canvas.height = gridH
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(img, 0, 0, gridW, gridH)
  const { data } = ctx.getImageData(0, 0, gridW, gridH)

  const palette = paletteHex.map(hexToRgb)
  const paletteLab = palette.map(rgbToLab)
  const counts = new Array(palette.length).fill(0)
  const raw = new Int16Array(gridW * gridH)

  for (let i = 0; i < raw.length; i++) {
    const o = i * 4
    const a = data[o + 3]
    if (a < 24) {
      raw[i] = -1
      continue
    }
    const idx = nearestLabIndex(rgbToLab({ r: data[o], g: data[o + 1], b: data[o + 2] }), paletteLab)
    raw[i] = idx
    counts[idx]++
  }

  if (palette.length <= maxColors) return raw

  const ranked = counts
    .map((count, index) => ({ count, index }))
    .sort((a, b) => b.count - a.count)
    .slice(0, maxColors)
    .map((x) => x.index)

  const rankOf = new Map(ranked.map((p, r) => [p, r]))
  const reducedLab = ranked.map((i) => paletteLab[i])

  for (let i = 0; i < raw.length; i++) {
    if (raw[i] < 0) continue
    const r = rankOf.get(raw[i])
    if (r != null) {
      raw[i] = r
      continue
    }
    const o = i * 4
    raw[i] = nearestLabIndex(rgbToLab({ r: data[o], g: data[o + 1], b: data[o + 2] }), reducedLab)
  }

  const remapped = new Int16Array(raw.length)
  for (let i = 0; i < raw.length; i++) {
    remapped[i] = raw[i] < 0 ? -1 : ranked[raw[i]]
  }
  return remapped
}

/** Posterize an image onto a mix palette; returns a PNG data URL (apparent colors). */
export async function posterizeImageToMixes(
  imageDataUrl: string,
  mixes: FilamentMix[],
): Promise<string> {
  const img = await loadImage(imageDataUrl)
  const w = img.naturalWidth || img.width
  const h = img.naturalHeight || img.height
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(img, 0, 0)
  const imageData = ctx.getImageData(0, 0, w, h)
  const { data } = imageData
  const palette = mixes.map((m) => hexToRgb(matchColorHex(m)))
  const paletteLab = palette.map(rgbToLab)

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 24) continue
    const idx = nearestLabIndex(rgbToLab({ r: data[i], g: data[i + 1], b: data[i + 2] }), paletteLab)
    const c = palette[idx]
    data[i] = c.r
    data[i + 1] = c.g
    data[i + 2] = c.b
  }

  ctx.putImageData(imageData, 0, 0)
  return canvas.toDataURL('image/png')
}
