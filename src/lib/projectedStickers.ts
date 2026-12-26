import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { cacheRoom } from './cacheRoom'
import { foldTouchedCells } from './foldSafeOffset'
import { printedTriangles, triangleMix, type CellSplits } from './cellSplits'
import type { Sticker } from '../types'
import {
  assignmentsForLayer,
  layerSplits,
  cellLiftsFor,
  riserCells,
  stickerLifts,
  type StickerRiser,
  loadImageData,
  loadStickerReliefHeights,
  sampleImageData,
  type ResolvedStackLayer,
} from './stickerStack'
import {
  buildProjectedPatch,
  buildProjectedShell,
  projectStickerFieldCached,
  stickerProjectionRes,
  shellChamferFor,
  shellOffsets,
  stickerChamfer,
  stickerFoldGuide,
  type ProjectionField,
  type ShellChamfer,
  type ProjectionTarget,
} from './stickerProjection'
import { PRINT_ALPHA_MIN } from './limits'
import { stickerHasRelief } from './stickerRelief'
import { yieldToPage } from './yieldToPage'

/**
 * Alpha masks by (image, grid, threshold), least recently used first. The
 * viewer rebuilds a sticker's preview on every thickness or chamfer slider
 * step, and decoding the image and reading it back through a canvas each
 * time was most of that rebuild. Masks are shared: callers must not mutate them.
 */
const maskCache = new Map<string, Promise<readonly { alpha: number }[]>>()
const maskImageIds = new Map<string, number>()
let nextMaskImageId = 1

/** Sample sticker alpha into a grid matching the projection field cells (shared; read only). */
export function alphaCellMask(
  imageDataUrl: string,
  gridW: number,
  gridH: number,
  threshold = PRINT_ALPHA_MIN,
): Promise<readonly { alpha: number }[]> {
  let imageId = maskImageIds.get(imageDataUrl)
  if (imageId == null) {
    if (maskImageIds.size >= 256) maskImageIds.clear()
    imageId = nextMaskImageId++
    maskImageIds.set(imageDataUrl, imageId)
  }
  const key = `${imageId}:${gridW}x${gridH}:${threshold}`
  const hit = maskCache.get(key)
  if (hit) {
    maskCache.delete(key)
    maskCache.set(key, hit)
    return hit
  }
  const pending = sampleAlphaCellMask(imageDataUrl, gridW, gridH, threshold)
  pending.catch(() => {
    if (maskCache.get(key) === pending) maskCache.delete(key)
  })
  maskCache.set(key, pending)
  while (maskCache.size > cacheRoom()) maskCache.delete(maskCache.keys().next().value!)
  return pending
}

/**
 * Each cell's alpha at its center pixel: exactly how the stack resolve (and
 * so the 3MF) decides which cells print. Shrinking the image to the grid
 * averaged each cell instead; on sharp edges (a checker's squares) a cell
 * could average over the cutoff with a clear center, or under it with a solid
 * one, and the viewer left out walls the print has.
 */
async function sampleAlphaCellMask(
  imageDataUrl: string,
  gridW: number,
  gridH: number,
  threshold: number,
): Promise<{ alpha: number }[]> {
  const image = await loadImageData(imageDataUrl)
  const mask: { alpha: number }[] = new Array(gridW * gridH)
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const { a } = sampleImageData(image, (gx + 0.5) / gridW, (gy + 0.5) / gridH)
      mask[gy * gridW + gx] = { alpha: a < threshold ? 0 : a }
    }
  }
  return mask
}

export type ProjectFieldOptions = {
  /** Fix the grid cell count along the width (coarse ghost preview, tests). */
  gridOverride?: number
}

/**
 * Most cells the hover ghost samples. Up to this the ghost uses the placed
 * sticker's own grid (same field, same look, and the click reuses the cached
 * field); past it, a coarser grid keeps hovering fast. Cells in all, not along
 * one side: a line of text is wide and low, and needs its own cells for its
 * letters to be read.
 */
export const GHOST_CELLS = 10_000

/** Grid override for the hover ghost: none when its own grid is small enough. */
export function ghostGridOverride(sticker: ProjectionTarget & { cellMm?: number }): number | undefined {
  const { gridW, gridH } = stickerProjectionRes(sticker)
  const share = GHOST_CELLS / (gridW * gridH)
  return share < 1 ? Math.floor(gridW * Math.sqrt(share)) : undefined
}

