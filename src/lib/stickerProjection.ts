import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import type { StickerMapping } from '../types'
import { stickerBasis } from './stickerFrame'
import { projectCellSmooth, projectGrid } from './stickerProject'
import { wrapGrid, wrapOverlapLayers } from './stickerWrap'

export interface ProjectionFrame {
  origin: THREE.Vector3
  x: THREE.Vector3
  y: THREE.Vector3
  z: THREE.Vector3
  width: number
  height: number
}

export interface ProjectedHit {
  point: THREE.Vector3
  normal: THREE.Vector3
  u: number
  v: number
  dist: number
}

export interface ProjectionField {
  gridW: number
  gridH: number
  hits: (ProjectedHit | null)[]
  coverage: number
  wrapDeg: number
  cellW: number
  cellH: number
  /** Sticker-plane normal — preview patches offset along this for continuity on rough meshes. */
  projectorZ: [number, number, number]
  /** How the field was made: laid along the surface, or projected along the normal. */
  mapping: StickerMapping
  /**
   * Wrap only: per cell (gridW * gridH), how many layers of this same sticker
   * it laps over (0 = sits on the model). Printed and previewed that many
   * layers up.
   */
  overlapLayer?: Uint8Array
}


export function stickerMapping(sticker: { mapping?: StickerMapping }): StickerMapping {
  return sticker.mapping === 'wrap' ? 'wrap' : 'project'
}

export interface ProjectionTarget {
  position: [number, number, number]
  normal: [number, number, number]
  rotation: number
  width: number
  height: number
  wrapDeg?: number
  mapping?: StickerMapping
  /** Wrap only: stop where the surface turns past 90° from the placement normal. */
  noWrapBack?: boolean
}


export function stickerWrapDeg(sticker: { wrapDeg?: number }): number {
  // Projected rays only meet surfaces that face the sticker, so 90° keeps all
  // of them (older projects saved up to 180°, which means the same).
  const value = sticker.wrapDeg ?? 90
  return Math.max(20, Math.min(90, Number.isFinite(value) ? value : 90))
}

/** Default printed cell size (mm): one colour sample ≈ one 0.4 mm nozzle line. */
export const DEFAULT_CELL_MM = 0.4
/** Upper bound on grid cells per side so huge stickers stay tractable. */
export const MAX_GRID = 256

export function stickerCellMm(sticker: { cellMm?: number }): number {
  const v = sticker.cellMm ?? DEFAULT_CELL_MM
  return Math.max(0.1, Math.min(5, Number.isFinite(v) ? v : DEFAULT_CELL_MM))
}

/**
 * Projection grid for a sticker: cells of `cellMm` (default 0.4 mm), so colour
 * detail is set in millimetres, not by an arbitrary sample count. `gridOverride`
 * fixes the cell count along the width (tests / coarse previews).
 */
export function stickerProjectionRes(
  sticker: { width: number; height: number; cellMm?: number },
  gridOverride?: number,
) {
  const clampGrid = (n: number) => Math.max(6, Math.min(MAX_GRID, Math.round(n)))
  if (gridOverride != null) {
    const gridW = clampGrid(gridOverride)
    const gridH = clampGrid(gridW * (sticker.height / Math.max(sticker.width, 0.001)))
    return { gridW, gridH }
  }
  const cell = stickerCellMm(sticker)
  return {
    gridW: clampGrid(Math.ceil(sticker.width / cell)),
    gridH: clampGrid(Math.ceil(sticker.height / cell)),
  }
}

export function projectionFrame(target: ProjectionTarget): ProjectionFrame {
  const { x, y, z } = stickerBasis(new THREE.Vector3(...target.normal))
  if (target.rotation) {
    const spin = new THREE.Quaternion().setFromAxisAngle(z, target.rotation)
    x.applyQuaternion(spin)
    y.applyQuaternion(spin)
  }
  return {
    origin: new THREE.Vector3(...target.position),
    x,
    y,
    z,
    width: target.width,
    height: target.height,
  }
}

export function ensureBoundsTree(geometry: THREE.BufferGeometry): MeshBVH {
  const tagged = geometry as THREE.BufferGeometry & { boundsTree?: MeshBVH }
  if (tagged.boundsTree) return tagged.boundsTree
  const bvh = new MeshBVH(geometry)
  tagged.boundsTree = bvh
  return bvh
}

/** Index of grid vertex (i, j) in a field's row-major `hits`. */
export function vertIndex(gridW: number, i: number, j: number) {
  return j * (gridW + 1) + i
}

