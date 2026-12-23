import type { Sticker } from '../types'
import { PRINT_ALPHA_MIN } from './limits'
import { checkPrintability, FLAG_GAP, FLAG_SPECK, FLAG_THIN, FLAG_THIN_COLOR } from './printCheck'
import { isInsetSticker, stickerInsetMm } from './stickerFrame'

/**
 * The 3D view's Print preview: the stickers as the printer is likely to lay
 * them, with the nozzle and layer height from Printer. It is a view of the
 * same resolved cells the export writes, changed only the way a slicer
 * changes them, and it never feeds the export:
 *
 * - Detail narrower than one line is lost, gaps narrower than a line close
 *   up, and color areas and specks too small for a line print in the color
 *   beside them. The cells are the ones the print check flags
 *   (printCheck.ts), so the preview and the warnings always agree.
 * - The sticker's thickness (or flush depth) rounds to the nearest whole
 *   layer, and a sticker under half a layer does not print at all.
 *
 * It does not draw toolpaths, seams, infill or the stripes of a mix on a
 * wall, and the layer's lifts and chamfers stay as they are.
 */
export type AsPrinted = {
  nozzleMm: number
  layerHeightMm: number
}

/** Cache key part for the settings (everything the preview reads from them). */
export function asPrintedKey(asPrinted: AsPrinted | null | undefined): string {
  return asPrinted ? `${asPrinted.nozzleMm}:${asPrinted.layerHeightMm}` : 'asdesigned'
}

/** A depth rounded to whole layers: 0 when it is under half a layer. */
export function printedDepthMm(depthMm: number, layerHeightMm: number): number {
  if (!(layerHeightMm > 0)) return depthMm
  return Math.round(depthMm / layerHeightMm + 1e-9) * layerHeightMm
}

/**
 * The sticker with its thickness (raise) or flush depth rounded to whole
 * layers, or null when that leaves no layer to print.
 */
export function asPrintedSticker(sticker: Sticker, layerHeightMm: number): Sticker | null {
  const inset = isInsetSticker(sticker)
  const depth = inset ? stickerInsetMm(sticker) : sticker.raiseMm
  const printed = printedDepthMm(depth, layerHeightMm)
  if (!(printed > 0)) return null
  // Rounded to the micron so 0.2 × 3 doesn't show as 0.6000000000000001.
  const mm = Math.round(printed * 1000) / 1000
  return inset ? { ...sticker, insetMm: mm } : { ...sticker, raiseMm: mm }
}

type Cell = { alpha: number; mixIndex: number }
type LayerLike = {
  cells: (Cell | null)[]
  field: { gridW: number; gridH: number; cellW: number; cellH: number }
}

/**
 * The layer with the cells a slicer would lose or change: see AsPrinted.
 * Everything but `cells` is the layer's own.
 */
export function asPrintedLayer<L extends LayerLike>(layer: L, nozzleMm: number): L {
  const { gridW: w, gridH: h, cellW, cellH } = layer.field
  const n = w * h
  const regions = new Int16Array(n).fill(-1)
  for (let i = 0; i < n; i++) {
    const cell = layer.cells[i]
    if (cell && cell.alpha >= PRINT_ALPHA_MIN) regions[i] = cell.mixIndex
  }
  const { flags } = checkPrintability({ gridW: w, gridH: h, cellW, cellH, regions }, nozzleMm, {
    colors: true,
    keepSlivers: true,
  })

  // `source` holds the cell each position prints as: its own unless the
  // slicer would lose or change it. Lost detail stays empty.
  const source: (Cell | null)[] = new Array(n).fill(null)
  const open: number[] = []
  for (let i = 0; i < n; i++) {
    const flag = flags[i]
    if (flag === FLAG_THIN) continue
    if (flag === FLAG_GAP || flag === FLAG_THIN_COLOR || flag === FLAG_SPECK) open.push(i)
    else if (regions[i]! >= 0) source[i] = layer.cells[i]!
  }

  // A gap, thin color area or speck takes the color most of the printed
  // cells around it have. Each pass fills what touches a settled cell, so a
  // band several cells wide fills in from both sides. Cells still open when
  // nothing more settles keep what they had (or stay empty, for a gap).
  let remaining = open
  for (let pass = 0; pass < 64 && remaining.length; pass++) {
    const settled: [number, Cell][] = []
    const later: number[] = []
    for (const i of remaining) {
      const x = i % w
      const y = (i - x) / w
      const votes = new Map<number, { cell: Cell; count: number }>()
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const near = source[ny * w + nx]
          if (!near) continue
          const vote = votes.get(near.mixIndex)
          if (vote) vote.count++
          else votes.set(near.mixIndex, { cell: near, count: 1 })
        }
      }
      let best: { cell: Cell; count: number } | null = null
      for (const vote of votes.values()) if (!best || vote.count > best.count) best = vote
      if (best) settled.push([i, best.cell])
      else later.push(i)
    }
    if (!settled.length) break
    for (const [i, cell] of settled) source[i] = cell
    remaining = later
  }
  for (const i of remaining) {
    if (regions[i]! >= 0) source[i] = layer.cells[i]!
  }

  return { ...layer, cells: source }
}