export function projectFieldForSticker(
  baseGeometry: THREE.BufferGeometry,
  sticker: ProjectionTarget & { cellMm?: number },
  options?: ProjectFieldOptions,
): ProjectionField {
  return projectStickerFieldCached(baseGeometry, sticker, options?.gridOverride)
}

export type PreviewPatchOptions = {
  /** The picture drawn on it, whose clear parts don't print; the sticker's own image if omitted. */
  shownImageUrl?: string
  ghost?: boolean
  extraOffsetMm?: number
  /** Lower stack layers: each sample rides the same lift the export gives it. */
  lowerLayers?: ResolvedStackLayer[]
  /**
   * The cells that print (gridW * gridH), from the resolved layer; used in
   * place of the image's alpha mask when it matches this field's grid.
   */
  cellMask?: readonly { alpha: number }[]
  /**
   * Smooth color edges from the same resolved layer as `cellMask` (see
   * cellSplits): the mesh leaves out the half cells the outline cuts away.
   * Used only with that mask.
   */
  splits?: CellSplits | null
  /**
   * The sticker's Relief heights per cell, from the same resolved layer as
   * `cellMask`. Without them (before the layer arrives, or a ghost) they are
   * read from the image, the same way.
   */
  relief?: Float32Array | null
}

/**
 * Viewer sticker mesh: the export field's top surface (outer shell offset),
 * textured with the sticker image, with side walls down to the shell's inner
 * face so it reads as the solid it prints as. Same samples as the printed shell.
 * The hover ghost is built the same way, so it looks like the click's result.
 */
export async function buildProjectedPreviewPatch(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  options?: PreviewPatchOptions,
): Promise<THREE.BufferGeometry | null> {
  const { patch, riser } = await buildProjectedPreviewParts(baseGeometry, sticker, options)
  riser?.dispose()
  return patch
}

/**
 * The viewer's sticker mesh (see buildProjectedPreviewPatch) and, with Level
 * top, the riser it sits on (drawn in the object's color), or null.
 */
export async function buildProjectedPreviewParts(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  options?: PreviewPatchOptions,
): Promise<{ patch: THREE.BufferGeometry | null; riser: THREE.BufferGeometry | null }> {
  const ghost = !!options?.ghost
  const gridOverride = ghost ? ghostGridOverride(sticker) : undefined
  // The hover ghost is small and has to keep up with the pointer.
  if (!ghost) await yieldToPage()
  const field = projectFieldForSticker(baseGeometry, sticker, { gridOverride })
  if (!ghost) await yieldToPage()
  const extra = Math.max(0, options?.extraOffsetMm ?? 0)
  const { inner, outer } = shellOffsets(sticker)
  // The alpha mask picks the cells that print (center samples, as the export)
  // and so the tops, walls and raise chamfer. Without a canvas (tests),
  // every cell counts.
  let mask: readonly { alpha: number }[] | undefined
  let splits: CellSplits | null = null
  if (options?.cellMask?.length === field.gridW * field.gridH) {
    mask = options.cellMask
    if (options.splits?.diag.length === field.gridW * field.gridH) splits = options.splits
  } else {
    try {
      mask = await alphaCellMask(options?.shownImageUrl ?? sticker.imageDataUrl, field.gridW, field.gridH)
    } catch {
      mask = undefined
    }
  }
  const printed = (i: number) => !mask || mask[i].alpha >= PRINT_ALPHA_MIN
  // Relief heights: the layer's, or read from the image.
  let relief: Float32Array | null = null
  if (stickerHasRelief(sticker)) {
    relief = options?.relief?.length === field.gridW * field.gridH ? options.relief : null
    if (!relief) {
      try {
        relief = await loadStickerReliefHeights(sticker, field)
      } catch {
        relief = null
      }
    }
  }
  // A raise chamfer slopes the top the viewer draws, and a relief shapes it;
  // an inset's chamfer is under the surface.
  let vertexDrop: Float32Array | undefined
  if (mask && (stickerChamfer(sticker)?.side === 'outer' || relief)) {
    vertexDrop = shellChamferFor(field, sticker, printed, 'edge', relief)?.drop
  }
  // Only the cells that print get a top, as in the export: a clear cell drawn
  // as an invisible top beside a printed one hid nothing, but let the
  // viewer's walls disagree with the print's.
  // Same per-cell lift as the export: over lower stickers and over its own laps
  // (and, with Level top, up to one level).
  const { lifts: cellLift, riser } = stickerLifts(field, sticker, options?.lowerLayers ?? [], printed)
  // The export's guide (without the preview's small extra offset), so the
  // top drawn over a groove is the top that prints.
  const foldGuide = stickerFoldGuide(field, inner, outer, cellLift)
  const patch = buildProjectedPatch(field, outer + extra, mask, {
    offsetMode: 'normal',
    cellLift,
    foldGuide,
    vertexDrop,
    // An inset's walls are inside the model; only raise and color stand proud.
    wallBaseOffset: Math.max(0, inner) + extra,
    wallMask: mask,
    ...(splits ? { triangles: { diag: splits.diag, on: printedTriangles(splits, printed) } } : {}),
  })
  return {
    patch,
    riser: riser ? buildRiserShell(field, sticker, cellLift, riser, printed) : null,
  }
}

