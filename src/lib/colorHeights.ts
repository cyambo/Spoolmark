import type { ColorHeights, Sticker } from '../types'
import { reliefRangeMm, stickerHasRelief, stickerReliefBaseMm } from './stickerRelief'

/**
 * Per-color heights: a color (by mix key, as color pins use) can stand lower
 * than the sticker's Thickness, or not print at all (0).
 */
type HeightSticker = Pick<Sticker, 'mode' | 'raiseMm' | 'relief' | 'colorHeights'>

export function colorSkipped(sticker: Pick<Sticker, 'colorHeights'>, key: string | null): boolean {
  return !!key && sticker.colorHeights?.byColor[key] === 0
}

/**
 * Whether some color stands below the Thickness. Flush stickers stay flat, and
 * Relief sets every height itself: only skipping applies to those.
 */
export function stickerHasColorHeights(sticker: HeightSticker): boolean {
  if (sticker.mode === 'inset' || stickerHasRelief(sticker) || reliefRangeMm(sticker) <= 0) return false
  return Object.values(sticker.colorHeights?.byColor ?? {}).some((mm) => mm > 0 && mm < sticker.raiseMm)
}

/**
 * A color's height as a fraction of the way from the lowest height a sticker
 * can have to its Thickness, the form Relief heights take.
 */
export function colorHeightFraction(sticker: HeightSticker, key: string | null): number {
  const mm = key ? sticker.colorHeights?.byColor[key] : undefined
  if (!mm) return 1
  const range = reliefRangeMm(sticker)
  if (range <= 0) return 1
  return Math.min(1, Math.max(0, (mm - stickerReliefBaseMm(sticker)) / range))
}

/** The thickness an On top sticker's colors are matched at (see ColorHeights). */
export function colorMatchMm(sticker: Pick<Sticker, 'mode' | 'colorHeights'>, thicknessMm: number): number {
  const held = sticker.mode === 'inset' ? undefined : sticker.colorHeights?.matchMm
  return held ? Math.min(held, thicknessMm) : thicknessMm
}

/**
 * The sticker patch that gives one color a height (`null`: back to the
 * Thickness, 0: skip). Raising a color above the Thickness raises the
 * Thickness and holds the other colors where they were, so only it grows.
 */
export function withColorHeight(
  sticker: Pick<Sticker, 'raiseMm' | 'colorHeights'>,
  key: string,
  mm: number | null,
  otherKeys: readonly string[],
): { raiseMm?: number; colorHeights: ColorHeights | undefined } {
  const next = { ...(sticker.colorHeights?.byColor ?? {}) }
  let raiseMm: number | undefined
  if (mm == null) delete next[key]
  else if (mm <= 0) next[key] = 0
  else if (mm < sticker.raiseMm) next[key] = mm
  else {
    delete next[key]
    if (mm > sticker.raiseMm) {
      raiseMm = mm
      for (const other of otherKeys) if (other !== key && !(other in next)) next[other] = sticker.raiseMm
    }
  }
  const matchMm = sticker.colorHeights?.matchMm ?? sticker.raiseMm
  const colorHeights = Object.keys(next).length ? { matchMm, byColor: next } : undefined
  return raiseMm == null ? { colorHeights } : { raiseMm, colorHeights }
}
