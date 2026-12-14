import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import type { Sticker, StickerMapping } from '../types'
import { RAISE_OVERSHOOT_MM, stickerBasis, stickerInsetMm } from './stickerFrame'
import { foldGuide, guidedOffset, type FoldGuide } from './foldSafeOffset'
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

function vertIndex(gridW: number, i: number, j: number) {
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
  const cache = new Map<string, number>()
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
    const key = `${i}:${j}:${lift}`
    const existing = cache.get(key)
    if (existing !== undefined) return existing
    const v = vertIndex(field.gridW, i, j)
    const hit = field.hits[v]
    if (!hit) return -1
    const idx = positions.length / 3
    pushOffset(positions, uvs, hit, offset + lift - (options?.vertexDrop?.[v] ?? 0), along, guide, v)
    cache.set(key, idx)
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
  // Wall corners get their own vertices, textured with the colour at the
  // centre of the cell they bound. Sampling the outline itself (the top's own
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
  for (let gy = 0; gy < field.gridH; gy++) {
    for (let gx = 0; gx < field.gridW; gx++) {
      if (!cellSolid(field, gx, gy, mask)) continue
      const lift = liftOf(gx, gy)
      const a = vert(gx, gy, lift)
      const b = vert(gx + 1, gy, lift)
      const c = vert(gx + 1, gy + 1, lift)
      const d = vert(gx, gy + 1, lift)
      // CCW from outside so FrontSide faces outward along the normal.
      quads.push({ lift, wall: false, quad: [a, d, c, a, c, b] })
      if (wallBase == null || !wallSolid(gx, gy)) continue
      // Top edges in the top's winding (a→d→c→b), each with the neighbour
      // across it. A wall goes where that neighbour is empty or lower.
      const edges: [number, number, number, number, number, number, number, number][] = [
        [a, gx, gy, d, gx, gy + 1, gx - 1, gy],
        [d, gx, gy + 1, c, gx + 1, gy + 1, gx, gy + 1],
        [c, gx + 1, gy + 1, b, gx + 1, gy, gx + 1, gy],
        [b, gx + 1, gy, a, gx, gy, gx, gy - 1],
      ]
      let uv: { u: number; v: number } | null = null
      for (const [p, pi, pj, q, qi, qj, nx, ny] of edges) {
        if (wallSolid(nx, ny) && liftOf(nx, ny) >= lift) continue
        uv ??= cellUv(gx, gy)
        const pb = baseVert(pi, pj, lift, uv.u, uv.v)
        const qb = baseVert(qi, qj, lift, uv.u, uv.v)
        if (pb < 0 || qb < 0) continue
        const pt = copyVert(p, uv.u, uv.v)
        const qt = copyVert(q, uv.u, uv.v)
        quads.push({ lift, wall: true, quad: [qt, pt, pb, qt, pb, qb] })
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
     * Texture the side walls with the colour at the centre of the cell they
     * bound (own vertices, same positions: the shell stays watertight once
     * welded). For textured exports: the shared outline vertices sit on the
     * image's edge, where pixels are often clear or black, and walls came
     * out dark or see-through.
     */
    cellWallUv?: boolean
    /**
     * Keeps grooves from folding the shell (see foldSafeOffset). Every shell
     * of one sticker must share one, so faces between them still meet; by
     * default one is worked out from this shell's own offsets.
     */
    foldGuide?: FoldGuide | null
  },
): THREE.BufferGeometry | null {
  const { gridW, gridH } = field
  const guide =
    options?.foldGuide !== undefined ? options.foldGuide : shellFoldGuide(field, innerOffset, outerOffset)
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const cache = new Map<string, number>()

  const valid = new Uint8Array(gridW * gridH)
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      if (cellSolid(field, gx, gy, mask)) valid[gy * gridW + gx] = 1
    }
  }
  const isValid = (gx: number, gy: number) =>
    gx >= 0 && gy >= 0 && gx < gridW && gy < gridH && valid[gy * gridW + gx] === 1

  /**
   * Which edge-connected fan around grid vertex (i, j) cell (gx, gy) belongs to.
   * Cells around a vertex in cyclic order: (i-1,j-1) (i,j-1) (i,j) (i-1,j);
   * neighbours in that cycle share an edge.
   */
  const fanId = (i: number, j: number, gx: number, gy: number) => {
    const ring: [number, number][] = [
      [i - 1, j - 1],
      [i, j - 1],
      [i, j],
      [i - 1, j],
    ]
    const on = ring.map(([x, y]) => isValid(x, y))
    if (on.every(Boolean)) return 0
    const k = ring.findIndex(([x, y]) => x === gx && y === gy)
    let id = k
    for (let step = 1; step < 4; step++) {
      const prev = (k - step + 4) % 4
      if (!on[prev]) break
      id = Math.min(id, prev)
    }
    for (let step = 1; step < 4; step++) {
      const next = (k + step) % 4
      if (!on[next]) break
      id = Math.min(id, next)
    }
    return id
  }

  const vert = (i: number, j: number, gx: number, gy: number, which: 'in' | 'out') => {
    const key = `${i}:${j}:${fanId(i, j, gx, gy)}:${which}`
    const existing = cache.get(key)
    if (existing !== undefined) return existing
    const v = vertIndex(gridW, i, j)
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
      if (!isValid(gx, gy)) continue
      const oa = vert(gx, gy, gx, gy, 'out')
      const ob = vert(gx + 1, gy, gx, gy, 'out')
      const oc = vert(gx + 1, gy + 1, gx, gy, 'out')
      const od = vert(gx, gy + 1, gx, gy, 'out')
      const ia = vert(gx, gy, gx, gy, 'in')
      const ib = vert(gx + 1, gy, gx, gy, 'in')
      const ic = vert(gx + 1, gy + 1, gx, gy, 'in')
      const id = vert(gx, gy + 1, gx, gy, 'in')

      indices.push(oa, od, oc, oa, oc, ob)
      indices.push(ia, ib, ic, ia, ic, id)

      const wall = (o0: number, o1: number, i1: number, i0: number) => {
        if (!options?.cellWallUv) {
          addWall(indices, o0, o1, i1, i0)
          return
        }
        let u = 0
        let v = 0
        for (const k of [oa, ob, oc, od]) {
          u += uvs[k * 2]!
          v += uvs[k * 2 + 1]!
        }
        const copy = (from: number) => {
          const idx = positions.length / 3
          positions.push(positions[from * 3]!, positions[from * 3 + 1]!, positions[from * 3 + 2]!)
          uvs.push(u / 4, v / 4)
          return idx
        }
        addWall(indices, copy(o0), copy(o1), copy(i1), copy(i0))
      }
      if (!isValid(gx, gy - 1)) wall(oa, ob, ib, ia)
      if (!isValid(gx + 1, gy)) wall(ob, oc, ic, ib)
      if (!isValid(gx, gy + 1)) wall(oc, od, id, ic)
      if (!isValid(gx - 1, gy)) wall(od, oa, ia, id)
    }
  }

  return finishGeometry(positions, uvs, indices)
}

export function shellOffsets(sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'shellMm' | 'insetMm'>) {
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
  sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'shellMm' | 'insetMm' | 'chamferMm'>,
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
 * in millimetres. Vertices of no printed cell get 0.
 *
 * Distances are taken across the sticker grid (its own millimetres), so a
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
 * Every shell of the sticker (one per colour) must use this same result, so
 * the walls between colours meet and only the outline is beveled.
 */
export function shellChamferFor(
  field: ProjectionField,
  sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'shellMm' | 'insetMm' | 'chamferMm'>,
  printed: (cell: number) => boolean,
  outside: 'none' | 'edge' = 'none',
): ShellChamfer | null {
  const spec = stickerChamfer(sticker)
  if (!spec) return null
  const { gridW, gridH } = field
  const solid = new Uint8Array(gridW * gridH)
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const i = gy * gridW + gx
      if (printed(i) && cellSolid(field, gx, gy)) solid[i] = 1
    }
  }
  return { drop: chamferVertexDrops(field, solid, spec, outside), side: spec.side }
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