/** How far into the model a level-top riser starts (mm), so it fuses like a raise. */
export const RISER_FLOOR_MM = -0.08

/**
 * Level top: the riser a sticker sits on, one closed solid for the object
 * filament from just inside the model up to the sticker's floor, under every
 * printed cell lifted clear of what is below it. Where it reaches over the
 * edge of a sticker below (a chamfer), it overlaps that sticker: the 3MF puts
 * risers before every sticker, so the sticker is the part the slicer keeps.
 * Shares the sticker's fold guide, so its top meets the sticker's floor.
 */
export function buildRiserShell(
  field: ProjectionField,
  sticker: Parameters<typeof shellOffsets>[0],
  lifts: ArrayLike<number>,
  riser: StickerRiser,
  printed: (i: number) => boolean,
): THREE.BufferGeometry | null {
  const cells = riserCells(riser, printed)
  if (!cells.includes(1)) return null
  const { inner, outer } = shellOffsets(sticker)
  const mask = Array.from(cells, (c) => ({ alpha: c ? 255 : 0 }))
  return buildProjectedShell(field, RISER_FLOOR_MM, inner + riser.level, mask, null, {
    foldGuide: stickerFoldGuide(field, inner, outer, lifts),
  })
}

/** A resolved layer's level-top riser, or null (Level top off, or nothing under it). */
export function buildRiserFromResolvedLayer(layer: ResolvedStackLayer): THREE.BufferGeometry | null {
  if (!layer.riser) return null
  return buildRiserShell(layer.field, layer.sticker, layer.lifts, layer.riser, (i) => {
    const cell = layer.cells[i]
    return !!cell && cell.alpha >= PRINT_ALPHA_MIN
  })
}

/**
 * Per cell: 1 where a raise's top (or a flush sticker's floor) is smoothed
 * over a groove (ridge) in the print and comes out thinner than set. The same
 * guide `shellsByMix` uses for these lifts. For the print check.
 */
export function foldedCellsFor(
  field: ProjectionField,
  sticker: Parameters<typeof shellOffsets>[0],
  lifts: ArrayLike<number> | null,
): Uint8Array {
  const { inner, outer } = shellOffsets(sticker)
  return foldTouchedCells(field, stickerFoldGuide(field, inner, outer, lifts))
}

/** A sticker's chamfer over the cells a mix grid prints (mix ≥ 0). */
export function chamferForCells(
  field: ProjectionField,
  sticker: Parameters<typeof shellChamferFor>[1],
  mixOfCell: Int16Array,
  relief?: ArrayLike<number> | null,
): ShellChamfer | null {
  return shellChamferFor(field, sticker, (i) => mixOfCell[i] >= 0, 'none', relief)
}

/**
 * Group cells by (mix, lift) and extrude each group into one closed shell.
 * Cells with mix < 0 are empty. Returns geometry per mix index.
 * `chamfer` (from chamferForCells over the whole sticker) bevels the outline;
 * every group shares it, so walls between colors still meet.
 * With `splits` (see cellSplits), a cut cell's two halves go to their own
 * mixes, so color edges follow the cuts' diagonals.
 */
