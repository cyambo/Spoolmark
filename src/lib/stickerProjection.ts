import * as THREE from 'three'
import type { MeshBVH } from 'three-mesh-bvh'
import type { Sticker, StickerMapping } from '../types'
import { RAISE_OVERSHOOT_MM, stickerBasis, stickerInsetMm } from './stickerFrame'
import { foldGuide, guidedOffset, type FoldGuide } from './foldSafeOffset'
import { ensureBoundsTree } from './boundsTree'
import { cacheRoom } from './cacheRoom'
import { stickerSurface } from './outerSurface'
import { surfaceGraph } from './surfaceGraph'
import { DIAG_AC, DIAG_BD, DIAG_NONE, edgeTriangle } from './cellSplits'
import {
  indexPatch,
  nearestEdgePoint,
  patchPosition,
  projectorReach,
  projectPatch,
  sheetLaps,
  trianglesAt,
  wrapPatch,
  type PatchPoint,
} from './surfacePatch'
import { reliefRangeMm, reliefVertexDrops, stickerHasRelief } from './stickerRelief'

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
  // Default allows steep groove walls (brains, flutes); still rejects full backfaces.
  const value = sticker.wrapDeg ?? 110
  return Math.max(20, Math.min(180, value))
}

/** Cell size (mm) of a sticker saved without one: one 0.4 mm nozzle line. */
export const DEFAULT_CELL_MM = 0.4
/** Upper bound on grid cells per side so huge stickers stay tractable. */
export const MAX_GRID = 384

/**
 * Detail (cell size, mm) new stickers start at: half a nozzle line. A slicer
 * places a color boundary far more finely than the line it draws, so half
 * a line keeps color edges from showing as a coarse grid; what is too thin
 * to print is still measured against the nozzle (print check, Remove specks).
 */
export function defaultCellMm(nozzleMm: number): number {
  return Math.max(0.1, Math.round((nozzleMm / 2) * 100) / 100)
}

export function stickerCellMm(sticker: { cellMm?: number }): number {
  const v = sticker.cellMm ?? DEFAULT_CELL_MM
  return Math.max(0.1, Math.min(5, Number.isFinite(v) ? v : DEFAULT_CELL_MM))
}

/**
 * Projection grid for a sticker: cells of `cellMm` (default 0.4 mm), so color
 * detail is set in millimeters, not by an arbitrary sample count. `gridOverride`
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

function vertexCount(gridW: number, gridH: number) {
  return (gridW + 1) * (gridH + 1)
}

function vertIndex(gridW: number, i: number, j: number) {
  return j * (gridW + 1) + i
}

/**
 * The triangle a sticker is placed on, and the point on it. The click came
 * down along the placement normal, so look back along it first: on an edge the
 * faces either side are equally near, and the one facing the click is meant.
 * A point off the surface (typed in, or from an older file) takes the nearest.
 */
function anchorFace(bvh: MeshBVH, frame: ProjectionFrame): { face: number; point: THREE.Vector3 } | null {
  const near = bvh.closestPointToPoint(frame.origin)
  if (!near) return null
  const lift = Math.max(1e-3, near.distance * 2)
  const ray = new THREE.Ray(frame.origin.clone().addScaledVector(frame.z, lift), frame.z.clone().negate())
  const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, lift * 2)
  if (hit?.faceIndex != null) return { face: hit.faceIndex, point: hit.point.clone() }
  return { face: near.faceIndex, point: near.point.clone() }
}

const _tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const
const _nrm = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const

/** The model's surface normal at a point on one of its faces, from its vertex normals. */
function surfaceNormal(geometry: THREE.BufferGeometry, face: number, point: THREE.Vector3): THREE.Vector3 {
  const index = geometry.getIndex()
  const pos = geometry.getAttribute('position')
  const nrm = geometry.getAttribute('normal')
  for (let k = 0; k < 3; k++) {
    const v = index ? index.getX(face * 3 + k) : face * 3 + k
    _tri[k]!.fromBufferAttribute(pos, v)
    if (nrm) _nrm[k]!.fromBufferAttribute(nrm, v)
  }
  const out = new THREE.Vector3()
  if (nrm && THREE.Triangle.getInterpolation(point, ..._tri, ..._nrm, out) && out.lengthSq() > 1e-12) {
    return out.normalize()
  }
  return THREE.Triangle.getNormal(..._tri, out)
}

/** A grid point this close (cells) to the sheet's edge already is on it. */
const EDGE_SLIVER = 0.2

/**
 * Build a sticker's UV → surface field: grow the patch of surface it lies on
 * from the clicked triangle, laid out in the sticker's millimeters (see
 * surfacePatch.ts), and look every grid point up in it. Preview patches and
 * printable shells share this field.
 */
