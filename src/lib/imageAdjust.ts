/**
 * Image adjustments: the classic photo sliders (Exposure, Brightness,
 * Highlights, Shadows, Contrast, Black point, Saturation, Vibrance, Warmth,
 * Tint and Fade), applied to a sticker's image before anything reads its
 * colors. They never change the stored image (the sliders can always go back
 * to 0) and never change alpha, so which cells print stays the same; only the
 * colors the match sees do.
 *
 * Every reader of a sticker's pixels goes through `adjustPixels` (the stack
 * resolve for the 3MF and the preview, the full-color GLB and its view), so
 * the preview and every export see the same adjusted image.
 */
import type { ImageAdjust } from '../types'

/** Each adjustment runs up to ADJUST_MAX (from −ADJUST_MAX, or 0 for Fade); 0 leaves the image alone. */
export const ADJUST_MAX = 100

/**
 * The sliders, in the order the Edit image dialog shows them, by its tabs:
 * Light (how bright and how punchy), Tone (the ends of the range) and Color.
 * `min` is −ADJUST_MAX except for Fade, which only goes one way.
 */
export const ADJUST_FIELDS = [
  { key: 'exposure', label: 'Exposure', min: -ADJUST_MAX, group: 'light' },
  { key: 'brightness', label: 'Brightness', min: -ADJUST_MAX, group: 'light' },
  { key: 'contrast', label: 'Contrast', min: -ADJUST_MAX, group: 'light' },
  { key: 'highlights', label: 'Highlights', min: -ADJUST_MAX, group: 'tone' },
  { key: 'shadows', label: 'Shadows', min: -ADJUST_MAX, group: 'tone' },
  { key: 'blackPoint', label: 'Black point', min: -ADJUST_MAX, group: 'tone' },
  { key: 'fade', label: 'Fade', min: 0, group: 'tone' },
  { key: 'saturation', label: 'Saturation', min: -ADJUST_MAX, group: 'color' },
  { key: 'vibrance', label: 'Vibrance', min: -ADJUST_MAX, group: 'color' },
  { key: 'warmth', label: 'Warmth', min: -ADJUST_MAX, group: 'color' },
  { key: 'tint', label: 'Tint', min: -ADJUST_MAX, group: 'color' },
] as const satisfies readonly { key: keyof ImageAdjust; label: string; min: number; group: string }[]

export type AdjustGroup = (typeof ADJUST_FIELDS)[number]['group']

export type AdjustKey = (typeof ADJUST_FIELDS)[number]['key']

const clampAmount = (v: unknown, min: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(ADJUST_MAX, Math.round(v))) : 0

/** A sticker's adjustments, each clamped and rounded; all 0 when none are set. */
export function stickerAdjust(sticker: { adjust?: ImageAdjust }): Required<ImageAdjust> {
  const a = sticker.adjust
  const out = {} as Required<ImageAdjust>
  for (const f of ADJUST_FIELDS) out[f.key] = clampAmount(a?.[f.key], f.min)
  return out
}

/** True when the adjustments leave the image as it is. */
export function isNeutralAdjust(adjust: ImageAdjust | undefined): boolean {
  const a = stickerAdjust({ adjust })
  return ADJUST_FIELDS.every((f) => a[f.key] === 0)
}

/**
 * The adjustments to store on a sticker: undefined when they are all 0, so a
 * sticker set back to neutral reads (and saves) the same as one never adjusted.
 */
export function normalizeAdjust(adjust: ImageAdjust | undefined): ImageAdjust | undefined {
  if (isNeutralAdjust(adjust)) return undefined
  const a = stickerAdjust({ adjust })
  const out: ImageAdjust = {}
  for (const f of ADJUST_FIELDS) if (a[f.key]) out[f.key] = a[f.key]
  return out
}

/** A short key for caches: '' when neutral. */
export function adjustKey(adjust: ImageAdjust | undefined): string {
  if (isNeutralAdjust(adjust)) return ''
  const a = stickerAdjust({ adjust })
  return ADJUST_FIELDS.map((f) => a[f.key]).join(',')
}

/** The set adjustments in words, for the sidebar ("Exposure +20, Fade 10"); '' when neutral. */
export function describeAdjust(adjust: ImageAdjust | undefined): string {
  const a = stickerAdjust({ adjust })
  return ADJUST_FIELDS.filter((f) => a[f.key] !== 0)
    .map((f) => `${f.label} ${a[f.key] > 0 && f.min < 0 ? '+' : ''}${a[f.key]}`)
    .join(', ')
}

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v)