export function shellsByMix(
  field: ProjectionField,
  mixOfCell: Int16Array,
  liftOfCell: Float32Array | null,
  inner: number,
  outer: number,
  chamfer?: ShellChamfer | null,
  shellOptions?: Parameters<typeof buildProjectedShell>[5],
  splits?: CellSplits | null,
): Map<number, THREE.BufferGeometry> {
  // Per group, its triangles (2 * cell + t).
  const groups = new Map<string, { mix: number; lift: number; tris: number[] }>()
  for (let i = 0; i < mixOfCell.length; i++) {
    if (mixOfCell[i] < 0) continue
    const lift = liftOfCell ? Math.round(liftOfCell[i] * 1000) / 1000 : 0
    for (let t = 0; t < 2; t++) {
      const mix = triangleMix(splits, mixOfCell, i, t)
      if (mix < 0) continue
      const key = `${mix}:${lift}`
      let g = groups.get(key)
      if (!g) {
        g = { mix, lift, tris: [] }
        groups.set(key, g)
      }
      g.tris.push(i * 2 + t)
    }
  }

  // One guide for every group, so walls between colors and lifts still meet.
  const foldGuide =
    shellOptions?.foldGuide !== undefined
      ? shellOptions.foldGuide
      : stickerFoldGuide(field, inner, outer, liftOfCell)
  const perMix = new Map<number, THREE.BufferGeometry[]>()
  for (const { mix, lift, tris } of groups.values()) {
    const mask: { alpha: number }[] = Array.from({ length: mixOfCell.length }, () => ({ alpha: 0 }))
    const on = new Uint8Array(mixOfCell.length * 2)
    for (const k of tris) {
      on[k] = 1
      mask[k >> 1].alpha = 255
    }
    const shell = buildProjectedShell(field, inner + lift, outer + lift, mask, chamfer, {
      ...shellOptions,
      foldGuide,
      ...(splits ? { triangles: { diag: splits.diag, on } } : {}),
    })
    if (!shell) continue
    const list = perMix.get(mix) ?? []
    list.push(shell)
    perMix.set(mix, list)
  }

  const result = new Map<number, THREE.BufferGeometry>()
  for (const [mix, geoms] of perMix) {
    if (geoms.length === 1) {
      result.set(mix, geoms[0])
      continue
    }
    const merged = mergeGeometries(geoms, false)
    for (const g of geoms) g.dispose()
    if (merged) result.set(mix, merged)
  }
  return result
}

/**
 * Full-color textured shell. Pass the sticker's resolved stack `layer` when
 * it shares the model with other stickers: opaque cells then ride the offset
 * stack (lifted by lower stickers covering that surface point). Resolve the
 * stack once for every sticker rather than once per shell.
 */
export async function buildProjectedTexturedShell(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  layer?: ResolvedStackLayer,
): Promise<THREE.BufferGeometry | null> {
  const { inner, outer } = shellOffsets(sticker)

  if (!layer) {
    const field = projectFieldForSticker(baseGeometry, sticker)
    const mask = await alphaCellMask(sticker.imageDataUrl, field.gridW, field.gridH)
    const cells = Int16Array.from(mask, (m) => (m.alpha >= PRINT_ALPHA_MIN ? 0 : -1))
    const relief = await loadStickerReliefHeights(sticker, field)
    const chamfer = chamferForCells(field, sticker, cells, relief)
    return shellsByMix(field, cells, cellLiftsFor(field, sticker, []), inner, outer, chamfer, { cellWallUv: true }).get(0) ?? null
  }

  const { indices, lifts } = assignmentsForLayer(layer)
  const chamfer = chamferForCells(layer.field, sticker, indices, layer.relief)
  return shellsByMix(layer.field, indices, lifts, inner, outer, chamfer, { cellWallUv: true }).get(0) ?? null
}

/**
 * Filament parts for one sticker from a pre-resolved stack layer
 * (TD/alpha compositing + per-cell offset-stack lift already computed).
 * One closed solid per mix (per stack height), not one block per cell.
 */
export function buildMixPartsFromResolvedLayer(
  layer: ResolvedStackLayer,
): Map<number, THREE.BufferGeometry> {
  const { indices, lifts } = assignmentsForLayer(layer)
  const { inner, outer } = shellOffsets(layer.sticker)
  const chamfer = chamferForCells(layer.field, layer.sticker, indices, layer.relief)
  return shellsByMix(layer.field, indices, lifts, inner, outer, chamfer, undefined, layerSplits(layer))
}
