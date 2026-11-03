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

export function srgbToLinear(channel: number): number {
  const x = channel / 255
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
}

export function linearToSrgb(channel: number): number {
  const x = Math.max(0, channel)
  const s = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055
  return Math.max(0, Math.min(255, s * 255))
}

export function rgbToLinear(rgb: Rgb): Rgb {
  return { r: srgbToLinear(rgb.r), g: srgbToLinear(rgb.g), b: srgbToLinear(rgb.b) }
}

export function linearToRgb(rgb: Rgb): Rgb {
  return { r: linearToSrgb(rgb.r), g: linearToSrgb(rgb.g), b: linearToSrgb(rgb.b) }
}

function linearToXyz({ r, g, b }: Rgb) {
  return {
    x: r * 0.4124564 + g * 0.3575761 + b * 0.1804375,
    y: r * 0.2126729 + g * 0.7151522 + b * 0.072175,
    z: r * 0.0193339 + g * 0.119192 + b * 0.9503041,
  }
}

function labPivot(t: number) {
  return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116
}

export function rgbToLab(rgb: Rgb): { l: number; a: number; b: number } {
  const { x, y, z } = linearToXyz(rgbToLinear(rgb))
  const fx = labPivot(x / 0.95047)
  const fy = labPivot(y)
  const fz = labPivot(z / 1.08883)
  return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) }
}

/** CIE76 Lab distance — closer to HueForge perceptual matching than raw RGB. */
export function colorDistance(a: Rgb, b: Rgb): number {
  const la = rgbToLab(a)
  const lb = rgbToLab(b)
  const dl = la.l - lb.l
  const da = la.a - lb.a
  const db = la.b - lb.b
  return Math.sqrt(dl * dl + da * da + db * db)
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

/**
 * Sample a sticker into a grid of palette indices.
 * Transparent / near-white-alpha pixels become -1 (skip).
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

  // Remap reduced indices back to original palette indices
  const remapped = new Int16Array(raw.length)
  for (let i = 0; i < raw.length; i++) {
    remapped[i] = raw[i] < 0 ? -1 : ranked[raw[i]]
  }
  return remapped
}
