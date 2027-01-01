/** Draws pattern stickers' pictures (see patterns.ts), and redraws resized ones. */
import type { Sticker, StickerPattern } from '../types'
import { loadImage } from './color'
import { patternPixels, type TilePixels } from './patterns'

/** Longest side a picture that repeats is read at. */
const TILE_PIXELS = 512

const tiles = new Map<string, TilePixels>()

/** Read a repeating picture's pixels, so patterns using it can be drawn at once. */
export async function loadTile(dataUrl: string): Promise<void> {
  if (tiles.has(dataUrl)) return
  const img = await loadImage(dataUrl)
  const w = img.naturalWidth || img.width
  const h = img.naturalHeight || img.height
  const scale = Math.min(1, TILE_PIXELS / Math.max(w, h, 1))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  tiles.set(dataUrl, ctx.getImageData(0, 0, canvas.width, canvas.height))
}

/** The pattern as a PNG data URL, or null while its picture hasn't been read. */
export function renderPattern(pattern: StickerPattern, widthMm: number, heightMm: number): string | null {
  const tile = pattern.tileDataUrl ? tiles.get(pattern.tileDataUrl) : undefined
  if (pattern.kind === 'image' && !tile) return null
  const { data, width, height } = patternPixels(pattern, widthMm, heightMm, tile)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0)
  return canvas.toDataURL('image/png')
}

/**
 * Pattern stickers that are new, resized or changed, drawn again at their
 * size. Done as the edit is made, so one undo step holds both.
 */
export function redrawPatterns(prev: readonly Sticker[], next: Sticker[]): Sticker[] {
  const before = new Map(prev.map((s) => [s.id, s]))
  return next.map((s) => {
    if (!s.pattern) return s
    const was = before.get(s.id)
    if (was && was.pattern === s.pattern && was.width === s.width && was.height === s.height) return s
    const imageDataUrl = renderPattern(s.pattern, s.width, s.height)
    return imageDataUrl ? { ...s, imageDataUrl } : s
  })
}