export function projectStickerField(
  model: THREE.BufferGeometry,
  target: ProjectionTarget,
  gridW: number,
  gridH: number,
): ProjectionField {
  const geometry = stickerSurface(model)
  const mapping = stickerMapping(target)
  const frame = projectionFrame(target)
  const wrapDeg = stickerWrapDeg(target)
  const cellW = frame.width / gridW
  const cellH = frame.height / gridH
  const cell = Math.max(cellW, cellH)
  const hits: (ProjectedHit | null)[] = new Array(vertexCount(gridW, gridH)).fill(null)
  const field: ProjectionField = {
    gridW,
    gridH,
    hits,
    coverage: 0,
    wrapDeg,
    cellW,
    cellH,
    projectorZ: [frame.z.x, frame.z.y, frame.z.z],
    mapping,
  }
  if (mapping === 'wrap') field.overlapLayer = new Uint8Array(gridW * gridH)
  const bvh = ensureBoundsTree(geometry)
  const anchor = anchorFace(bvh, frame)
  if (!anchor) return field
  frame.origin.copy(anchor.point)

  const graph = surfaceGraph(bvh)
  const inward = new THREE.Ray()
  const through = (p: [number, number, number], dir: [number, number, number]) => {
    inward.direction.set(...dir)
    inward.origin.set(...p).addScaledVector(inward.direction, 1e-4)
    const hit = bvh.raycastFirst(inward, THREE.BackSide)
    return hit?.faceIndex != null ? { face: hit.faceIndex, mm: hit.distance } : null
  }
  // A cell past the sticker's edge, so its outermost grid points are inside.
  const patch =
    mapping === 'wrap'
      ? wrapPatch(graph, anchor.face, frame, { frontOnly: !!target.noWrapBack, margin: cell, through })
      : projectPatch(graph, anchor.face, frame, wrapDeg, cell)
  const index = indexPatch(patch, frame.width, frame.height, cell * 4)

  const at: (PatchPoint | null)[] = new Array(hits.length).fill(null)
  const xOf = (i: number) => (i / gridW - 0.5) * frame.width
  const yOf = (j: number) => (0.5 - j / gridH) * frame.height
  const point = new THREE.Vector3()
  // Project: the outermost surface covers the others, as seen from the front.
  // The projector stands as far off as the sticker reaches sideways, or closer
  // where something hangs over the click, and throws as far the other way: a
  // click through a window stays inside, and a hole's far end isn't painted.
  const throwMm = projectorReach(frame)
  const clickZ = anchor.point.dot(frame.z)
  const floor = clickZ - throwMm
  let ceiling = clickZ + throwMm
  if (mapping === 'project') {
    const up = new THREE.Ray(anchor.point.clone().addScaledVector(frame.z, 1e-3), frame.z)
    const above = bvh.raycastFirst(up, THREE.DoubleSide, 0, throwMm)
    if (above) ceiling = Math.min(ceiling, clickZ + above.distance)
  }
  const pick = (x: number, y: number): PatchPoint | null => {
    const found = trianglesAt(index, x, y)
    if (mapping === 'wrap') return found[0] ?? null
    let best: PatchPoint | null = null
    let top = -Infinity
    for (const f of found) {
      const z = patchPosition(patch, f, point).dot(frame.z)
      if (z > top && z > floor && z < ceiling) {
        top = z
        best = f
      }
    }
    return best
  }
  for (let j = 0; j <= gridH; j++) {
    for (let i = 0; i <= gridW; i++) {
      at[vertIndex(gridW, i, j)] = pick(xOf(i), yOf(j))
    }
  }

  // Grid points just off the sheet move onto its edge, so the sticker runs
  // right to a rim instead of ending up to a cell short of it.
  const edge: [number, PatchPoint][] = []
  for (let j = 0; j <= gridH; j++) {
    for (let i = 0; i <= gridW; i++) {
      const v = vertIndex(gridW, i, j)
      if (at[v]) continue
      const beside =
        (i > 0 && at[v - 1]) || (i < gridW && at[v + 1]) || (j > 0 && at[v - gridW - 1]) || (j < gridH && at[v + gridW + 1])
      if (!beside) continue
      const near = nearestEdgePoint(index, xOf(i), yOf(j), cell * (1 - EDGE_SLIVER))
      // Two outlines can line up from the front: take the one in front.
      const on = near && pick(near.x, near.y)
      if (on) edge.push([v, on])
    }
  }
  for (const [v, near] of edge) at[v] = near

  let kept = 0
  for (let v = 0; v < at.length; v++) {
    const p = at[v]
    if (!p) continue
    kept++
    const on = patchPosition(patch, p, new THREE.Vector3())
    hits[v] = {
      point: on,
      normal: surfaceNormal(geometry, patch.face[p.tri]!, on),
      u: (v % (gridW + 1)) / gridW,
      v: Math.floor(v / (gridW + 1)) / gridH,
      dist: frame.origin.distanceTo(on),
    }
  }
  field.coverage = kept / hits.length
  if (mapping === 'wrap') field.overlapLayer = sheetLaps(index, gridW, gridH, frame.width, frame.height)
  return field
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
    // Offsets from the center in mm, so a long sticker's ends count as its ends.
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
  while (entries.length > cacheRoom()) entries.shift()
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
  const { a, b, c, d, count } = cellCorners(field, gx, gy, mask)
  // Shells and the preview patch both need a full quad.
  return count === 4 && cellRenderable(field, a!, b!, c!, d!)
}

/**
 * How far (cell diagonals) a cell may stretch and still print: past it the
 * cell spans a step the projection looks straight down (a cliff, a deep
 * groove's wall), where one flat cell would bridge open air.
 */
const MAX_STRETCH = 2.8

/** A full quad that isn't torn (stretched over a step) or turned over. */
function cellRenderable(
  field: ProjectionField,
  a: ProjectedHit,
  b: ProjectedHit,
  c: ProjectedHit,
  d: ProjectedHit,
): boolean {
  const pts = [a, b, c, d]
  const limit = (Math.hypot(field.cellW, field.cellH) * MAX_STRETCH) ** 2
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) if (pts[i]!.point.distanceToSquared(pts[j]!.point) > limit) return false
  }
  return field.mapping !== 'wrap' || !cellFolded(a, b, c, d)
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

const _offsetAt = { x: 0, y: 0, z: 0 }

