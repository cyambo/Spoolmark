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

export function nearestColorIndex(target: Rgb, palette: Rgb[]): number {
  let best = 0
  let bestDist = Infinity
  for (let i = 0; i < palette.length; i++) {
    const d = colorDistance(target, palette[i])
    if (d < bestDist) {
      bestDist = d
      best = i
    }
  }
  return best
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

/**
 * Build printable colors from physical filaments: pures first, then 2-way and
 * 3-way mixes, capped at `maxColors` (typically 32).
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
    const normalized = components.map((c, i) => ({
      ...c,
      ratio: normalizeRatios(components.map((x) => x.ratio))[i],
    }))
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

  const twoWayRatios: [number, number][] = [
    [0.75, 0.25],
    [0.5, 0.5],
    [0.25, 0.75],
    [0.875, 0.125],
    [0.625, 0.375],
    [0.375, 0.625],
    [0.125, 0.875],
  ]

  for (const [a, b] of twoWayRatios) {
    for (let i = 0; i < filaments.length; i++) {
      for (let j = i + 1; j < filaments.length; j++) {
        push([
          { filamentIndex: i, ratio: a },
          { filamentIndex: j, ratio: b },
        ])
        if (out.length >= maxColors) return out
      }
    }
  }

  for (let i = 0; i < filaments.length; i++) {
    for (let j = i + 1; j < filaments.length; j++) {
      for (let k = j + 1; k < filaments.length; k++) {
        push([
          { filamentIndex: i, ratio: 1 / 3 },
          { filamentIndex: j, ratio: 1 / 3 },
          { filamentIndex: k, ratio: 1 / 3 },
        ])
        if (out.length >= maxColors) return out
        push([
          { filamentIndex: i, ratio: 0.5 },
          { filamentIndex: j, ratio: 0.25 },
          { filamentIndex: k, ratio: 0.25 },
        ])
        if (out.length >= maxColors) return out
      }
    }
  }

  return out
}

/**
 * Choose `maxColors` mixes from the full palette, preferring ones that best
 * cover the image (frequency after nearest-match against apparent colors),
 * always keeping pure filaments when possible.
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

  const pures = palette.filter((m) => m.isPure)
  const pureCount = Math.min(pures.length, n)

  if (n <= pureCount) return pures.slice(0, n)

  const img = await loadImage(imageDataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = sampleSize
  canvas.height = sampleSize
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return palette.slice(0, n)
  ctx.drawImage(img, 0, 0, sampleSize, sampleSize)
  const { data } = ctx.getImageData(0, 0, sampleSize, sampleSize)

  const rgbPalette = palette.map((m) => hexToRgb(matchColorHex(m)))
  const counts = new Array(palette.length).fill(0)

  for (let i = 0; i < sampleSize * sampleSize; i++) {
    const o = i * 4
    if (data[o + 3] < 24) continue
    const idx = nearestColorIndex({ r: data[o], g: data[o + 1], b: data[o + 2] }, rgbPalette)
    counts[idx]++
  }

  const selected = new Set<number>()
  for (let i = 0; i < palette.length && selected.size < pureCount; i++) {
    if (palette[i].isPure) selected.add(i)
  }

  const ranked = counts
    .map((count, index) => ({ count, index }))
    .filter((x) => !selected.has(x.index))
    .sort((a, b) => b.count - a.count)

  for (const { index } of ranked) {
    if (selected.size >= n) break
    selected.add(index)
  }

  for (let i = 0; i < palette.length && selected.size < n; i++) {
    selected.add(i)
  }

  return [...selected].sort((a, b) => a - b).map((i) => palette[i])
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
  const counts = new Array(palette.length).fill(0)
  const raw = new Int16Array(gridW * gridH)

  for (let i = 0; i < raw.length; i++) {
    const o = i * 4
    const a = data[o + 3]
    if (a < 24) {
      raw[i] = -1
      continue
    }
    const rgb = { r: data[o], g: data[o + 1], b: data[o + 2] }
    const idx = nearestColorIndex(rgb, palette)
    raw[i] = idx
    counts[idx]++
  }

  if (palette.length <= maxColors) return raw

  const ranked = counts
    .map((count, index) => ({ count, index }))
    .sort((a, b) => b.count - a.count)
    .slice(0, maxColors)
    .map((x) => x.index)

  const allowed = new Set(ranked)
  const reducedPalette = ranked.map((i) => palette[i])

  for (let i = 0; i < raw.length; i++) {
    if (raw[i] < 0) continue
    if (allowed.has(raw[i])) {
      raw[i] = ranked.indexOf(raw[i])
      continue
    }
    const o = i * 4
    const rgb = { r: data[o], g: data[o + 1], b: data[o + 2] }
    raw[i] = nearestColorIndex(rgb, reducedPalette)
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

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 24) continue
    const idx = nearestColorIndex({ r: data[i], g: data[i + 1], b: data[i + 2] }, palette)
    const c = palette[idx]
    data[i] = c.r
    data[i + 1] = c.g
    data[i + 2] = c.b
  }

  ctx.putImageData(imageData, 0, 0)
  return canvas.toDataURL('image/png')
}
