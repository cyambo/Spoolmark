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
