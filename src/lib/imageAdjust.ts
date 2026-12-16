/**
 * Image adjustments: Brightness, Contrast and Saturation, applied to a
 * sticker's image before anything reads its colours. They never change the
 * stored image (the sliders can always go back to 0) and never change alpha,
 * so which cells print stays the same; only the colours the match sees do.
 *
 * Every reader of a sticker's pixels goes through `adjustPixels` (the stack
 * resolve for the 3MF and the preview, the full-colour GLB and its view), so
 * the preview and every export see the same adjusted image.
 */
import type { ImageAdjust } from '../types'

/** Each adjustment runs from −ADJUST_MAX to +ADJUST_MAX; 0 leaves the image alone. */
export const ADJUST_MAX = 100

const clampAmount = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(-ADJUST_MAX, Math.min(ADJUST_MAX, Math.round(v))) : 0

/** A sticker's adjustments, each clamped and rounded; all 0 when none are set. */
export function stickerAdjust(sticker: { adjust?: ImageAdjust }): Required<ImageAdjust> {
  const a = sticker.adjust
  return {
    brightness: clampAmount(a?.brightness),
    contrast: clampAmount(a?.contrast),
    saturation: clampAmount(a?.saturation),
  }
}

/** True when the adjustments leave the image as it is. */
export function isNeutralAdjust(adjust: ImageAdjust | undefined): boolean {
  const a = stickerAdjust({ adjust })
  return a.brightness === 0 && a.contrast === 0 && a.saturation === 0
}

/**
 * The adjustments to store on a sticker: undefined when they are all 0, so a
 * sticker set back to neutral reads (and saves) the same as one never adjusted.
 */
export function normalizeAdjust(adjust: ImageAdjust | undefined): ImageAdjust | undefined {
  if (isNeutralAdjust(adjust)) return undefined
  const a = stickerAdjust({ adjust })
  const out: ImageAdjust = {}
  if (a.brightness) out.brightness = a.brightness
  if (a.contrast) out.contrast = a.contrast
  if (a.saturation) out.saturation = a.saturation
  return out
}

/** A short key for caches: '' when neutral. */
export function adjustKey(adjust: ImageAdjust | undefined): string {
  if (isNeutralAdjust(adjust)) return ''
  const a = stickerAdjust({ adjust })
  return `${a.brightness},${a.contrast},${a.saturation}`
}

/**
 * Brightness then contrast, as one table over 0…255. Brightness shifts every
 * channel by up to half the range. Contrast stretches about mid-grey: −100
 * flattens to grey, +100 triples the spread.
 */
function toneTable(brightness: number, contrast: number): Uint8ClampedArray {
  const shift = (brightness / ADJUST_MAX) * 128
  const c = contrast / ADJUST_MAX
  const factor = c >= 0 ? 1 + 2 * c : 1 + c
  const table = new Uint8ClampedArray(256)
  for (let v = 0; v < 256; v++) table[v] = Math.round((v + shift - 128) * factor + 128)
  return table
}

/**
 * Adjust RGBA pixels in place (alpha untouched). Saturation moves each pixel
 * away from (or toward) its own grey: −100 is greyscale, +100 doubles the
 * colourfulness.
 */
export function adjustPixels(data: Uint8ClampedArray, adjust: ImageAdjust | undefined): Uint8ClampedArray {
  if (isNeutralAdjust(adjust)) return data
  const { brightness, contrast, saturation } = stickerAdjust({ adjust })
  const table = toneTable(brightness, contrast)
  const sat = 1 + saturation / ADJUST_MAX
  for (let i = 0; i < data.length; i += 4) {
    let r = table[data[i]!]!
    let g = table[data[i + 1]!]!
    let b = table[data[i + 2]!]!
    if (sat !== 1) {
      const grey = 0.2126 * r + 0.7152 * g + 0.0722 * b
      r = grey + (r - grey) * sat
      g = grey + (g - grey) * sat
      b = grey + (b - grey) * sat
    }
    data[i] = r
    data[i + 1] = g
    data[i + 2] = b
  }
  return data
}
