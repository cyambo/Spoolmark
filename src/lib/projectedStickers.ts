import * as THREE from 'three'
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { FilamentMix, Sticker } from '../types'
import { loadImage, matchColorHex, quantizeStickerToPalette } from './color'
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
  return ghost ? Math.min(base, 16) : Math.max(base, 24)
}

/**
 * Decal box depth centered on the sticker plane: enough to reach measured
 * grooves on both sides of the plane, capped so huge stickers stay tractable.
 */
export function previewDecalDepth(maxSurfaceDepth: number) {
  const reach = Math.max(0.6, maxSurfaceDepth + 0.85)
  return Math.min(56, Math.max(2.4, reach * 2))
}

/**
 * Keep only Decal triangles on the near surface band. Raw DecalGeometry will
 * otherwise grab far walls inside hollow tubes when the box is deep enough for
 * brain-style grooves.
 */
function filterDecalToSurfaceBand(
  decal: THREE.BufferGeometry,
  frame: ProjectionFrame,
  maxSurfaceDepth: number,
  wrapDeg: number,
  offset: number,
): THREE.BufferGeometry | null {
  const pos = decal.getAttribute('position')
  const uv = decal.getAttribute('uv')
  if (!pos || !uv || pos.count < 3) return null

  const minDot = Math.cos((wrapDeg * Math.PI) / 180)
  // Positive depth = into the mesh. Allow ridges that stick out above the
  // sticker plane (negative depth); only reject far-wall punch-through.
  const depthLimit = maxSurfaceDepth * 1.15 + 0.75
  const ridgeAllowance = Math.max(2.5, maxSurfaceDepth * 0.35 + 0.75)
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

  // Near the sticker plane, reject orthogonal walls (right-angle corners / cavity
  // rims). Keep steep triangles deeper in the band — those are groove walls.
  const nearPlaneLimit = Math.max(1.35, maxSurfaceDepth * 0.4)
  const cornerFacingMin = Math.max(minDot, Math.cos((50 * Math.PI) / 180))

  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i)
    b.fromBufferAttribute(pos, i + 1)
    c.fromBufferAttribute(pos, i + 2)
    centroid.copy(a).add(b).add(c).multiplyScalar(1 / 3)
    const depth = frame.origin.dot(frame.z) - centroid.dot(frame.z)
    if (depth > depthLimit || depth < -ridgeAllowance) continue

    e1.subVectors(b, a)
    e2.subVectors(c, a)
    n.copy(e1).cross(e2).normalize()
    if (n.dot(frame.z) < 0) n.negate()
    const facing = n.dot(frame.z)
    if (facing < minDot) continue
    if (depth < nearPlaneLimit && facing < cornerFacingMin) continue

    // Offset along the triangle normal (not projector Z) so steep groove walls
    // stay seated on the surface instead of sliding up onto ridges.
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? a : k === 1 ? b : c
      if (nrm) {
        n.fromBufferAttribute(nrm, i + k).normalize()
        if (n.dot(frame.z) < 0) n.negate()
      }
      positions.push(p.x + n.x * offset, p.y + n.y * offset, p.z + n.z * offset)
      // Decal v=0 is projector -Y; sticker images use v=0 at the top (+frame.y).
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

  const filtered = filterDecalToSurfaceBand(decal, frame, maxSurfaceDepth, wrapDeg, offset)
  decal.dispose()
  return filtered
}

/**
 * Viewer sticker mesh. Prefers adaptive-depth DecalGeometry so convoluted
 * surfaces (brains, flutes) follow real mesh triangles instead of a shredded
 * UV grid; falls back to the export projection field on failure.
 */
export function buildProjectedPreviewPatch(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  options?: { ghost?: boolean },
): THREE.BufferGeometry | null {
  const ghost = !!options?.ghost
  const offset = previewPatchOffset(ghost)
  const decal = buildDecalPreviewPatch(baseGeometry, sticker, offset)
  if (decal) return decal

  const field = projectFieldForSticker(baseGeometry, sticker, {
    projectRes: previewProjectRes(sticker, ghost),
  })
  return buildProjectedPatch(field, offset)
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
