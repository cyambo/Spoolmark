/** Pure sticker helpers for the store: defaults, copies, names and sizes. */
import type { Sticker } from '../types'
import { printCheckSpeckMm2 } from './cellColors'
import { MAX_MIX_COLORS } from './limits'
import { DEFAULT_INSET_MM, nextStickerName, stickerDepthMm } from './stickerFrame'
import { defaultCellMm } from './stickerProjection'
import { clampSize } from './stickerSize'

/** Name for a copy split off a group: "Logo" → "Logo 2", "Logo 3"… */
export function splitCopyName(base: string, taken: string[]): string {
  if (/^Sticker \d+$/.test(base)) return nextStickerName(taken)
  const stem = base.replace(/ \d+$/, '')
  const used = new Set(taken)
  for (let i = 2; ; i++) if (!used.has(`${stem} ${i}`)) return `${stem} ${i}`
}

export function clampMaxColors(maxColors: number, filamentCount: number) {
  return Math.min(MAX_MIX_COLORS, Math.max(filamentCount, maxColors))
}

export function cloneStickers(stickers: Sticker[]): Sticker[] {
  return stickers.map((s) => ({
    ...s,
    position: [...s.position] as [number, number, number],
    normal: [...s.normal] as [number, number, number],
    ...(s.adjust ? { adjust: { ...s.adjust } } : {}),
    ...(s.relief ? { relief: { ...s.relief } } : {}),
    ...(s.colorHeights ? { colorHeights: { ...s.colorHeights, byColor: { ...s.colorHeights.byColor } } } : {}),
    ...(s.text ? { text: { ...s.text, ...(s.text.outline ? { outline: { ...s.text.outline } } : {}) } } : {}),
    ...(s.qr ? { qr: { ...s.qr } } : {}),
    ...(s.pattern ? { pattern: { ...s.pattern } } : {}),
    // Dabs are never changed in place, only added to a new list.
    ...(s.area ? { area: [...s.area] } : {}),
    ...(s.extensions ? { extensions: structuredClone(s.extensions) } : {}),
  }))
}

/** New stickers are Flush: sunk in, with their top level with the surface. */
export const NEW_STICKER_MODE = 'inset'

/** Thickness a new sticker takes if switched to On top. */
export const NEW_STICKER_THICKNESS_MM = 0.4

/** How deep a new sticker is: what color previews match for before it is placed. */
export const NEW_STICKER_DEPTH_MM = stickerDepthMm(NEW_STICKER_MODE, NEW_STICKER_THICKNESS_MM, DEFAULT_INSET_MM)

export function defaultStickerFields(
  imageDataUrl: string,
  name: string,
  filamentCount: number,
  /** Nozzle (mm): new stickers start at half a line of it (see defaultCellMm). */
  nozzleMm: number,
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
    mode: NEW_STICKER_MODE,
    raiseMm: NEW_STICKER_THICKNESS_MM,
    maxColors: Math.min(MAX_MIX_COLORS, Math.max(n, Math.min(16, n * 4))),
    mapping: 'wrap',
    wrapDeg: 110,
    cellMm: defaultCellMm(nozzleMm),
    // Islands the print check would call specks merge into their neighbor.
    speckMm2: printCheckSpeckMm2(nozzleMm),
  }
}

/**
 * What a click places, before its spot, size and turn: the sticker a stamp
 * copies, or a new one with the fields the placing started with. The hover
 * preview is built from the same, so it shows what the click will make.
 */
export function placedStickerBase(
  template: Sticker | null,
  imageDataUrl: string,
  fields: Partial<Sticker>,
  filamentCount: number,
  nozzleMm: number,
): Sticker {
  return template
    ? { ...template, locked: undefined, hidden: undefined, groupId: undefined, area: undefined }
    : { ...defaultStickerFields(imageDataUrl, '', filamentCount, nozzleMm), ...fields }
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
