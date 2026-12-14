import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { foldTouchedCells } from './foldSafeOffset'
import type { Filament, FilamentMix, Sticker } from '../types'
import { matchColorHex, quantizeStickerToPalette } from './color'
import {
  assignmentsForLayer,
  cellLiftsFor,
  riserCells,
  stickerLifts,
  type StickerRiser,
  loadImageData,
  sampleImageData,
  resolveFilamentStack,
  resolveStandardStack,
  type ResolvedStackLayer,
} from './stickerStack'
import { type ShellChamfer, shellChamferFor, stickerChamfer } from './stickerChamferGeometry'
import {
  type ProjectionField,
  type ProjectionTarget,
  projectStickerFieldCached,
  stickerProjectionRes,
} from './stickerProjection'
import {
  buildProjectedPatch,
  buildProjectedShell,
  shellOffsets,
  stickerFoldGuide,
} from './stickerShell'

/**
 * Alpha masks by (image, grid, threshold), least recently used first. The
 * viewer rebuilds a sticker's preview on every thickness or chamfer slider
 * step, and decoding the image and reading it back through a canvas each
 * time was most of that rebuild. Masks are shared: callers must not mutate them.
 */
const maskCache = new Map<string, Promise<readonly { alpha: number }[]>>()
const MASK_CACHE_SIZE = 32
const maskImageIds = new Map<string, number>()
let nextMaskImageId = 1

/** Sample sticker alpha into a grid matching the projection field cells (shared; read only). */
export function alphaCellMask(
  imageDataUrl: string,
  gridW: number,
  gridH: number,
  threshold = 24,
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
  while (maskCache.size > MASK_CACHE_SIZE) maskCache.delete(maskCache.keys().next().value!)
  return pending
}

/**
 * Each cell's alpha at its centre pixel: exactly how the stack resolve (and
 * so the 3MF) decides which cells print. Shrinking the image to the grid
 * averaged each cell instead; on sharp edges (a checker's squares) a cell
 * could average over the cutoff with a clear centre, or under it with a solid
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
 * Most cells along the width the hover ghost samples. Up to this the ghost
 * uses the placed sticker's own grid (same field, same look, and the click
 * reuses the cached field); past it, a coarser grid keeps hovering fast.
 */
export const GHOST_GRID = 64

/** Grid override for the hover ghost: none when its own grid is fine enough. */
export function ghostGridOverride(sticker: ProjectionTarget & { cellMm?: number }): number | undefined {
  return stickerProjectionRes(sticker).gridW > GHOST_GRID ? GHOST_GRID : undefined
}

export function projectFieldForSticker(
  baseGeometry: THREE.BufferGeometry,
  sticker: ProjectionTarget & { cellMm?: number },
  options?: ProjectFieldOptions,
): ProjectionField {
  return projectStickerFieldCached(baseGeometry, sticker, options?.gridOverride)
}