/**
 * Push grid vertex `v` (its `hit`) out by `offset` mm: along `along` when
 * given, else along its normal — or, with a fold guide, along the guide's
 * direction and no further than its cap, so grooves don't fold the shell.
 */
function pushOffset(
  positions: number[],
  uvs: number[],
  hit: ProjectedHit,
  offset: number,
  along?: THREE.Vector3 | null,
  guide?: FoldGuide | null,
  v?: number,
) {
  if (along) {
    positions.push(hit.point.x + along.x * offset, hit.point.y + along.y * offset, hit.point.z + along.z * offset)
  } else {
    guidedOffset(hit, v ?? -1, offset, v == null ? null : guide, _offsetAt)
    positions.push(_offsetAt.x, _offsetAt.y, _offsetAt.z)
  }
  uvs.push(hit.u, hit.v)
}

/**
 * The fold guide for a shell whose faces sit between `lowest` and `highest`
 * mm off the surface (per-cell lifts included).
 */
export function shellFoldGuide(field: ProjectionField, lowest: number, highest: number): FoldGuide | null {
  return foldGuide(field, Math.max(0, highest), Math.max(0, -lowest))
}

function liftRange(lifts: ArrayLike<number> | null | undefined): [number, number] {
  let lo = 0
  let hi = 0
  if (lifts) {
    for (let i = 0; i < lifts.length; i++) {
      const l = lifts[i]!
      if (l < lo) lo = l
      if (l > hi) hi = l
    }
  }
  return [lo, hi]
}

/** Fold guide shared by all of a sticker's shells (inner/outer offsets plus their lifts). */
export function stickerFoldGuide(
  field: ProjectionField,
  inner: number,
  outer: number,
  lifts?: ArrayLike<number> | null,
): FoldGuide | null {
  const [lo, hi] = liftRange(lifts)
  return shellFoldGuide(field, Math.min(inner, outer) + lo, Math.max(inner, outer) + hi)
}

function finishGeometry(positions: number[], uvs: number[], indices: number[]): THREE.BufferGeometry | null {
  if (indices.length < 3 || positions.length < 9) return null
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  return geometry
}

export type PatchBuildOptions = {
  /**
   * `projector` — offset every vert along projector Z (stable on noisy normals).
   * `normal` — offset along each hit normal (seats better on steep groove walls).
   */
  offsetMode?: 'projector' | 'normal'
  /** Extra outward offset per cell (gridW * gridH, mm): stack lift and wrap laps. */
  cellLift?: Float32Array
  /**
   * Per grid vertex ((gridW + 1) * (gridH + 1), mm): how far the top drops
   * toward the model there — a raise sticker's chamfer (see chamferVertexDrops).
   */
  vertexDrop?: Float32Array
  /**
   * Draw the shell's side walls from the top down to this offset (mm, the
   * shell's inner face), so a thick sticker reads as a solid layer sitting on
   * the model instead of a sheet floating above it. Each cell's lift is added.
   */
  wallBaseOffset?: number
  /** Cells that count as solid for the walls (alpha mask); default all cells. */
  wallMask?: readonly { alpha: number }[]
  /**
   * `normal` mode: keeps grooves from folding the top (see foldSafeOffset).
   * Pass the export's guide so the preview matches the print; by default one
   * is worked out from this patch's own offsets.
   */
  foldGuide?: FoldGuide | null
  /**
   * Half cells (smooth color edges, see cellSplits): each cell's diagonal
   * and which of its two triangles (2 * cell + t) are drawn. Cells with a
   * diagonal are drawn and walled half by half. Without it, cells are whole.
   */
  triangles?: { diag: Uint8Array; on: Uint8Array }
}

