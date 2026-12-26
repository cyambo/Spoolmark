/** Pure sticker helpers for the store: defaults, copies, names and sizes. */
import type { Sticker } from '../types'
import { printCheckSpeckMm2 } from './cellColors'
import { MAX_MIX_COLORS } from './limits'
import { stampPlacement, type StickerBrush } from './stickerBrush'
import { nextStickerName } from './stickerFrame'
import { defaultCellMm } from './stickerProjection'
import { SIZE_MAX } from './stickerSize'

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
    ...(s.extensions ? { extensions: structuredClone(s.extensions) } : {}),
  }))
}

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
    mode: 'raise',
    raiseMm: 0.4,
    maxColors: Math.min(MAX_MIX_COLORS, Math.max(n, Math.min(16, n * 4))),
    mapping: 'wrap',
    wrapDeg: 110,
    cellMm: defaultCellMm(nozzleMm),
    // Islands the print check would call specks merge into their neighbor.
    speckMm2: printCheckSpeckMm2(nozzleMm),
  }
}

/**
 * A size with this aspect (width / height) and this height, or less where it
 * would be too long. Not snapped to half millimeters as a typed size is: that
 * would squash small text, and change its size each time it is redrawn.
 */
export function sizeKeepingHeight(height: number, aspect: number): { width: number; height: number } {
  const h = height * Math.min(1, SIZE_MAX / (height * Math.max(1, aspect)))
  return { width: h * aspect, height: h }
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

/** What the next click places, before it has a spot: the click and the preview under the pointer both use it. */
export type Stamp = {
  sticker: Sticker
  /** Image width / height when it is known; null = take it from the image. */
  aspect: number | null
}

export function nextStamp(options: {
  image: string
  /** Settings chosen before placing (Choose colors, a text sticker's text). */
  chosen: Partial<Sticker>
  /** The last stamp of this run: later ones copy its settings (mode, mapping, colors, flips…). */
  template: Sticker | null
  filamentCount: number
  nozzleMm: number
}): Stamp {
  const { image, chosen, template, filamentCount, nozzleMm } = options
  if (template) {
    return {
      sticker: { ...template, locked: undefined, hidden: undefined, groupId: undefined },
      aspect: template.width / template.height,
    }
  }
  return { sticker: { ...defaultStickerFields(image, '', filamentCount, nozzleMm), ...chosen }, aspect: null }
}

/** The stamp put down at `hit`. Size and spin come from the brush. */
export function placeStamp(
  stamp: Stamp,
  brush: StickerBrush,
  hit: Parameters<typeof stampPlacement>[1] & { position: [number, number, number]; aspect?: number | null },
): Sticker {
  return {
    ...stamp.sticker,
    position: hit.position,
    normal: hit.normal,
    ...stampPlacement(brush, hit, stamp.aspect ?? hit.aspect),
  }
}
