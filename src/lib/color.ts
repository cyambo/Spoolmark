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

/** Relative luminance-friendly distance in linear-ish RGB space. */
export function colorDistance(a: Rgb, b: Rgb): number {
  const dr = a.r - b.r
  const dg = a.g - b.g
  const db = a.b - b.b
  return Math.sqrt(2 * dr * dr + 4 * dg * dg + 3 * db * db)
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

function mixRgb(components: { rgb: Rgb; ratio: number }[]): Rgb {
  let r = 0
  let g = 0
  let b = 0
  let sum = 0
  for (const c of components) {
    r += c.rgb.r * c.ratio
    g += c.rgb.g * c.ratio
    b += c.rgb.b * c.ratio
    sum += c.ratio
  }
  if (sum <= 0) return { r: 0, g: 0, b: 0 }
  return { r: r / sum, g: g / sum, b: b / sum }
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
 * Build printable colors from physical filaments: pures first, then 2-way and
 * 3-way mixes, capped at `maxColors` (typically 32).
 */
export function buildFilamentMixPalette(
  filaments: Filament[],
  maxColors = 32,
): FilamentMix[] {
  if (filaments.length === 0) return []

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
    out.push({
      id: key,
      color,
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
 * cover the image (frequency after nearest-match against the full palette),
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

  const rgbPalette = palette.map((m) => hexToRgb(m.color))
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

  // Fill if image was empty / sparse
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

/** Posterize an image onto a mix palette; returns a PNG data URL. */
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
  const palette = mixes.map((m) => hexToRgb(m.color))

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