/** Textured surface that sits on the mesh: the top of the printed shell. */
export function buildProjectedPatch(
  field: ProjectionField,
  offset = 0.04,
  mask?: readonly { alpha: number }[],
  options?: PatchBuildOptions,
): THREE.BufferGeometry | null {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const cache = new Map<number, Map<number, number>>()
  const mode = options?.offsetMode ?? 'projector'
  // Offset along the projector (not noisy surface normals) so gyri/sulci don't tear
  // the export shell; preview may prefer per-hit normals for seating.
  const along =
    mode === 'projector' && field.projectorZ
      ? new THREE.Vector3(field.projectorZ[0], field.projectorZ[1], field.projectorZ[2]).normalize()
      : null
  let guide: FoldGuide | null = null
  if (!along) {
    if (options?.foldGuide !== undefined) guide = options.foldGuide
    else {
      const [lo, hi] = liftRange(options?.cellLift)
      const base = options?.wallBaseOffset ?? offset
      guide = shellFoldGuide(field, Math.min(offset, base) + lo, Math.max(offset, base) + hi)
    }
  }

  // Cells at different lifts get their own vertices (a step, as in the print).
  const vert = (i: number, j: number, lift: number) => {
    const v = vertIndex(field.gridW, i, j)
    // Numbers, not a text key: this runs several times for every cell.
    let atLift = cache.get(lift)
    if (!atLift) cache.set(lift, (atLift = new Map()))
    const existing = atLift.get(v)
    if (existing !== undefined) return existing
    const hit = field.hits[v]
    if (!hit) return -1
    const idx = positions.length / 3
    pushOffset(positions, uvs, hit, offset + lift - (options?.vertexDrop?.[v] ?? 0), along, guide, v)
    atLift.set(v, idx)
    return idx
  }

  // Exactly the cells the printed shell uses (full quads only). Three-corner
  // edge cells used to get a single triangle here; on steep surfaces those
  // became long spikes and loose slivers that the export never printed.
  const quads: { lift: number; wall: boolean; quad: number[] }[] = []
  const liftOf = (gx: number, gy: number) =>
    Math.round((options?.cellLift?.[gy * field.gridW + gx] ?? 0) * 1000) / 1000
  const wallBase = options?.wallBaseOffset
  const wallMask = options?.wallMask
  const wallSolid = (gx: number, gy: number) =>
    gx >= 0 &&
    gy >= 0 &&
    gx < field.gridW &&
    gy < field.gridH &&
    cellSolid(field, gx, gy, mask) &&
    cellSolid(field, gx, gy, wallMask)
  // Wall corners get their own vertices, textured with the color at the
  // center of the cell they bound. Sampling the outline itself (the top's own
  // UVs) read the image's edge, where pixels are often transparent black, and
  // the walls came out as dark, streaky rims.
  const copyVert = (from: number, u: number, v: number) => {
    const idx = positions.length / 3
    positions.push(positions[from * 3], positions[from * 3 + 1], positions[from * 3 + 2])
    uvs.push(u, v)
    return idx
  }
  // Bottom of a wall: the shell's inner face under grid vertex (i, j).
  const baseVert = (i: number, j: number, lift: number, u: number, v: number) => {
    const vi = vertIndex(field.gridW, i, j)
    const hit = field.hits[vi]
    if (!hit) return -1
    const idx = positions.length / 3
    pushOffset(positions, uvs, hit, (wallBase ?? 0) + lift, along, guide, vi)
    uvs[idx * 2] = u
    uvs[idx * 2 + 1] = v
    return idx
  }
  const cellUv = (gx: number, gy: number) => {
    let u = 0
    let v = 0
    for (const [i, j] of [
      [gx, gy],
      [gx + 1, gy],
      [gx, gy + 1],
      [gx + 1, gy + 1],
    ]) {
      const hit = field.hits[vertIndex(field.gridW, i, j)]!
      u += hit.u
      v += hit.v
    }
    return { u: u / 4, v: v / 4 }
  }
  const halfUv = (corners: [number, number][]) => {
    let u = 0
    let v = 0
    for (const [i, j] of corners) {
      const hit = field.hits[vertIndex(field.gridW, i, j)]!
      u += hit.u
      v += hit.v
    }
    return { u: u / corners.length, v: v / corners.length }
  }
  const tris = options?.triangles
  const diagOf = (gx: number, gy: number) =>
    tris && tris.diag[gy * field.gridW + gx] === DIAG_BD ? DIAG_BD : DIAG_AC
  const triOn = (gx: number, gy: number, t: number) => !tris || tris.on[(gy * field.gridW + gx) * 2 + t] === 1
  /** The neighbor's half across `edge` (its side of it) is solid. */
  const edgeSolid = (gx: number, gy: number, edge: 'top' | 'right' | 'bottom' | 'left') =>
    wallSolid(gx, gy) && triOn(gx, gy, edgeTriangle(diagOf(gx, gy), edge))
  // Corner order of each half's top (CCW from outside, as the quad's
  // a → d → c → b) and its edges in that order: [from, to, edge or 'diag'].
  type Corner = 'a' | 'b' | 'c' | 'd'
  type Edge = 'top' | 'right' | 'bottom' | 'left' | 'diag'
  const HALVES: Record<number, [Corner[], [Corner, Corner, Edge][]][]> = {
    [DIAG_AC]: [
      [['a', 'c', 'b'], [['a', 'c', 'diag'], ['c', 'b', 'right'], ['b', 'a', 'top']]],
      [['a', 'd', 'c'], [['a', 'd', 'left'], ['d', 'c', 'bottom'], ['c', 'a', 'diag']]],
    ],
    [DIAG_BD]: [
      [['a', 'd', 'b'], [['a', 'd', 'left'], ['d', 'b', 'diag'], ['b', 'a', 'top']]],
      [['d', 'c', 'b'], [['d', 'c', 'bottom'], ['c', 'b', 'right'], ['b', 'd', 'diag']]],
    ],
  }
  const NEIGHBOUR: Record<Exclude<Edge, 'diag'>, [number, number, Exclude<Edge, 'diag'>]> = {
    top: [0, -1, 'bottom'],
    right: [1, 0, 'left'],
    bottom: [0, 1, 'top'],
    left: [-1, 0, 'right'],
  }
  for (let gy = 0; gy < field.gridH; gy++) {
    for (let gx = 0; gx < field.gridW; gx++) {
      if (!cellSolid(field, gx, gy, mask)) continue
      const lift = liftOf(gx, gy)
      const grid: Record<Corner, [number, number]> = {
        a: [gx, gy],
        b: [gx + 1, gy],
        c: [gx + 1, gy + 1],
        d: [gx, gy + 1],
      }
      const top: Record<Corner, number> = {
        a: vert(gx, gy, lift),
        b: vert(gx + 1, gy, lift),
        c: vert(gx + 1, gy + 1, lift),
        d: vert(gx, gy + 1, lift),
      }
      const dg = diagOf(gx, gy)
      const split = !!tris && tris.diag[gy * field.gridW + gx] !== DIAG_NONE
      for (let t = 0; t < 2; t++) {
        if (!triOn(gx, gy, t)) continue
        const [corners, edges] = HALVES[dg]![t]!
        // CCW from outside so FrontSide faces outward along the normal.
        quads.push({ lift, wall: false, quad: corners.map((k) => top[k]) })
        if (wallBase == null || !wallSolid(gx, gy)) continue
        // A wall goes where the neighbor across an edge is empty or lower
        // (across a diagonal: where the cell's other half is left out).
        let uv: { u: number; v: number } | null = null
        for (const [p, q, edge] of edges) {
          if (edge === 'diag') {
            if (triOn(gx, gy, 1 - t)) continue
          } else {
            const [dx, dy, back] = NEIGHBOUR[edge]
            if (edgeSolid(gx + dx, gy + dy, back) && liftOf(gx + dx, gy + dy) >= lift) continue
          }
          // A cut cell's walls take the color at the center of their half.
          uv ??= split ? halfUv(corners.map((k) => grid[k])) : cellUv(gx, gy)
          const [pi, pj] = grid[p]
          const [qi, qj] = grid[q]
          const pb = baseVert(pi, pj, lift, uv.u, uv.v)
          const qb = baseVert(qi, qj, lift, uv.u, uv.v)
          if (pb < 0 || qb < 0) continue
          const pt = copyVert(top[p], uv.u, uv.v)
          const qt = copyVert(top[q], uv.u, uv.v)
          quads.push({ lift, wall: true, quad: [qt, pt, pb, qt, pb, qb] })
        }
      }
    }
  }
  // The hover ghost draws without depth writes (placed stickers get a depth
  // pre-pass), so triangle order decides what it shows: lower lifts first, so
  // a wrap's lap paints over the sheet under it, and within a lift the walls
  // before the top that covers them.
  quads.sort((p, q) => p.lift - q.lift || Number(q.wall) - Number(p.wall))
  for (const { quad } of quads) indices.push(...quad)
  return finishGeometry(positions, uvs, indices)
}