/**
 * Build a regular UV → surface field by parallel projection from the sticker
 * plane. Preview patches and printable shells share this field.
 */
export function projectStickerField(
  geometry: THREE.BufferGeometry,
  target: ProjectionTarget,
  gridW: number,
  gridH: number,
): ProjectionField {
  if (stickerMapping(target) === 'wrap') return wrapStickerField(geometry, target, gridW, gridH)
  const frame = projectionFrame(target)
  const bvh = ensureBoundsTree(geometry)
  const wrapDeg = stickerWrapDeg(target)
  const xs = Array.from({ length: gridW + 1 }, (_, i) => (i / gridW - 0.5) * frame.width)
  const ys = Array.from({ length: gridH + 1 }, (_, j) => (0.5 - j / gridH) * frame.height)
  const minFacing = Math.max(1e-3, Math.cos((wrapDeg * Math.PI) / 180))
  const samples = projectGrid(bvh, frame, xs, ys, minFacing)
  const hits: (ProjectedHit | null)[] = samples.map((sample, k) => {
    if (!sample) return null
    return {
      point: sample.point,
      normal: sample.normal,
      u: (k % (gridW + 1)) / gridW,
      v: Math.floor(k / (gridW + 1)) / gridH,
      dist: frame.origin.distanceTo(sample.point),
    }
  })
  const kept = hits.reduce((n, hit) => n + (hit ? 1 : 0), 0)
  return {
    gridW,
    gridH,
    hits,
    coverage: kept / hits.length,
    wrapDeg,
    cellW: frame.width / gridW,
    cellH: frame.height / gridH,
    projectorZ: [frame.z.x, frame.z.y, frame.z.z],
    mapping: 'project',
  }
}

/** Wrap mapping: walk the sticker grid over the surface (see stickerWrap.ts). */
function wrapStickerField(
  geometry: THREE.BufferGeometry,
  target: ProjectionTarget,
  gridW: number,
  gridH: number,
): ProjectionField {
  const frame = projectionFrame(target)
  const bvh = ensureBoundsTree(geometry)
  const xs = Array.from({ length: gridW + 1 }, (_, i) => (i / gridW - 0.5) * frame.width)
  const ys = Array.from({ length: gridH + 1 }, (_, j) => (0.5 - j / gridH) * frame.height)
  const samples = wrapGrid(bvh, frame.origin, frame, xs, ys, { stopAtBack: !!target.noWrapBack })
  const hits: (ProjectedHit | null)[] = samples.map((sample, k) => {
    if (!sample) return null
    const i = k % (gridW + 1)
    const j = Math.floor(k / (gridW + 1))
    return {
      point: sample.point,
      normal: sample.normal,
      u: i / gridW,
      v: j / gridH,
      dist: frame.origin.distanceTo(sample.point),
    }
  })
  const kept = hits.reduce((n, hit) => n + (hit ? 1 : 0), 0)
  return {
    gridW,
    gridH,
    hits,
    coverage: kept / hits.length,
    wrapDeg: stickerWrapDeg(target),
    cellW: frame.width / gridW,
    cellH: frame.height / gridH,
    projectorZ: [frame.z.x, frame.z.y, frame.z.z],
    mapping: 'wrap',
    overlapLayer: wrapOverlapLayers(hits, gridW, gridH, frame.width, frame.height),
  }
}

export type WrapSideAngles = { left: number; right: number; top: number; bottom: number }

/**
 * How far round a field goes on each side of the sticker: the largest angle
 * (degrees) between a sample's normal and the placement normal, per side
 * (left / right / top / bottom of the image). 90 or more means that side runs
 * round onto the back of the model.
 */
export function wrapSideAngles(field: ProjectionField): WrapSideAngles {
  const z = new THREE.Vector3(...field.projectorZ).normalize()
  const out: WrapSideAngles = { left: 0, right: 0, top: 0, bottom: 0 }
  const cols = field.gridW + 1
  field.hits.forEach((hit, k) => {
    if (!hit) return
    // Offsets from the centre in mm, so a long sticker's ends count as its ends.
    const du = ((k % cols) / field.gridW - 0.5) * field.cellW * field.gridW
    const dv = (0.5 - Math.floor(k / cols) / field.gridH) * field.cellH * field.gridH
    const deg = (Math.acos(THREE.MathUtils.clamp(hit.normal.dot(z), -1, 1)) * 180) / Math.PI
    const side: keyof WrapSideAngles =
      Math.abs(du) >= Math.abs(dv) ? (du < 0 ? 'left' : 'right') : dv > 0 ? 'top' : 'bottom'
    if (deg > out[side]) out[side] = deg
  })
  return out
}

