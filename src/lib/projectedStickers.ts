import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { FilamentMix, Sticker } from '../types'
import { loadImage, matchColorHex, quantizeStickerToPalette } from './color'
import { normalizeStickerMode } from './stickerFrame'
import {
  buildProjectedCellPrism,
  buildProjectedPatch,
  buildProjectedShell,
  projectStickerField,
  shellOffsets,
  stickerProjectionRes,
  type ProjectionField,
  type ProjectionTarget,
} from './stickerProjection'

/** Sample sticker alpha into a grid matching the projection field cells. */
export async function alphaCellMask(
  imageDataUrl: string,
  gridW: number,
  gridH: number,
  threshold = 24,
): Promise<{ alpha: number }[]> {
  const img = await loadImage(imageDataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = gridW
  canvas.height = gridH
  const ctx = canvas.getContext('2d')
  if (!ctx) return Array.from({ length: gridW * gridH }, () => ({ alpha: 255 }))
  ctx.clearRect(0, 0, gridW, gridH)
  ctx.drawImage(img, 0, 0, gridW, gridH)
  const { data } = ctx.getImageData(0, 0, gridW, gridH)
  const mask: { alpha: number }[] = new Array(gridW * gridH)
  for (let i = 0; i < mask.length; i++) {
    const a = data[i * 4 + 3]
    mask[i] = { alpha: a < threshold ? 0 : a }
  }
  return mask
}

export type ProjectFieldOptions = {
  /** Override sticker.projectRes (e.g. ghost preview uses a coarser grid). */
  projectRes?: number
}

/**
 * Single entry for sticker → surface UV field (planar raycast projection).
 * Preview patches and GLB/3MF shells all start here.
 */
export function projectFieldForSticker(
  baseGeometry: THREE.BufferGeometry,
  sticker: ProjectionTarget & { projectRes?: number },
  options?: ProjectFieldOptions,
): ProjectionField {
  const projectRes = options?.projectRes ?? sticker.projectRes
  const { gridW, gridH } = stickerProjectionRes({ ...sticker, projectRes })
  return projectStickerField(baseGeometry, sticker, gridW, gridH)
}

/** Flush preview offset; raise height is applied only on export solids. */
export function previewPatchOffset(ghost = false) {
  return ghost ? 0.06 : 0.04
}

export function previewProjectRes(sticker: { projectRes?: number }, ghost = false) {
  const base = sticker.projectRes ?? 20
  return ghost ? Math.min(base, 16) : Math.max(base, 24)
}

/** Viewer sticker mesh from the same projection field exporters use. */
export function buildProjectedPreviewPatch(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  options?: { ghost?: boolean },
): THREE.BufferGeometry | null {
  const ghost = !!options?.ghost
  const field = projectFieldForSticker(baseGeometry, sticker, {
    projectRes: previewProjectRes(sticker, ghost),
  })
  return buildProjectedPatch(field, previewPatchOffset(ghost))
}

/** Full-color textured shell that follows the mesh surface. */
export async function buildProjectedTexturedShell(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
): Promise<THREE.BufferGeometry | null> {
  const field = projectFieldForSticker(baseGeometry, sticker)
  const mask = await alphaCellMask(sticker.imageDataUrl, field.gridW, field.gridH)
  const { inner, outer } = shellOffsets(sticker)
  return buildProjectedShell(field, inner, outer, mask)
}

/**
 * Filament-mode: one projected prism per opaque quantized cell, grouped by mix index.
 */
export async function buildProjectedMixParts(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  mixes: FilamentMix[],
): Promise<Map<number, THREE.BufferGeometry>> {
  const result = new Map<number, THREE.BufferGeometry>()
  if (mixes.length === 0) return result

  const field = projectFieldForSticker(baseGeometry, sticker)
  const { inner, outer } = shellOffsets(sticker)
  const mode = normalizeStickerMode(sticker.mode)

  if (mode === 'raise') {
    const mask = await alphaCellMask(sticker.imageDataUrl, field.gridW, field.gridH)
    const shell = buildProjectedShell(field, inner, outer, mask)
    if (shell) result.set(0, shell)
    return result
  }

  const indices = await quantizeStickerToPalette(
    sticker.imageDataUrl,
    mixes.map((m) => matchColorHex(m)),
    field.gridW,
    field.gridH,
    Math.min(sticker.maxColors, mixes.length),
  )

  const buckets = new Map<number, THREE.BufferGeometry[]>()
  for (let gy = 0; gy < field.gridH; gy++) {
    for (let gx = 0; gx < field.gridW; gx++) {
      const mi = indices[gy * field.gridW + gx]
      if (mi < 0) continue
      const prism = buildProjectedCellPrism(field, gx, gy, inner, outer)
      if (!prism) continue
      const list = buckets.get(mi) ?? []
      list.push(prism)
      buckets.set(mi, list)
    }
  }

  for (const [mi, geoms] of buckets) {
    if (geoms.length === 1) {
      result.set(mi, geoms[0])
      continue
    }
    const merged = mergeGeometries(geoms, false)
    for (const g of geoms) g.dispose()
    if (merged) result.set(mi, merged)
  }

  return result
}