function addWall(
  indices: number[],
  o0: number,
  o1: number,
  i1: number,
  i0: number,
) {
  indices.push(o0, o1, i1, o0, i1, i0)
}

/**
 * Watertight volume between two normal offsets over the masked cells.
 *
 * Every masked region becomes one closed solid. Where two cells touch only at
 * a corner, that corner gets separate vertices per side so the result stays an
 * oriented 2-manifold (no edge shared by four faces).
 */
export function buildProjectedShell(
  field: ProjectionField,
  innerOffset: number,
  outerOffset: number,
  mask?: readonly { alpha: number }[],
  chamfer?: ShellChamfer | null,
  options?: {
    /**
     * Texture the side walls with the color at the center of the cell (or
     * half cell) they bound (own vertices, same positions: the shell stays
     * watertight once welded). For textured exports: the shared outline
     * vertices sit on the image's edge, where pixels are often clear or
     * black, and walls came out dark or see-through.
     */
    cellWallUv?: boolean
    /**
     * Keeps grooves from folding the shell (see foldSafeOffset). Every shell
     * of one sticker must share one, so faces between them still meet; by
     * default one is worked out from this shell's own offsets.
     */
    foldGuide?: FoldGuide | null
    /**
     * Half cells (see cellSplits): each cell's diagonal and, per cell, which
     * of its two triangles (2 * cell + t) are in this shell. Only solid
     * cells (and, with a mask, masked ones) count. Without it every solid
     * cell is whole.
     */
    triangles?: { diag: Uint8Array; on: Uint8Array }
  },
): THREE.BufferGeometry | null {
  const { gridW, gridH } = field
  const guide =
    options?.foldGuide !== undefined ? options.foldGuide : shellFoldGuide(field, innerOffset, outerOffset)
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const cache = new Map<number, number>()

  const n = gridW * gridH
  // Two triangles per cell (2 * cell + t), on when in this shell.
  const on = new Uint8Array(n * 2)
  const diag = options?.triangles?.diag
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const i = gy * gridW + gx
      if (!cellSolid(field, gx, gy, mask)) continue
      const tris = options?.triangles?.on
      on[i * 2] = tris ? tris[i * 2]! : 1
      on[i * 2 + 1] = tris ? tris[i * 2 + 1]! : 1
    }
  }
  const diagOf = (i: number) => (diag && diag[i] === DIAG_BD ? DIAG_BD : DIAG_AC)
  const isOn = (gx: number, gy: number, t: number) =>
    gx >= 0 && gy >= 0 && gx < gridW && gy < gridH && on[(gy * gridW + gx) * 2 + t] === 1
  /** The triangle of cell (gx, gy) that holds `edge`, on or not (false off the grid). */
  const edgeOn = (gx: number, gy: number, edge: 'top' | 'right' | 'bottom' | 'left') =>
    gx >= 0 && gy >= 0 && gx < gridW && gy < gridH && isOn(gx, gy, edgeTriangle(diagOf(gy * gridW + gx), edge))

  /**
   * Which edge-connected fan around grid vertex (i, j) triangle t of cell
   * (gx, gy) belongs to. The triangles around a vertex, in cyclic order,
   * each share an edge (a cell edge or a diagonal) with the next:
   * cell (i-1,j-1), (i,j-1), (i,j), (i-1,j); a cell whose diagonal runs
   * through the vertex has both its triangles there.
   */
  const ringX = new Int32Array(8)
  const ringY = new Int32Array(8)
  const ringT = new Uint8Array(8)
  const fanId = (i: number, j: number, gx: number, gy: number, t: number) => {
    let len = 0
    const add = (x: number, y: number, tt: number) => {
      ringX[len] = x
      ringY[len] = y
      ringT[len] = tt
      len++
    }
    const d = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < gridW && y < gridH ? diagOf(y * gridW + x) : DIAG_AC
    // Vertex is corner c of (i-1, j-1), d of (i, j-1), a of (i, j), b of (i-1, j).
    if (d(i - 1, j - 1) === DIAG_AC) {
      add(i - 1, j - 1, 1)
      add(i - 1, j - 1, 0)
    } else add(i - 1, j - 1, 1)
    if (d(i, j - 1) === DIAG_BD) {
      add(i, j - 1, 0)
      add(i, j - 1, 1)
    } else add(i, j - 1, 1)
    if (d(i, j) === DIAG_AC) {
      add(i, j, 0)
      add(i, j, 1)
    } else add(i, j, 0)
    if (d(i - 1, j) === DIAG_BD) {
      add(i - 1, j, 1)
      add(i - 1, j, 0)
    } else add(i - 1, j, 0)
    let all = true
    let k = -1
    for (let s = 0; s < len; s++) {
      if (!isOn(ringX[s]!, ringY[s]!, ringT[s]!)) all = false
      if (ringX[s] === gx && ringY[s] === gy && ringT[s] === t) k = s
    }
    if (all) return 0
    const onAt = (s: number) => isOn(ringX[s]!, ringY[s]!, ringT[s]!)
    let id = k
    for (let step = 1; step < len; step++) {
      const prev = (k - step + len) % len
      if (!onAt(prev)) break
      id = Math.min(id, prev)
    }
    for (let step = 1; step < len; step++) {
      const next = (k + step) % len
      if (!onAt(next)) break
      id = Math.min(id, next)
    }
    return id
  }

  const vert = (i: number, j: number, gx: number, gy: number, t: number, which: 'in' | 'out') => {
    const v = vertIndex(gridW, i, j)
    // One number per grid vertex, fan (under 8) and face.
    const key = v * 16 + fanId(i, j, gx, gy, t) * 2 + (which === 'out' ? 1 : 0)
    const existing = cache.get(key)
    if (existing !== undefined) return existing
    const hit = field.hits[v]!
    const idx = positions.length / 3
    // A chamfer moves one face toward the other at this vertex: the top down
    // (raise) or the floor up (inset). Drops are capped below the depth, so
    // the two faces never meet and the solid stays closed.
    const drop = chamfer?.drop[v] ?? 0
    const offset =
      which === 'out'
        ? outerOffset - (chamfer?.side === 'outer' ? drop : 0)
        : innerOffset + (chamfer?.side === 'inner' ? drop : 0)
    pushOffset(positions, uvs, hit, offset, null, guide, v)
    cache.set(key, idx)
    return idx
  }

  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const ci = gy * gridW + gx
      const dg = diagOf(ci)
      for (let t = 0; t < 2; t++) {
        if (!on[ci * 2 + t]) continue
        // This triangle's corners (null where it has none).
        const has = {
          a: !(dg === DIAG_BD && t === 1),
          b: !(dg === DIAG_AC && t === 1),
          c: !(dg === DIAG_BD && t === 0),
          d: !(dg === DIAG_AC && t === 0),
        }
        const oa = has.a ? vert(gx, gy, gx, gy, t, 'out') : -1
        const ob = has.b ? vert(gx + 1, gy, gx, gy, t, 'out') : -1
        const oc = has.c ? vert(gx + 1, gy + 1, gx, gy, t, 'out') : -1
        const od = has.d ? vert(gx, gy + 1, gx, gy, t, 'out') : -1
        const ia = has.a ? vert(gx, gy, gx, gy, t, 'in') : -1
        const ib = has.b ? vert(gx + 1, gy, gx, gy, t, 'in') : -1
        const ic = has.c ? vert(gx + 1, gy + 1, gx, gy, t, 'in') : -1
        const id = has.d ? vert(gx, gy + 1, gx, gy, t, 'in') : -1

        // Top CCW from outside (the quad's a → d → c → b), floor reversed.
        if (dg === DIAG_AC) {
          if (t === 0) indices.push(oa, oc, ob, ia, ib, ic)
          else indices.push(oa, od, oc, ia, ic, id)
        } else {
          if (t === 0) indices.push(oa, od, ob, ia, ib, id)
          else indices.push(od, oc, ob, ib, ic, id)
        }

        let wallUv: { u: number; v: number } | null = null
        const wall = (o0: number, o1: number, i1: number, i0: number) => {
          if (!options?.cellWallUv) {
            addWall(indices, o0, o1, i1, i0)
            return
          }
          if (!wallUv) {
            // The cell's center; a cut cell's half, its own center.
            const whole = on[ci * 2 + (1 - t)] === 1
            let u = 0
            let v = 0
            let count = 0
            for (const [k, ci2, cj2] of [
              [has.a, gx, gy],
              [has.b, gx + 1, gy],
              [has.c, gx + 1, gy + 1],
              [has.d, gx, gy + 1],
            ] as const) {
              if (!k && !whole) continue
              const hit = field.hits[vertIndex(gridW, ci2, cj2)]!
              u += hit.u
              v += hit.v
              count++
            }
            wallUv = { u: u / count, v: v / count }
          }
          const { u, v } = wallUv
          const copy = (from: number) => {
            const idx = positions.length / 3
            positions.push(positions[from * 3]!, positions[from * 3 + 1]!, positions[from * 3 + 2]!)
            uvs.push(u, v)
            return idx
          }
          addWall(indices, copy(o0), copy(o1), copy(i1), copy(i0))
        }
        const holds = (edge: 'top' | 'right' | 'bottom' | 'left') => edgeTriangle(dg, edge) === t
        if (holds('top') && !edgeOn(gx, gy - 1, 'bottom')) wall(oa, ob, ib, ia)
        if (holds('right') && !edgeOn(gx + 1, gy, 'left')) wall(ob, oc, ic, ib)
        if (holds('bottom') && !edgeOn(gx, gy + 1, 'top')) wall(oc, od, id, ic)
        if (holds('left') && !edgeOn(gx - 1, gy, 'right')) wall(od, oa, ia, id)
        // The diagonal, where the other half of the cell is not in this shell.
        if (!on[ci * 2 + (1 - t)]) {
          if (dg === DIAG_AC) {
            if (t === 0) wall(oc, oa, ia, ic)
            else wall(oa, oc, ic, ia)
          } else {
            if (t === 0) wall(ob, od, id, ib)
            else wall(od, ob, ib, id)
          }
        }
      }
    }
  }

  return finishGeometry(positions, uvs, indices)
}

