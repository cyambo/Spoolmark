import * as THREE from 'three'
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Filament, FilamentMix, Sticker } from '../types'
import { loadImage, matchColorHex, quantizeStickerToPalette } from './color'
import {
  cornerFacingMin,
  nearPlaneLimit,
  ridgeAllowance,
  surfaceDepthLimit,
} from './projectionPolicy'
import { normalizeStickerMode, stickerQuaternion } from './stickerFrame'
import {
  assignmentsForLayer,
  averageStackLift,
  resolveFilamentStack,
  resolveStandardStack,
  type ResolvedStackLayer,
} from './stickerStack'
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
  // Geometric lift above the surface. Soft polygonOffset alone is not enough on
  // SwiftShader / dense meshes — stickers otherwise fail the depth test and vanish.
  return ghost ? 0.55 : 0.65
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

/** True when a Decal UV sits on (or next to) a live field sample. */
function fieldCoversUv(
  field: ProjectionField,
  u: number,
  v: number,
  radius = 1,
): boolean {
  const cols = field.gridW + 1
  const i0 = Math.round(THREE.MathUtils.clamp(u, 0, 1) * field.gridW)
  const j0 = Math.round(THREE.MathUtils.clamp(v, 0, 1) * field.gridH)
  for (let dj = -radius; dj <= radius; dj++) {
    for (let di = -radius; di <= radius; di++) {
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
  fieldRadius = 2,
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

  // Drop Decal tris that bridge across grooves / cut through volume — those
  // show up as the flat colored slabs and "shreds" on brain-like meshes.
  // Keep this loose enough that real sulcus wall tris on brain meshes survive.
  const maxEdge = Math.max(4.5, maxSurfaceDepth * 1.15 + 2.5)

  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i)
    b.fromBufferAttribute(pos, i + 1)
    c.fromBufferAttribute(pos, i + 2)
    centroid.copy(a).add(b).add(c).multiplyScalar(1 / 3)
    const depth = frame.origin.dot(frame.z) - centroid.dot(frame.z)
    if (depth > depthLimit || depth < -ridge) continue

    const ab = a.distanceTo(b)
    const bc = b.distanceTo(c)
    const ca = c.distanceTo(a)
    if (ab > maxEdge || bc > maxEdge || ca > maxEdge) continue

    // All three verts must sit in the near band — centroid-only lets a tri
    // span from a ridge into a far wall and still pass.
    const da = frame.origin.dot(frame.z) - a.dot(frame.z)
    const db = frame.origin.dot(frame.z) - b.dot(frame.z)
    const dc = frame.origin.dot(frame.z) - c.dot(frame.z)
    if (
      da > depthLimit ||
      db > depthLimit ||
      dc > depthLimit ||
      da < -ridge ||
      db < -ridge ||
      dc < -ridge
    ) {
      continue
    }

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
    if (field && !fieldCoversUv(field, cu, cv, fieldRadius)) continue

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

/**
 * Preview from the model's own triangles with planar projector UVs.
 * DecalGeometry clips a box through concave folds and shreds organic meshes
 * (brain sulci); source tris follow the surface exactly.
 */
function buildMeshClipPreviewPatch(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  offset: number,
  maxSurfaceDepth: number,
): THREE.BufferGeometry | null {
  const frame = projectionFrame(sticker)
  const wrapDeg = stickerWrapDeg(sticker)
  const posAttr = baseGeometry.getAttribute('position')
  if (!posAttr || posAttr.count < 3) return null
  const index = baseGeometry.getIndex()
  const minDot = Math.cos((wrapDeg * Math.PI) / 180)
  const depthLimit = surfaceDepthLimit(maxSurfaceDepth)
  const ridge = ridgeAllowance(maxSurfaceDepth)
  const nearLimit = nearPlaneLimit(maxSurfaceDepth)
  const cornerMin = cornerFacingMin(wrapDeg)
  const hw = frame.width * 0.5
  const hh = frame.height * 0.5
  // Slight UV pad so edge tris aren't dropped when the centroid sits inside.
  const pad = 0.04

  const positions: number[] = []
  const uvs: number[] = []
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()
  const n = new THREE.Vector3()
  const centroid = new THREE.Vector3()
  const verts = [a, b, c]

  const triCount = index ? index.count / 3 : Math.floor(posAttr.count / 3)
  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
    a.fromBufferAttribute(posAttr, i0)
    b.fromBufferAttribute(posAttr, i1)
    c.fromBufferAttribute(posAttr, i2)
    centroid.copy(a).add(b).add(c).multiplyScalar(1 / 3)

    const depth = frame.origin.dot(frame.z) - centroid.dot(frame.z)
    if (depth > depthLimit || depth < -ridge) continue

    e1.subVectors(b, a)
    e2.subVectors(c, a)
    n.copy(e1).cross(e2)
    if (n.lengthSq() < 1e-12) continue
    n.normalize()
    if (n.dot(frame.z) < 0) n.negate()
    const facing = n.dot(frame.z)
    if (facing < minDot) continue
    if (depth < nearLimit && facing < cornerMin) continue
    // Skip degenerate / cut-plane spanning tris that stretch across the mesh.
    const maxE = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a))
    if (maxE > Math.max(frame.width, frame.height) * 0.85) continue

    const cu =
      (centroid.x - frame.origin.x) * frame.x.x +
      (centroid.y - frame.origin.y) * frame.x.y +
      (centroid.z - frame.origin.z) * frame.x.z
    const cv =
      (centroid.x - frame.origin.x) * frame.y.x +
      (centroid.y - frame.origin.y) * frame.y.y +
      (centroid.z - frame.origin.z) * frame.y.z
    if (Math.abs(cu) > hw * (1 + pad) || Math.abs(cv) > hh * (1 + pad)) continue

    let inside = 0
    const triUv: number[] = []
    let reject = false
    for (const p of verts) {
      const d = frame.origin.dot(frame.z) - p.dot(frame.z)
      if (d > depthLimit + 0.35 || d < -ridge - 0.35) {
        reject = true
        break
      }
      const lx =
        (p.x - frame.origin.x) * frame.x.x +
        (p.y - frame.origin.y) * frame.x.y +
        (p.z - frame.origin.z) * frame.x.z
      const ly =
        (p.x - frame.origin.x) * frame.y.x +
        (p.y - frame.origin.y) * frame.y.y +
        (p.z - frame.origin.z) * frame.y.z
      const u = lx / frame.width + 0.5
      const v = 0.5 - ly / frame.height
      if (u >= -pad && u <= 1 + pad && v >= -pad && v <= 1 + pad) inside++
      triUv.push(u, v)
    }
    if (reject || inside < 2) continue

    for (let k = 0; k < 3; k++) {
      const p = verts[k]
      positions.push(p.x + n.x * offset, p.y + n.y * offset, p.z + n.z * offset)
      uvs.push(triUv[k * 2], triUv[k * 2 + 1])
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
  const { maxSurfaceDepth, bimodal, oversized } = measureProjectorHalfDepth(
    bvh,
    frame,
    wrapDeg,
  )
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

  // Field-gate only for hollow/bimodal shells. On brain-like continuous folds
  // the field has sulcus holes; gating the Decal to match them re-shreds the
  // preview even when the Decal itself reaches the grooves.
  const gateField = bimodal ? field : null
  const filtered = filterDecalToSurfaceBand(
    decal,
    frame,
    maxSurfaceDepth,
    wrapDeg,
    offset,
    gateField,
  )
  decal.dispose()
  return filtered
}

/**
 * Viewer sticker mesh.
 *
 * Export always uses the raycast field. Preview prefers clipping the model's
 * own triangles with planar UVs (follows folds without Decal shredding). Falls
 * back to the field patch when the clip is empty/sparse. Huge footprints stay
 * on the field path to avoid through-mesh slabs.
 */
export function buildProjectedPreviewPatch(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
  options?: { ghost?: boolean; extraOffsetMm?: number },
): THREE.BufferGeometry | null {
  const ghost = !!options?.ghost
  const offset = previewPatchOffset(ghost) + Math.max(0, options?.extraOffsetMm ?? 0)
  const field = projectFieldForSticker(baseGeometry, sticker, {
    projectRes: previewProjectRes(sticker, ghost),
  })
  const fieldPatch = () =>
    buildProjectedPatch(field, offset, undefined, { offsetMode: 'normal' })

  if (field.coverage < 0.12) return fieldPatch()

  const measured = measureProjectorHalfDepth(
    ensureBoundsTree(baseGeometry),
    projectionFrame(sticker),
    stickerWrapDeg(sticker),
  )
  if (measured.oversized) return fieldPatch()

  const clipped = buildMeshClipPreviewPatch(
    baseGeometry,
    sticker,
    offset,
    measured.maxSurfaceDepth,
  )
  if (!clipped) return fieldPatch()

  const clipVerts = clipped.getAttribute('position')?.count ?? 0
  if (clipVerts < 24) {
    clipped.dispose()
    return fieldPatch()
  }
  return clipped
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
    const field = projectFieldForSticker(baseGeometry, sticker)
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
