import * as THREE from 'three'
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { FilamentMix, Sticker } from '../types'
import { loadImage, matchColorHex, quantizeStickerToPalette } from './color'
import {
  cornerFacingMin,
  nearPlaneLimit,
  ridgeAllowance,
  surfaceDepthLimit,
} from './projectionPolicy'
import { normalizeStickerMode, stickerQuaternion } from './stickerFrame'
import {
  buildProjectedCellPrism,
  buildProjectedPatch,
  buildProjectedShell,
  ensureBoundsTree,
  measureProjectorHalfDepth,
  projectStickerField,
  projectionFrame,
  shellOffsets,
  stickerProjectionRes,
  stickerWrapDeg,
  type ProjectionField,
  type ProjectionFrame,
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
  // Slightly proud of the surface so dense folds don't z-fight the base mesh.
  return ghost ? 0.1 : 0.08
}

export function previewProjectRes(sticker: { projectRes?: number }, ghost = false) {
  const base = sticker.projectRes ?? 20
  return ghost ? Math.min(base, 16) : Math.max(base, 28)
}

/**
 * Decal box depth centered on the sticker plane: enough to reach measured
 * grooves on both sides of the plane, capped so huge stickers stay tractable.
 */
export function previewDecalDepth(maxSurfaceDepth: number) {
  const reach = Math.max(0.6, maxSurfaceDepth + 0.85)
  return Math.min(56, Math.max(2.4, reach * 2))
}

/** True when a Decal UV sits on (or next to) a live field sample. */
function fieldCoversUv(field: ProjectionField, u: number, v: number): boolean {
  const cols = field.gridW + 1
  const i0 = Math.round(THREE.MathUtils.clamp(u, 0, 1) * field.gridW)
  const j0 = Math.round(THREE.MathUtils.clamp(v, 0, 1) * field.gridH)
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      const i = i0 + di
      const j = j0 + dj
      if (i < 0 || j < 0 || i > field.gridW || j > field.gridH) continue
      if (field.hits[j * cols + i]) return true
    }
  }
  return false
}

/**
 * Keep only Decal triangles on the near surface band AND inside the projection
 * field's connected component. Raw DecalGeometry otherwise grabs far walls
 * inside hollow tubes / cabin windows when the box is deep enough for grooves.
 */
function filterDecalToSurfaceBand(
  decal: THREE.BufferGeometry,
  frame: ProjectionFrame,
  maxSurfaceDepth: number,
  wrapDeg: number,
  offset: number,
  field?: ProjectionField | null,
): THREE.BufferGeometry | null {
  const pos = decal.getAttribute('position')
  const uv = decal.getAttribute('uv')
  if (!pos || !uv || pos.count < 3) return null

  const minDot = Math.cos((wrapDeg * Math.PI) / 180)
  const depthLimit = surfaceDepthLimit(maxSurfaceDepth)
  const ridge = ridgeAllowance(maxSurfaceDepth)
  const nearLimit = nearPlaneLimit(maxSurfaceDepth)
  const cornerMin = cornerFacingMin(wrapDeg)
  const positions: number[] = []
  const uvs: number[] = []
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()
  const n = new THREE.Vector3()
  const centroid = new THREE.Vector3()

  const nrm = decal.getAttribute('normal')

  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i)
    b.fromBufferAttribute(pos, i + 1)
    c.fromBufferAttribute(pos, i + 2)
    centroid.copy(a).add(b).add(c).multiplyScalar(1 / 3)
    const depth = frame.origin.dot(frame.z) - centroid.dot(frame.z)
    if (depth > depthLimit || depth < -ridge) continue

    e1.subVectors(b, a)
    e2.subVectors(c, a)
    n.copy(e1).cross(e2).normalize()
    if (n.dot(frame.z) < 0) n.negate()
    const facing = n.dot(frame.z)
    if (facing < minDot) continue
    if (depth < nearLimit && facing < cornerMin) continue

    // Decal v=0 is projector -Y; sticker images / field use v=0 at the top (+frame.y).
    const cu = (uv.getX(i) + uv.getX(i + 1) + uv.getX(i + 2)) / 3
    const cv = 1 - (uv.getY(i) + uv.getY(i + 1) + uv.getY(i + 2)) / 3
    if (field && !fieldCoversUv(field, cu, cv)) continue

    // Offset along the triangle normal (not projector Z) so steep groove walls
    // stay seated on the surface instead of sliding up onto ridges.
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? a : k === 1 ? b : c
      if (nrm) {
        n.fromBufferAttribute(nrm, i + k).normalize()
        if (n.dot(frame.z) < 0) n.negate()
      }
      positions.push(p.x + n.x * offset, p.y + n.y * offset, p.z + n.z * offset)
      uvs.push(uv.getX(i + k), 1 - uv.getY(i + k))
    }
  }

  if (positions.length < 9) return null
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  return geometry
}