export function shellOffsets(sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'insetMm'>) {
  const overshoot = RAISE_OVERSHOOT_MM
  // Sunk into the model; the top sits a hair above the surface so the slicer
  // sees the part reach it (no skin of base left over the pocket).
  if (sticker.mode === 'inset') return { inner: -stickerInsetMm(sticker), outer: 0.02 }
  // On top: sinks a hair into the model so it fuses, stands out by its thickness.
  return { inner: -overshoot, outer: Math.max(0.05, sticker.raiseMm) }
}

/** Thinnest the chamfer leaves a sticker at its very edge (mm). */
export const CHAMFER_MIN_EDGE_MM = 0.05

/** Widest chamfer the UI offers (mm). */
export const MAX_CHAMFER_MM = 3

export type ChamferSpec = {
  /** Width of the bevel band inward from the outline (mm). */
  widthMm: number
  /** Drop at the outline itself (mm): min(width, depth − CHAMFER_MIN_EDGE_MM). */
  edgeDropMm: number
  /** `outer`: the top slopes down (raise). `inner`: the floor slopes up (inset). */
  side: 'outer' | 'inner'
}

/** Per-vertex drops for one sticker's shells, and the face they move. */
export type ShellChamfer = {
  /** (gridW + 1) * (gridH + 1), mm. */
  drop: Float32Array
  side: 'outer' | 'inner'
}

