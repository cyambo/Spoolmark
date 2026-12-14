import type { Sticker } from '../types'
import { nextStickerName } from './stickerFrame'
import { clampSize } from './stickerSize'

/** Deep enough copy for the undo history: the vectors are the only shared arrays. */
export function cloneStickers(stickers: Sticker[]): Sticker[] {
  return stickers.map((s) => ({
    ...s,
    position: [...s.position] as [number, number, number],
    normal: [...s.normal] as [number, number, number],
  }))
}

/** A new sticker's settings before it is placed. */
export function defaultStickerFields(
  imageDataUrl: string,
  name: string,
  filamentCount: number,
  /** Detail (cell size) for new stickers: one nozzle line. */
  cellMm: number,
): Sticker {
  const n = Math.max(1, filamentCount)
  return {
    id: crypto.randomUUID(),
    name,
    imageDataUrl,
    position: [0, 0, 0],
    normal: [0, 0, 1],
    rotation: 0,
    width: 20,
    height: 20,
    mode: 'raise',
    raiseMm: 0.4,
    shellMm: 0.4,
    maxColors: Math.min(32, Math.max(n, Math.min(16, n * 4))),
    mapping: 'wrap',
    wrapDeg: 90,
    cellMm,
  }
}

/** A size with this aspect (width / height) and, within the size limits, this height. */
export function sizeKeepingHeight(height: number, aspect: number): { width: number; height: number } {
  const width = clampSize(height * aspect)
  return { width, height: clampSize(width / aspect) }
}

/** The sticker the next stamp copies: the live last stamp, else its snapshot. */
export function stampTemplate(
  stickers: Sticker[],
  id: string | null,
  snapshot: Sticker | null,
): Sticker | null {
  if (!id) return null
  return stickers.find((s) => s.id === id) ?? snapshot
}

/** Name for a copy split off a group: "Logo" → "Logo 2", "Logo 3"… */
export function splitCopyName(base: string, taken: string[]): string {
  if (/^Sticker \d+$/.test(base)) return nextStickerName(taken)
  const stem = base.replace(/ \d+$/, '')
  const used = new Set(taken)
  for (let i = 2; ; i++) if (!used.has(`${stem} ${i}`)) return `${stem} ${i}`
}
