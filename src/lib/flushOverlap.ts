import type * as THREE from 'three'
import type { Sticker } from '../types'
import { alphaCellMask } from './projectedStickers'
import { isInsetSticker } from './stickerFrame'
import { projectStickerFieldCached, type ProjectionField } from './stickerProjection'
import {
  PRINT_ALPHA_MIN,
  fieldCellCenters,
  sampleResolvedLayerAt,
  type ResolvedStackLayer,
  type StackLayerCell,
} from './stickerStack'

/** A lower flush sticker the given flush sticker covers part of. */
export type FlushOverlap = {
  id: string
  name: string
  /** Printed cells of the upper sticker that sit over this one. */
  cells: number
}

export type FlushOverlapResult = {
  /** Printed cells of the upper sticker. */
  printedCells: number
  /** Lower flush stickers it overlaps, most overlap first. */
  overlaps: FlushOverlap[]
}

/**
 * Fewest overlapping cells worth a warning: stamps that only touch at their
 * edges share a cell or two through the half-cell lookup radius.
 */
const MIN_OVERLAP_CELLS = 4
const MIN_OVERLAP_SHARE = 0.02

/**
 * Overlaps of `cells` (one sticker's printed cells) with `lower` layers: the
 * pure part of the check, on fields and masks.
 */
export function countFlushOverlaps(
  upper: { field: ProjectionField; printed: (i: number) => boolean },
  lower: { id: string; name: string; layer: ResolvedStackLayer }[],
): FlushOverlapResult {
  const centers = fieldCellCenters(upper.field)
  let printedCells = 0
  const counts = new Map<string, number>()
  centers.forEach((cell, i) => {
    if (!cell || !upper.printed(i)) return
    printedCells++
    for (const l of lower) {
      if (sampleResolvedLayerAt(l.layer, cell.c, cell.n)) {
        counts.set(l.id, (counts.get(l.id) ?? 0) + 1)
      }
    }
  })
  const min = Math.max(MIN_OVERLAP_CELLS, MIN_OVERLAP_SHARE * printedCells)
  const overlaps = lower
    .map((l) => ({ id: l.id, name: l.name, cells: counts.get(l.id) ?? 0 }))
    .filter((o) => o.cells >= min)
    .sort((a, b) => b.cells - a.cells)
  return { printedCells, overlaps }
}

/** A sticker's printed cells as a stack layer (shape only; no colours). */
async function shapeLayer(
  geometry: THREE.BufferGeometry,
  sticker: Sticker,
): Promise<ResolvedStackLayer> {
  const field = projectStickerFieldCached(geometry, sticker)
  const mask = await alphaCellMask(sticker.imageDataUrl, field.gridW, field.gridH)
  const cells = mask.map((m) =>
    m.alpha >= PRINT_ALPHA_MIN ? ({ alpha: m.alpha } as StackLayerCell) : null,
  )
  return { sticker, field, mixes: [], cells, lifts: new Float32Array(cells.length) }
}

/**
 * The earlier flush stickers a flush sticker sits over. Flush stickers don't
 * stack: both are sunk into the same pocket, and the later one replaces the
 * earlier where they overlap. Empty unless `stickerId` is flush.
 */
export async function findFlushOverlaps(
  geometry: THREE.BufferGeometry,
  stickers: Sticker[],
  stickerId: string,
): Promise<FlushOverlapResult> {
  const index = stickers.findIndex((s) => s.id === stickerId)
  const sticker = stickers[index]
  if (!sticker || !isInsetSticker(sticker)) return { printedCells: 0, overlaps: [] }
  // Copies of one group print as one part per colour, so they merge, not replace.
  const lowerStickers = stickers
    .slice(0, index)
    .filter((s) => isInsetSticker(s) && !(sticker.groupId && s.groupId === sticker.groupId))
  if (!lowerStickers.length) return { printedCells: 0, overlaps: [] }
  const upper = await shapeLayer(geometry, sticker)
  const lower = await Promise.all(
    lowerStickers.map(async (s) => ({ id: s.id, name: s.name, layer: await shapeLayer(geometry, s) })),
  )
  return countFlushOverlaps(
    { field: upper.field, printed: (i) => !!upper.cells[i] },
    lower,
  )
}