type FieldCacheEntry = { key: string; field: ProjectionField }
const fieldCache = new WeakMap<THREE.BufferGeometry, FieldCacheEntry[]>()
const FIELD_CACHE_SIZE = 24

/**
 * The one sticker → surface field used by the preview, the stack resolver and
 * every export. Cached per geometry + placement so preview and export share
 * identical samples and slider drags that don't move the sticker are free.
 * Treat the returned field as read-only.
 */
export function projectStickerFieldCached(
  geometry: THREE.BufferGeometry,
  sticker: ProjectionTarget & { cellMm?: number },
  gridOverride?: number,
): ProjectionField {
  const { gridW, gridH } = stickerProjectionRes(sticker, gridOverride)
  const key = JSON.stringify([
    sticker.position,
    sticker.normal,
    sticker.rotation,
    sticker.width,
    sticker.height,
    stickerWrapDeg(sticker),
    stickerMapping(sticker),
    stickerMapping(sticker) === 'wrap' && !!sticker.noWrapBack,
    gridW,
    gridH,
  ])
  let entries = fieldCache.get(geometry)
  if (!entries) {
    entries = []
    fieldCache.set(geometry, entries)
  }
  const at = entries.findIndex((e) => e.key === key)
  if (at >= 0) {
    const [hit] = entries.splice(at, 1)
    entries.push(hit)
    return hit.field
  }
  const field = projectStickerField(geometry, sticker, gridW, gridH)
  entries.push({ key, field })
  if (entries.length > FIELD_CACHE_SIZE) entries.shift()
  return field
}

function cellCorners(
  field: ProjectionField,
  gx: number,
  gy: number,
  mask?: readonly { alpha: number }[],
) {
  if (mask && (mask[gy * field.gridW + gx]?.alpha ?? 0) < 24) {
    return { a: null, b: null, c: null, d: null, count: 0 }
  }
  const a = field.hits[vertIndex(field.gridW, gx, gy)]
  const b = field.hits[vertIndex(field.gridW, gx + 1, gy)]
  const c = field.hits[vertIndex(field.gridW, gx + 1, gy + 1)]
  const d = field.hits[vertIndex(field.gridW, gx, gy + 1)]
  const count = (a ? 1 : 0) + (b ? 1 : 0) + (c ? 1 : 0) + (d ? 1 : 0)
  return { a, b, c, d, count }
}

function cellValid(
  field: ProjectionField,
  gx: number,
  gy: number,
  mask?: readonly { alpha: number }[],
): boolean {
  // Shells and the preview patch both need a full quad.
  return cellCorners(field, gx, gy, mask).count === 4
}

/**
 * Full quad that does not bridge a groove cliff — the cells the printed shell
 * extrudes and the preview patch draws.
 */
export function cellSolid(
  field: ProjectionField,
  gx: number,
  gy: number,
  mask?: readonly { alpha: number }[],
): boolean {
  return cellValid(field, gx, gy, mask) && cellRenderable(field, gx, gy, mask)
}

function cellRenderable(
  field: ProjectionField,
  gx: number,
  gy: number,
  mask?: readonly { alpha: number }[],
): boolean {
  const { a, b, c, d, count } = cellCorners(field, gx, gy, mask)
  if (count < 4 || !a || !b || !c || !d) return false
  // Wrap: a cell whose corners came out in mirror order has folded over (two
  // columns or rows crossed where the surface pinches) — a crumple, not vinyl.
  if (field.mapping === 'wrap') return !cellFolded(a, b, c, d)
  // Project: a cell spanning a cliff (a groove wall) would be a sheet bridging
  // the groove, not one lying in it (see stickerProject.ts).
  return projectCellSmooth(a.point, b.point, c.point, d.point, Math.max(field.cellW, field.cellH))
}

const _diagA = new THREE.Vector3()
const _diagB = new THREE.Vector3()
const _cellN = new THREE.Vector3()

/** Quad a-b-c-d (grid order) faces against its hits' normals. */
function cellFolded(a: ProjectedHit, b: ProjectedHit, c: ProjectedHit, d: ProjectedHit): boolean {
  _diagA.subVectors(c.point, a.point)
  _diagB.subVectors(d.point, b.point)
  _cellN.crossVectors(_diagA, _diagB)
  const along =
    _cellN.dot(a.normal) + _cellN.dot(b.normal) + _cellN.dot(c.normal) + _cellN.dot(d.normal)
  return along > 0
}