/**
 * The light adjustments as one curve over 0…255, applied to each channel in
 * turn: Exposure, Black point, Highlights and Shadows, then Brightness and
 * Contrast (as one step, as they always were), then Fade.
 *
 * - Exposure scales the light itself (in linear light, ±1.5 stops), so whites
 *   blow out and blacks stay black, as a camera's exposure does.
 * - Black point sets where black starts: + clips the darkest fifth to black,
 *   − lifts black to a dark gray.
 * - Highlights and Shadows bend the curve near the top and the bottom only,
 *   gently enough that it never turns back on itself (no two tones swap).
 * - Brightness shifts every channel by up to half the range. Contrast
 *   stretches about mid-gray: −100 flattens to gray, +100 triples the spread.
 * - Fade lifts black and lowers white toward gray, like an old print.
 */
function toneCurve(a: Required<ImageAdjust>): (v: number) => number {
  const stops = (a.exposure / ADJUST_MAX) * 1.5
  const gain = 2 ** stops
  const bp = (a.blackPoint / ADJUST_MAX) * 0.2
  const sh = (a.shadows / ADJUST_MAX) * 0.14
  const hi = (a.highlights / ADJUST_MAX) * 0.14
  const shift = (a.brightness / ADJUST_MAX) * 128
  const c = a.contrast / ADJUST_MAX
  const factor = c >= 0 ? 1 + 2 * c : 1 + c
  const fade = (a.fade / ADJUST_MAX) * 0.3
  return (v) => {
    if (stops !== 0) v = clamp255(255 * ((v / 255) ** 2.2 * gain) ** (1 / 2.2))
    if (bp > 0) v = clamp255((v - 255 * bp) / (1 - bp))
    else if (bp < 0) v = -bp * 255 + v * (1 + bp)
    if (sh !== 0 || hi !== 0) {
      const x = v / 255
      // Bumps peaking a third and two thirds of the way up, 1 at the peak.
      const shadowBump = 6.75 * x * (1 - x) * (1 - x)
      const highlightBump = 6.75 * x * x * (1 - x)
      v = clamp255(255 * (x + sh * shadowBump + hi * highlightBump))
    }
    v = (v + shift - 128) * factor + 128
    if (fade !== 0) v = clamp255(v) * (1 - fade) + 127.5 * fade
    return v
  }
}

/**
 * One table per channel: Warmth and Tint scale the channels first (white
 * balance: + Warmth is more red and less blue, + Tint less green, toward
 * magenta), then the tone curve.
 */
function channelTables(a: Required<ImageAdjust>): [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray] {
  const w = (a.warmth / ADJUST_MAX) * 0.2
  const t = (a.tint / ADJUST_MAX) * 0.2
  const curve = toneCurve(a)
  const table = (gain: number) => {
    const out = new Uint8ClampedArray(256)
    for (let v = 0; v < 256; v++) out[v] = Math.round(curve(clamp255(v * gain)))
    return out
  }
  return [table(1 + w), table(1 - t), table(1 - w)]
}

/**
 * Adjust RGBA pixels in place (alpha untouched). After the per-channel
 * tables, Saturation moves each pixel away from (or toward) its own gray:
 * −100 is grayscale, +100 doubles the colorfulness. Vibrance does the same,
 * but mostly to muted colors, so colors that are already strong change little.
 */
export function adjustPixels(data: Uint8ClampedArray, adjust: ImageAdjust | undefined): Uint8ClampedArray {
  if (isNeutralAdjust(adjust)) return data
  const a = stickerAdjust({ adjust })
  const [rt, gt, bt] = channelTables(a)
  const sat = 1 + a.saturation / ADJUST_MAX
  const vib = a.vibrance / ADJUST_MAX
  for (let i = 0; i < data.length; i += 4) {
    let r = rt[data[i]!]!
    let g = gt[data[i + 1]!]!
    let b = bt[data[i + 2]!]!
    if (sat !== 1) {
      const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b
      r = gray + (r - gray) * sat
      g = gray + (g - gray) * sat
      b = gray + (b - gray) * sat
    }
    if (vib !== 0) {
      const max = Math.max(r, g, b)
      const min = Math.min(r, g, b)
      const chroma = max > 0 ? Math.min(1, (max - min) / max) : 0
      const k = 1 + vib * (1 - chroma)
      const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b
      r = gray + (r - gray) * k
      g = gray + (g - gray) * k
      b = gray + (b - gray) * k
    }
    data[i] = r
    data[i + 1] = g
    data[i + 2] = b
  }
  return data
}