/** Chamfer width (mm), defaulted and clamped. */
export function stickerChamferMm(sticker: { chamferMm?: number }): number {
  const c = sticker.chamferMm
  if (typeof c !== 'number' || !Number.isFinite(c) || c <= 0) return 0
  return Math.min(MAX_CHAMFER_MM, c)
}

/**
 * The chamfer a sticker asks for, or null for square edges: an On top
 * (raise) sticker's top slopes down, a Flush (inset) pocket narrows.
 */
export function stickerChamfer(
  sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'insetMm' | 'chamferMm'>,
): ChamferSpec | null {
  const widthMm = stickerChamferMm(sticker)
  if (widthMm <= 0) return null
  let depth: number
  let side: ChamferSpec['side']
  if (sticker.mode === 'inset') {
    depth = stickerInsetMm(sticker)
    side = 'inner'
  } else {
    depth = Math.max(0.05, sticker.raiseMm)
    side = 'outer'
  }
  const edgeDropMm = Math.min(widthMm, depth - CHAMFER_MIN_EDGE_MM)
  if (edgeDropMm <= 1e-4) return null
  return { widthMm, edgeDropMm, side }
}

/**
 * 1D squared Euclidean distance transform (Felzenszwalb & Huttenlocher) of
 * `f[0..n)` sampled every `step` mm: out[q] = min over p of f[p] + ((q − p)·step)².
 * `at` and `cut` are scratch space of at least n and n + 1.
 */
function squaredDistance1d(
  f: Float64Array,
  n: number,
  step: number,
  out: Float64Array,
  at: Int32Array,
  cut: Float64Array,
) {
  const s2 = step * step
  let k = -1
  for (let q = 0; q < n; q++) {
    if (f[q] === Infinity) continue
    // Where parabola q overtakes the last kept one (in sample units).
    let x = -Infinity
    while (k >= 0) {
      const p = at[k]
      x = (f[q] + q * q * s2 - (f[p] + p * p * s2)) / (2 * s2 * (q - p))
      if (x > cut[k]) break
      k--
    }
    k++
    at[k] = q
    cut[k] = k === 0 ? -Infinity : x
  }
  if (k < 0) {
    out.fill(Infinity, 0, n)
    return
  }
  cut[k + 1] = Infinity
  let j = 0
  for (let q = 0; q < n; q++) {
    while (cut[j + 1] < q) j++
    const d = q - at[j]
    out[q] = d * d * s2 + f[at[j]]
  }
}

/**
 * Drop (mm) at every grid vertex for a chamfer around the outline of `solid`
 * (gridW * gridH cells, 1 = printed). The outline is every vertex a printed
 * cell shares with an empty one (or the grid edge); the drop falls linearly
 * from `edgeDropMm` there to 0 at `widthMm` in, measured across the sticker
 * in millimeters. Vertices of no printed cell get 0.
 *
 * Distances are taken across the sticker grid (its own millimeters), so a
 * wrapped sticker bevels along the surface the same as a flat one.
 */
