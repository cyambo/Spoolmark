import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Filament, FilamentMix, Sticker } from '../types'
import { loadImage, matchColorHex, quantizeStickerToPalette } from './color'
import { normalizeStickerMode } from './stickerFrame'
import {
  assignmentsForLayer,
  averageStackLift,
  resolveFilamentStack,
  resolveStandardStack,
  type ResolvedStackLayer,
} from './stickerStack'
import {
  buildLogmapPreviewGeometry,
  computeLogmapChart,
  fillProjectionFieldFromLogmap,
} from './logmapStickerPreview'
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
  /**
   * When true (default for async path), fill planar-raycast pinholes from the
   * geometry-central log-map UV chart so export shells follow folds.
   */
  logmapFill?: boolean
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

/**
 * Async field: planar raycast + optional log-map UV fill for groove coverage.
 * Prefer this for export shells; sync `projectFieldForSticker` stays for tests.
 */
export async function projectFieldForStickerAsync(
  baseGeometry: THREE.BufferGeometry,
  sticker: ProjectionTarget &
    Pick<Sticker, 'width' | 'height' | 'rotation' | 'wrapDeg'> & {
      projectRes?: number
    },
  options?: ProjectFieldOptions,
): Promise<ProjectionField> {
  const field = projectFieldForSticker(baseGeometry, sticker, options)
  if (options?.logmapFill === false) return field
  try {
    const chart = await computeLogmapChart(baseGeometry, sticker)
    if (chart) fillProjectionFieldFromLogmap(field, chart, baseGeometry)
  } catch {
    // Keep planar field on WASM / manifold failure.
  }
  return field
}

/** Stack-only preview lift. DecalGeometry is already flush on source tris. */
export function previewPatchOffset(ghost = false) {
  return ghost ? 0 : 0
}

export function previewProjectRes(
  sticker: { projectRes?: number; width?: number; height?: number },
  ghost = false,
) {
  const base = sticker.projectRes ?? 20
  const span = Math.hypot(sticker.width ?? 20, sticker.height ?? 20)
  // Huge footprints need denser UV samples so field gating / export shells
  // don't Swiss-cheese the contact region on folded meshes.
  const sized = Math.min(64, Math.max(base, Math.round(span / 2.2)))
  return ghost ? Math.min(sized, 16) : Math.max(sized, 28)
}

/**
 * Decal box depth centered on the sticker plane: enough to reach measured
 * grooves on both sides of the plane, capped so huge stickers stay tractable.
 */
export function previewDecalDepth(maxSurfaceDepth: number) {
  // DecalGeometry's Z size is the full box depth centered on the sticker plane,
  // so we need ~2× the measured surface band. maxSurfaceDepth is already capped
  // for huge footprints in measureProjectorHalfDepth.
  const full = 2 * (Math.max(0.6, maxSurfaceDepth) + 0.85)
  return Math.min(36, Math.max(2.4, full))
}

/**
 * Viewer sticker mesh (any STL).
 *
 * Primary path: geometry-central log map (WASM) on a face-seeded geodesic
 * neighborhood — source-triangle UVs, so stickers wrap folds without planar
 * box punches.
 *
 * DecalGeometry is intentionally NOT used as a preview fallback: its clip box
 * paints planar membranes across brain sulci / hollow openings (the failure
 * mode users keep hitting). If log-map fails, fall through to the BVH field
 * with log-map UV pinhole fill — still no projector-box membrane.
 */
export async function buildProjectedPreviewPatch(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  options?: { ghost?: boolean; extraOffsetMm?: number },
): Promise<THREE.BufferGeometry | null> {
  const ghost = !!options?.ghost
  const offset = previewPatchOffset(ghost) + Math.max(0, options?.extraOffsetMm ?? 0)

  try {
    const logmap = await buildLogmapPreviewGeometry(baseGeometry, sticker, {
      extraOffsetMm: offset,
    })
    if (logmap) {
      logmap.userData.previewSource = 'logmap'
      return logmap
    }
  } catch {
    // WASM / manifold failure — fall through to field (never Decal).
  }

  // No DecalGeometry fallback — that path spans air across folds.
  const field = await projectFieldForStickerAsync(baseGeometry, sticker, {
    projectRes: previewProjectRes(sticker, ghost),
  })
  const patch = buildProjectedPatch(field, Math.max(0.05, offset), undefined, {
    offsetMode: 'normal',
  })
  if (patch) patch.userData.previewSource = 'field'
  return patch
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
  if (!stack || stack.stickers.length <= 1) {
    const field = await projectFieldForStickerAsync(baseGeometry, sticker)
    const mask = await alphaCellMask(sticker.imageDataUrl, field.gridW, field.gridH)
    const { inner, outer } = shellOffsets(sticker)
    return buildProjectedShell(field, inner, outer, mask)
  }

  const layers = await resolveStandardStack({
    baseGeometry,
    stickers: stack.stickers,
    objectColorHex: stack.objectColorHex,
  })
  const index = stack.stickers.findIndex((s) => s.id === sticker.id)
  if (index < 0) return null
  const layer = layers[index]
  const lower = layers.slice(0, index)
  const { indices, lifts } = assignmentsForLayer(layer, lower)
  const { inner, outer } = shellOffsets(sticker)

  const geoms: THREE.BufferGeometry[] = []
  for (let gy = 0; gy < layer.field.gridH; gy++) {
    for (let gx = 0; gx < layer.field.gridW; gx++) {
      const i = gy * layer.field.gridW + gx
      if (indices[i] < 0) continue
      const lift = lifts[i]
      const prism = buildProjectedCellPrism(
        layer.field,
        gx,
        gy,
        inner + lift,
        outer + lift,
      )
      if (prism) geoms.push(prism)
    }
  }
  if (geoms.length === 0) return null
  if (geoms.length === 1) return geoms[0]
  const merged = mergeGeometries(geoms, false)
  for (const g of geoms) g.dispose()
  return merged
}