export type PreviewPatchOptions = {
  ghost?: boolean
  extraOffsetMm?: number
  /** Lower stack layers: each sample rides the same lift the export gives it. */
  lowerLayers?: ResolvedStackLayer[]
  /**
   * The cells that print (gridW * gridH), from the resolved layer; used in
   * place of the image's alpha mask when it matches this field's grid.
   */
  cellMask?: readonly { alpha: number }[]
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
 * top, the riser it sits on (drawn in the object's colour), or null.
 */
export async function buildProjectedPreviewParts(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  options?: PreviewPatchOptions,
): Promise<{ patch: THREE.BufferGeometry | null; riser: THREE.BufferGeometry | null }> {
  const ghost = !!options?.ghost
  const gridOverride = ghost ? ghostGridOverride(sticker) : undefined
  const field = projectFieldForSticker(baseGeometry, sticker, { gridOverride })
  const extra = Math.max(0, options?.extraOffsetMm ?? 0)
  const { inner, outer } = shellOffsets(sticker)
  // The alpha mask picks the cells that print (centre samples, as the export)
  // and so the tops, walls and raise chamfer. Without a canvas (tests),
  // every cell counts.
  let mask: readonly { alpha: number }[] | undefined
  if (options?.cellMask?.length === field.gridW * field.gridH) {
    mask = options.cellMask
  } else {
    try {
      mask = await alphaCellMask(sticker.imageDataUrl, field.gridW, field.gridH)
    } catch {
      mask = undefined
    }
  }
  const printed = (i: number) => !mask || mask[i].alpha >= 24
  // A raise chamfer slopes the top the viewer draws; an inset's is under the
  // surface.
  let vertexDrop: Float32Array | undefined
  if (mask && stickerChamfer(sticker)?.side === 'outer') {
    vertexDrop = shellChamferFor(field, sticker, printed, 'edge')?.drop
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
    return !!cell && cell.alpha >= 24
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
): ShellChamfer | null {
  return shellChamferFor(field, sticker, (i) => mixOfCell[i] >= 0)
}

/**
 * Group cells by (mix, lift) and extrude each group into one closed shell.
 * Cells with mix < 0 are empty. Returns geometry per mix index.
 * `chamfer` (from chamferForCells over the whole sticker) bevels the outline;
 * every group shares it, so walls between colours still meet.
 */
export function shellsByMix(
  field: ProjectionField,
  mixOfCell: Int16Array,
  liftOfCell: Float32Array | null,
  inner: number,
  outer: number,
  chamfer?: ShellChamfer | null,
  shellOptions?: Parameters<typeof buildProjectedShell>[5],
): Map<number, THREE.BufferGeometry> {
  const groups = new Map<string, { mix: number; lift: number; cells: number[] }>()
  for (let i = 0; i < mixOfCell.length; i++) {
    const mix = mixOfCell[i]
    if (mix < 0) continue
    const lift = liftOfCell ? Math.round(liftOfCell[i] * 1000) / 1000 : 0
    const key = `${mix}:${lift}`
    let g = groups.get(key)
    if (!g) {
      g = { mix, lift, cells: [] }
      groups.set(key, g)
    }
    g.cells.push(i)
  }

  // One guide for every group, so walls between colours and lifts still meet.
  const foldGuide =
    shellOptions?.foldGuide !== undefined
      ? shellOptions.foldGuide
      : stickerFoldGuide(field, inner, outer, liftOfCell)
  const perMix = new Map<number, THREE.BufferGeometry[]>()
  for (const { mix, lift, cells } of groups.values()) {
    const mask: { alpha: number }[] = Array.from({ length: mixOfCell.length }, () => ({ alpha: 0 }))
    for (const i of cells) mask[i].alpha = 255
    const shell = buildProjectedShell(field, inner + lift, outer + lift, mask, chamfer, {
      ...shellOptions,
      foldGuide,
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
 * Full-color textured shell. When `stack` is provided, opaque cells ride an
 * offset stack (lifted by lower stickers covering that surface point).
 */
export async function buildProjectedTexturedShell(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  stack?: { stickers: Sticker[]; objectColorHex: string },
): Promise<THREE.BufferGeometry | null> {
  const { inner, outer } = shellOffsets(sticker)

  if (!stack || stack.stickers.length <= 1) {
    const field = projectFieldForSticker(baseGeometry, sticker)
    const mask = await alphaCellMask(sticker.imageDataUrl, field.gridW, field.gridH)
    const cells = Int16Array.from(mask, (m) => (m.alpha >= 24 ? 0 : -1))
    const chamfer = chamferForCells(field, sticker, cells)
    return shellsByMix(field, cells, cellLiftsFor(field, sticker, []), inner, outer, chamfer, { cellWallUv: true }).get(0) ?? null
  }

  const layers = await resolveStandardStack({
    baseGeometry,
    stickers: stack.stickers,
    objectColorHex: stack.objectColorHex,
  })
  const index = stack.stickers.findIndex((s) => s.id === sticker.id)
  if (index < 0) return null
  const layer = layers[index]
  const { indices, lifts } = assignmentsForLayer(layer)
  const chamfer = chamferForCells(layer.field, sticker, indices)
  return shellsByMix(layer.field, indices, lifts, inner, outer, chamfer, { cellWallUv: true }).get(0) ?? null
}

/**
 * Build per-mix alpha masks from a quantized index grid.
 * Cells with index < 0 (transparent) are off in every mask.
 */
export function masksByMixIndex(
  indices: Int16Array,
  gridW: number,
  gridH: number,
): Map<number, { alpha: number }[]> {
  const used = new Set<number>()
  for (let i = 0; i < indices.length; i++) {
    if (indices[i] >= 0) used.add(indices[i])
  }
  const out = new Map<number, { alpha: number }[]>()
  for (const mi of used) {
    const mask = new Array<{ alpha: number }>(gridW * gridH)
    for (let i = 0; i < mask.length; i++) {
      mask[i] = { alpha: indices[i] === mi ? 255 : 0 }
    }
    out.set(mi, mask)
  }
  return out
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
  const chamfer = chamferForCells(layer.field, layer.sticker, indices)
  return shellsByMix(layer.field, indices, lifts, inner, outer, chamfer)
}

/**
 * Filament-mode: geometry grouped by mix index.
 * With `stack`, resolves TD/alpha over lower stickers and offset-stacks shells.
 * Without stack: quantize over object-apparent mixes only (laps still lift).
 */
export async function buildProjectedMixParts(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  mixes: FilamentMix[],
  stack?: {
    stickers: Sticker[]
    filaments: Filament[]
    objectFilament: Filament | null
    /** Precomputed full stack; avoids N re-resolves during export. */
    resolved?: ResolvedStackLayer[]
  },
): Promise<Map<number, THREE.BufferGeometry>> {
  if (mixes.length === 0 && !stack) return new Map()

  if (stack) {
    const resolved =
      stack.resolved ??
      (await resolveFilamentStack({
        baseGeometry,
        stickers: stack.stickers,
        filaments: stack.filaments,
        objectFilament: stack.objectFilament,
      }))
    const index = stack.stickers.findIndex((s) => s.id === sticker.id)
    if (index < 0) return new Map()
    return buildMixPartsFromResolvedLayer(resolved[index])
  }

  const field = projectFieldForSticker(baseGeometry, sticker)
  const { inner, outer } = shellOffsets(sticker)
  const indices = await quantizeStickerToPalette(
    sticker.imageDataUrl,
    mixes.map((m) => matchColorHex(m)),
    field.gridW,
    field.gridH,
    Math.min(sticker.maxColors, mixes.length),
  )
  const chamfer = chamferForCells(field, sticker, indices)
  return shellsByMix(field, indices, cellLiftsFor(field, sticker, []), inner, outer, chamfer)
}
