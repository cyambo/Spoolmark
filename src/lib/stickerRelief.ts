import type { Sticker } from '../types'

/** Height (mm) where a relief map is black, unless the sticker sets its own. */
export const DEFAULT_RELIEF_BASE_MM = 0.2

/** Least height a relief leaves between its lowest and highest points (mm). */
export const RELIEF_MIN_RANGE_MM = 0.05

/** Lowest base a relief can have (mm): thinner than a layer prints as nothing anyway. */
export const RELIEF_MIN_BASE_MM = 0.05

type ReliefSticker = Pick<Sticker, 'mode' | 'raiseMm' | 'relief'>

/** Where the relief's black sits (mm), kept clear of the full thickness. */
export function stickerReliefBaseMm(sticker: Pick<Sticker, 'raiseMm' | 'relief'>): number {
  const b = sticker.relief?.baseMm
  const base = typeof b === 'number' && Number.isFinite(b) ? b : DEFAULT_RELIEF_BASE_MM
  const top = Math.max(0.05, sticker.raiseMm)
  return Math.max(RELIEF_MIN_BASE_MM, Math.min(base, top - RELIEF_MIN_RANGE_MM))
}

/** How far (mm) the relief runs from black to white; 0 when it has no room. */
export function reliefRangeMm(sticker: Pick<Sticker, 'raiseMm' | 'relief'>): number {
  return Math.max(0, Math.max(0.05, sticker.raiseMm) - stickerReliefBaseMm(sticker))
}

/** The separate height map of a sticker whose Relief reads one, else null. */
export function reliefMapUrl(sticker: Pick<Sticker, 'relief'>): string | null {
  const r = sticker.relief
  return r?.source === 'image' && r.imageDataUrl ? r.imageDataUrl : null
}

/**
 * A sticker whose top follows a map. Flush stickers stay flat: their top is
 * the surface. A map source with no image yet prints flat.
 */
export function stickerHasRelief(sticker: ReliefSticker): boolean {
  const r = sticker.relief
  if (!r || sticker.mode === 'inset' || reliefRangeMm(sticker) < RELIEF_MIN_RANGE_MM) return false
  return r.source === 'luminance' || !!r.imageDataUrl
}

/** Brightness 0 … 1 of an sRGB color (0 … 255 per channel), as perceived. */
export function brightness(r: number, g: number, b: number): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}

/**
 * Each cell's relief height as a fraction 0 … 1 (0 = base, 1 = full
 * thickness) from the cells' RGBA colors (4 bytes per cell, as cellColors
 * gives them). Dark is low unless `invert`.
 */
export function reliefHeightsFromRgba(
  rgba: ArrayLike<number>,
  cells: number,
  invert: boolean,
  /**
   * A separate map: clear pixels count as black, as if laid over black. (A
   * sticker's own brightness ignores alpha: clear cells don't print anyway.)
   */
  overBlack = false,
): Float32Array {
  const out = new Float32Array(cells)
  for (let i = 0; i < cells; i++) {
    const o = i * 4
    const l = brightness(rgba[o]!, rgba[o + 1]!, rgba[o + 2]!) * (overBlack ? rgba[o + 3]! / 255 : 1)
    out[i] = invert ? 1 - l : l
  }
  return out
}

/**
 * Drop (mm) from the full thickness at every grid vertex: the range times
 * how far below white the cells around it are, averaged over the printed
 * ones so a vertex on the outline isn't pulled by a clear neighbor. The top
 * between vertices slopes straight, so the print is a smooth heightfield
 * that shares its vertices (and stays watertight) like a chamfer.
 * Vertices of no printed cell get 0, or the full range with `outside:
 * 'edge'` so the viewer's clear cells don't stretch up from the relief.
 */
export function reliefVertexDrops(
  field: { gridW: number; gridH: number },
  heights: ArrayLike<number>,
  solid: ArrayLike<number>,
  rangeMm: number,
  outside: 'none' | 'edge' = 'none',
): Float32Array {
  const { gridW, gridH } = field
  const cols = gridW + 1
  const drop = new Float32Array(cols * (gridH + 1))
  for (let j = 0; j <= gridH; j++) {
    for (let i = 0; i <= gridW; i++) {
      let sum = 0
      let count = 0
      for (let dy = -1; dy <= 0; dy++) {
        for (let dx = -1; dx <= 0; dx++) {
          const x = i + dx
          const y = j + dy
          if (x < 0 || y < 0 || x >= gridW || y >= gridH) continue
          const c = y * gridW + x
          if (solid[c] !== 1) continue
          sum += heights[c]!
          count++
        }
      }
      drop[j * cols + i] = count ? rangeMm * (1 - sum / count) : outside === 'edge' ? rangeMm : 0
    }
  }
  return drop
}