function buildDecalPreviewPatch(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  offset: number,
  field: ProjectionField,
): THREE.BufferGeometry | null {
  const frame = projectionFrame(sticker)
  const wrapDeg = stickerWrapDeg(sticker)
  const bvh = ensureBoundsTree(baseGeometry)
  const { maxSurfaceDepth } = measureProjectorHalfDepth(bvh, frame, wrapDeg)
  const depth = previewDecalDepth(maxSurfaceDepth)

  const mesh = new THREE.Mesh(baseGeometry)
  mesh.updateMatrixWorld(true)
  const orientation = new THREE.Euler().setFromQuaternion(
    stickerQuaternion(sticker.normal, sticker.rotation),
  )
  const size = new THREE.Vector3(sticker.width, sticker.height, depth)
  const position = new THREE.Vector3(...sticker.position)

  let decal: THREE.BufferGeometry
  try {
    decal = new DecalGeometry(mesh, position, orientation, size)
  } catch {
    return null
  }
  if ((decal.getAttribute('position')?.count ?? 0) < 3) {
    decal.dispose()
    return null
  }

  const filtered = filterDecalToSurfaceBand(
    decal,
    frame,
    maxSurfaceDepth,
    wrapDeg,
    offset,
    field,
  )
  decal.dispose()
  return filtered
}

/**
 * Viewer sticker mesh.
 *
 * Rock-solid contract: the export projection field always runs first. Preview
 * prefers adaptive-depth DecalGeometry for mesh-conforming triangles, but every
 * Decal triangle is gated by that same field so hollow interiors / windows that
 * the export path rejects cannot appear in the viewer. Falls back to the field
 * patch when Decal is empty or too sparse.
 */
export function buildProjectedPreviewPatch(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  options?: { ghost?: boolean },
): THREE.BufferGeometry | null {
  const ghost = !!options?.ghost
  const offset = previewPatchOffset(ghost)
  const field = projectFieldForSticker(baseGeometry, sticker, {
    projectRes: previewProjectRes(sticker, ghost),
  })
  const fieldPatch = () =>
    buildProjectedPatch(field, offset, undefined, { offsetMode: 'normal' })

  if (field.coverage < 0.12) return fieldPatch()

  const decal = buildDecalPreviewPatch(baseGeometry, sticker, offset, field)
  if (!decal) return fieldPatch()

  const decalVerts = decal.getAttribute('position')?.count ?? 0
  const fieldHits = field.hits.reduce((n, h) => n + (h ? 1 : 0), 0)
  // If field-gating stripped the Decal down to crumbs, prefer the field mesh.
  if (decalVerts < 24 || (fieldHits > 40 && decalVerts < fieldHits * 0.35)) {
    decal.dispose()
    return fieldPatch()
  }
  return decal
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

/**
 * Filament-mode: geometry grouped by mix index.
 * Color mode → one projected prism per opaque quantized cell.
 * Raise mode → one smooth emboss shell per mix region (same quantization).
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