export function chamferVertexDrops(
  field: Pick<ProjectionField, 'gridW' | 'gridH' | 'cellW' | 'cellH'>,
  solid: ArrayLike<number>,
  spec: Pick<ChamferSpec, 'widthMm' | 'edgeDropMm'>,
  /**
   * Drop for vertices of no printed cell: `none` (0, the default — shells
   * never use them) or `edge` (the outline's drop), for the viewer patch,
   * whose transparent cells would otherwise stretch from the foot of the
   * bevel up to full height and smear the image's soft edge.
   */
  outside: 'none' | 'edge' = 'none',
): Float32Array {
  const { gridW, gridH, cellW, cellH } = field
  const cols = gridW + 1
  const rows = gridH + 1
  const drop = new Float32Array(cols * rows)
  if (spec.widthMm <= 0 || spec.edgeDropMm <= 0) return drop

  const cellOn = (gx: number, gy: number) =>
    gx >= 0 && gy >= 0 && gx < gridW && gy < gridH && solid[gy * gridW + gx] === 1
  // 0 = no printed cell here, 1 = interior, 2 = on the outline.
  const kind = new Uint8Array(cols * rows)
  const outline: number[] = []
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = cellOn(i - 1, j - 1)
      const b = cellOn(i, j - 1)
      const c = cellOn(i, j)
      const d = cellOn(i - 1, j)
      const any = a || b || c || d
      if (!any) continue
      const all = a && b && c && d
      kind[j * cols + i] = all ? 1 : 2
      if (!all) outline.push(i, j)
    }
  }

  // Distance from each vertex to the nearest outline vertex, capped at the
  // chamfer width: everything further in keeps its full height. An exact
  // Euclidean distance transform: its cost does not grow with the width.
  // (Searching a width-sized window round every outline vertex took ~100 ms
  // per chamfer slider step on fine grids with detailed outlines.)
  const width = spec.widthMm
  const cw = Math.max(cellW, 1e-6)
  const ch = Math.max(cellH, 1e-6)
  const sq = new Float64Array(cols * rows).fill(Infinity)
  for (let k = 0; k < outline.length; k += 2) sq[outline[k + 1] * cols + outline[k]] = 0
  const line = new Float64Array(Math.max(cols, rows))
  const out = new Float64Array(Math.max(cols, rows))
  const at = new Int32Array(Math.max(cols, rows))
  const cut = new Float64Array(Math.max(cols, rows) + 1)
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) line[j] = sq[j * cols + i]
    squaredDistance1d(line, rows, ch, out, at, cut)
    for (let j = 0; j < rows; j++) sq[j * cols + i] = out[j]
  }
  for (let j = 0; j < rows; j++) {
    const row = j * cols
    for (let i = 0; i < cols; i++) line[i] = sq[row + i]
    squaredDistance1d(line, cols, cw, out, at, cut)
    for (let i = 0; i < cols; i++) sq[row + i] = out[i]
  }
  const dist = new Float32Array(cols * rows)
  for (let v = 0; v < dist.length; v++) dist[v] = kind[v] === 1 ? Math.min(width, Math.sqrt(sq[v])) : 0

  for (let v = 0; v < drop.length; v++) {
    if (kind[v] === 0) {
      if (outside === 'edge') drop[v] = spec.edgeDropMm
      continue
    }
    const t = 1 - dist[v] / width
    if (t > 0) drop[v] = spec.edgeDropMm * t
  }
  return drop
}

/**
 * A sticker's chamfer over the cells it prints, or null for square edges.
 * Every shell of the sticker (one per color) must use this same result, so
 * the walls between colors meet and only the outline is beveled.
 */
export function shellChamferFor(
  field: ProjectionField,
  sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'insetMm' | 'chamferMm' | 'relief'>,
  printed: (cell: number) => boolean,
  outside: 'none' | 'edge' = 'none',
  /**
   * Relief heights per cell (0 … 1, see stickerRelief) for a sticker that
   * has one: the top drops to follow them, under the chamfer's own drop.
   */
  relief?: ArrayLike<number> | null,
): ShellChamfer | null {
  const spec = stickerChamfer(sticker)
  const useRelief = !!relief && stickerHasRelief(sticker)
  if (!spec && !useRelief) return null
  const { gridW, gridH } = field
  const solid = new Uint8Array(gridW * gridH)
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const i = gy * gridW + gx
      if (printed(i) && cellSolid(field, gx, gy)) solid[i] = 1
    }
  }
  const drop = spec
    ? chamferVertexDrops(field, solid, spec, outside)
    : new Float32Array((gridW + 1) * (gridH + 1))
  if (useRelief) {
    const heights = reliefVertexDrops(field, relief!, solid, reliefRangeMm(sticker), outside)
    // The bevel and the relief both lower the top; the deeper one wins.
    for (let v = 0; v < drop.length; v++) drop[v] = Math.max(drop[v]!, heights[v]!)
  }
  return { drop, side: spec?.side ?? 'outer' }
}

/**
 * Per cell (gridW * gridH, mm): how far the top of the cell's highest corner
 * sits below the full raise height — what a sticker stacked on it must clear.
 * Null when the chamfer does not lower the top (none, or inset).
 */
export function cellTopDrops(field: ProjectionField, chamfer: ShellChamfer | null): Float32Array | null {
  if (!chamfer || chamfer.side !== 'outer') return null
  const { gridW, gridH } = field
  const out = new Float32Array(gridW * gridH)
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      out[gy * gridW + gx] = Math.min(
        chamfer.drop[vertIndex(gridW, gx, gy)],
        chamfer.drop[vertIndex(gridW, gx + 1, gy)],
        chamfer.drop[vertIndex(gridW, gx + 1, gy + 1)],
        chamfer.drop[vertIndex(gridW, gx, gy + 1)],
      )
    }
  }
  return out
}