/**
 * Build per-mix alpha masks from a quantized index grid (raise multi-mix shells).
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

function mergeMixBuckets(
  buckets: Map<number, THREE.BufferGeometry[]>,
  result: Map<number, THREE.BufferGeometry>,
) {
  for (const [mi, geoms] of buckets) {
    if (geoms.length === 1) {
      result.set(mi, geoms[0])
      continue
    }
    const merged = mergeGeometries(geoms, false)
    for (const g of geoms) g.dispose()
    if (merged) result.set(mi, merged)
  }
}

/**
 * Build filament mix parts for one sticker from a pre-resolved stack layer
 * (TD/alpha compositing + per-cell offset-stack lift already computed).
 */
export function buildMixPartsFromResolvedLayer(
  layer: ResolvedStackLayer,
  lowerLayers: ResolvedStackLayer[],
): Map<number, THREE.BufferGeometry> {
  const result = new Map<number, THREE.BufferGeometry>()
  const { indices, lifts } = assignmentsForLayer(layer, lowerLayers)
  const { inner, outer } = shellOffsets(layer.sticker)
  const mode = normalizeStickerMode(layer.sticker.mode)

  // Raise without anything underneath can stay a smooth shell per mix.
  if (mode === 'raise' && lowerLayers.length === 0) {
    for (const [mi, mask] of masksByMixIndex(indices, layer.field.gridW, layer.field.gridH)) {
      const shell = buildProjectedShell(layer.field, inner, outer, mask)
      if (shell) result.set(mi, shell)
    }
    return result
  }

  const buckets = new Map<number, THREE.BufferGeometry[]>()
  for (let gy = 0; gy < layer.field.gridH; gy++) {
    for (let gx = 0; gx < layer.field.gridW; gx++) {
      const i = gy * layer.field.gridW + gx
      const mi = indices[i]
      if (mi < 0) continue
      const lift = lifts[i]
      const prism = buildProjectedCellPrism(
        layer.field,
        gx,
        gy,
        inner + lift,
        outer + lift,
      )
      if (!prism) continue
      const list = buckets.get(mi) ?? []
      list.push(prism)
      buckets.set(mi, list)
    }
  }
  mergeMixBuckets(buckets, result)
  return result
}

/**
 * Filament-mode: geometry grouped by mix index.
 * With `stack`, resolves TD/alpha over lower stickers and offset-stacks shells.
 * Without stack (legacy): quantize over object-apparent mixes only, no lift.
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
  const result = new Map<number, THREE.BufferGeometry>()
  if (mixes.length === 0 && !stack) return result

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
    if (index < 0) return result
    return buildMixPartsFromResolvedLayer(resolved[index], resolved.slice(0, index))
  }

  const field = await projectFieldForStickerAsync(baseGeometry, sticker)
  const { inner, outer } = shellOffsets(sticker)
  const mode = normalizeStickerMode(sticker.mode)

  const indices = await quantizeStickerToPalette(
    sticker.imageDataUrl,
    mixes.map((m) => matchColorHex(m)),
    field.gridW,
    field.gridH,
    Math.min(sticker.maxColors, mixes.length),
  )

  if (mode === 'raise') {
    for (const [mi, mask] of masksByMixIndex(indices, field.gridW, field.gridH)) {
      const shell = buildProjectedShell(field, inner, outer, mask)
      if (shell) result.set(mi, shell)
    }
    return result
  }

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
  mergeMixBuckets(buckets, result)
  return result
}

/** Preview offset helper when lower stack layers are already resolved. */
export function previewStackExtraOffset(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  lowerLayers: ResolvedStackLayer[],
  ghost = false,
): number {
  if (lowerLayers.length === 0) return 0
  const field = projectFieldForSticker(baseGeometry, sticker, {
    projectRes: previewProjectRes(sticker, ghost),
  })
  return averageStackLift(field, lowerLayers)
}
