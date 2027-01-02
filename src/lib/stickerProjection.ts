import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import type { Sticker, StickerMapping, PaintDab } from '../types'
import {
  selectSurfaceBandDepth,
  steepFacingFloor,
  surfaceDepthLimit,
} from './projectionPolicy'
import { RAISE_OVERSHOOT_MM, stickerBasis, stickerInsetMm } from './stickerFrame'
import { foldGuide, guidedOffset, type FoldGuide } from './foldSafeOffset'
import { surfaceGraph } from './surfaceGraph'
import { DIAG_AC, DIAG_BD, DIAG_NONE, edgeTriangle } from './cellSplits'
import { wrapGrid, wrapLayout } from './stickerWrap'
import { areaKey, areaTest } from './paintArea'
import { reliefRangeMm, reliefVertexDrops, stickerHasRelief } from './stickerRelief'
import { stickerHasColorHeights } from './colorHeights'
import { cacheRoom } from './cacheRoom'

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
  /**
   * Wrap only: per cell, 1 where the sheet crumpled onto an earlier part of
   * itself (an inside corner). Those cells are left out of the sticker.
   */
  crumpled?: Uint8Array
  /**
   * Per cell, 1 where a stretched or steep quad still lies on the model (a
   * groove wall), so it prints although its corners are far apart.
   */
  hugging?: Uint8Array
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
  /** The painted area the sticker is limited to. */
  area?: PaintDab[]
}

const _ray = new THREE.Ray()
const _planePoint = new THREE.Vector3()
const _closest = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 }
const _triA = new THREE.Vector3()
const _triB = new THREE.Vector3()
const _triC = new THREE.Vector3()
const _ab = new THREE.Vector3()
const _ac = new THREE.Vector3()
const _faceN = new THREE.Vector3()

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

export function ensureBoundsTree(geometry: THREE.BufferGeometry): MeshBVH {
  const tagged = geometry as THREE.BufferGeometry & { boundsTree?: MeshBVH }
  if (tagged.boundsTree) return tagged.boundsTree
  const bvh = new MeshBVH(geometry)
  tagged.boundsTree = bvh
  return bvh
}

function vertexCount(gridW: number, gridH: number) {
  return (gridW + 1) * (gridH + 1)
}

function vertIndex(gridW: number, i: number, j: number) {
  return j * (gridW + 1) + i
}

function triangleNormal(geometry: THREE.BufferGeometry, faceIndex: number): THREE.Vector3 {
  const pos = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const ia = index ? index.getX(faceIndex * 3) : faceIndex * 3
  const ib = index ? index.getX(faceIndex * 3 + 1) : faceIndex * 3 + 1
  const ic = index ? index.getX(faceIndex * 3 + 2) : faceIndex * 3 + 2
  _triA.fromBufferAttribute(pos, ia)
  _triB.fromBufferAttribute(pos, ib)
  _triC.fromBufferAttribute(pos, ic)
  _ab.subVectors(_triB, _triA)
  _ac.subVectors(_triC, _triA)
  return _faceN.copy(_ab).cross(_ac).normalize().clone()
}

function hitNormal(geometry: THREE.BufferGeometry, hit: THREE.Intersection): THREE.Vector3 {
  const nrm = geometry.getAttribute('normal')
  const face = hit.face
  if (nrm && face) {
    const a = new THREE.Vector3().fromBufferAttribute(nrm, face.a)
    const b = new THREE.Vector3().fromBufferAttribute(nrm, face.b)
    const c = new THREE.Vector3().fromBufferAttribute(nrm, face.c)
    const bary = hit.barycoord
    if (bary) {
      return a.multiplyScalar(bary.x).add(b.multiplyScalar(bary.y)).add(c.multiplyScalar(bary.z)).normalize()
    }
    return a.add(b).add(c).normalize()
  }
  if (face) return face.normal.clone().normalize()
  if (typeof hit.faceIndex === 'number') return triangleNormal(geometry, hit.faceIndex)
  return new THREE.Vector3(0, 0, 1)
}

function surfaceNormal(
  geometry: THREE.BufferGeometry,
  faceIndex: number,
  previous: THREE.Vector3,
): THREE.Vector3 {
  const n = triangleNormal(geometry, faceIndex)
  if (n.dot(previous) < 0) n.negate()
  return n
}

/**
 * Fallback depth budget from sticker size alone (no mesh probe yet).
 * Real depth is measured per-placement in measureProjectorHalfDepth.
 */
export function projectorHalfDepth(frame: ProjectionFrame, wrapDeg: number): number {
  const span = Math.hypot(frame.width, frame.height)
  const wrapRad = (wrapDeg * Math.PI) / 180
  const curveBudget = Math.tan(Math.min(wrapRad, Math.PI / 2 - 0.08)) * span * 0.35
  return Math.max(1.2, Math.min(14, Math.max(span * 0.28, curveBudget)))
}

/**
 * Probe the mesh under the sticker footprint and return how far the projector
 * must reach to cover ridges AND grooves (e.g. brain sulci), without punching
 * through to a far wall on thin / cut models.
 */
export function measureProjectorHalfDepth(
  bvh: MeshBVH,
  frame: ProjectionFrame,
  wrapDeg: number,
): {
  halfDepth: number
  maxSurfaceDepth: number
  bimodal?: boolean
  oversized?: boolean
  /** First far-cluster depth when hollow/bimodal; preview stays below this. */
  punchThroughAt?: number
} {
  const fallback = projectorHalfDepth(frame, wrapDeg)
  const probe = Math.max(fallback * 4, Math.hypot(frame.width, frame.height) * 1.1, 12)
  const minDot = Math.cos((Math.min(wrapDeg, 160) * Math.PI) / 180)
  const depths: number[] = []
  const samples = 9
  for (let j = 0; j <= samples; j++) {
    for (let i = 0; i <= samples; i++) {
      const u = i / samples
      const v = j / samples
      const lx = (u - 0.5) * frame.width
      const ly = (0.5 - v) * frame.height
      _planePoint.copy(frame.origin).addScaledVector(frame.x, lx).addScaledVector(frame.y, ly)
      _ray.origin.copy(_planePoint).addScaledVector(frame.z, probe)
      _ray.direction.copy(frame.z).multiplyScalar(-1)
      // Prefer the FIRST facing hit on each ray. raycastFirst alone can miss when
      // a grazing lip is first; scan the sorted hit list for the near surface.
      const casts = bvh.raycast(_ray, THREE.FrontSide, 0, probe * 2) as THREE.Intersection[]
      if (!casts.length) continue
      casts.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))
      let nearDepth: number | null = null
      for (const cast of casts) {
        if (!cast.point) continue
        // Flat face normals on purpose, unlike the field's smoothed hitNormal:
        // the probe only sizes the ray slab, and the lenient facet normal lets
        // it reach a little further round curves. Smoothed normals here were
        // tried and lost ~1% of hits on cylinders for no net gain elsewhere.
        const n = cast.face?.normal ?? frame.z
        if (n.dot(frame.z) < minDot) continue
        const depth = frame.origin.dot(frame.z) - cast.point.dot(frame.z)
        if (depth <= -fallback) continue
        nearDepth = Math.max(0, depth)
        break
      }
      if (nearDepth != null) depths.push(nearDepth)
    }
  }
  if (depths.length < 4) {
    return { halfDepth: fallback, maxSurfaceDepth: fallback, oversized: false }
  }
  depths.sort((a, b) => a - b)
  const { maxSurface, bimodal, p50, punchThroughAt } = selectSurfaceBandDepth(depths)
  // Only footprints that rival the whole model need the hard plane-slab clamp.
  // Applying it to ordinary stickers starves grooves (e.g. brain sulci).
  const span = Math.hypot(frame.width, frame.height)
  const oversized = span >= 0.8 * modelLongAxis(bvh)
  let maxSurfaceDepth = Math.max(0.5, maxSurface)
  if (oversized) {
    const spanCap = Math.max(3.5, Math.min(8, span * 0.12 + 1.2))
    const grooveCap = p50 + 5
    maxSurfaceDepth = Math.max(0.5, Math.min(maxSurfaceDepth, spanCap, grooveCap))
  } else {
    // Local groove budget for normal stickers — enough for brain sulci without
    // the huge-footprint through-mesh path.
    maxSurfaceDepth = Math.max(0.5, Math.min(maxSurfaceDepth, p50 + 10, 16))
  }
  // Rays must reach measured grooves (hit depth ≤ halfDepth from the plane).
  const halfDepth = Math.min(
    oversized ? 12 : 22,
    Math.max(1.2, maxSurfaceDepth + 0.75, Math.min(fallback, maxSurfaceDepth + 2.5)),
  )
  return {
    halfDepth,
    maxSurfaceDepth,
    bimodal,
    oversized,
    punchThroughAt,
  }
}

function modelLongAxis(bvh: MeshBVH): number {
  const geometry = bvh.geometry
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const size = new THREE.Vector3()
  geometry.boundingBox!.getSize(size)
  return Math.max(size.x, size.y, size.z) || 80
}

function snapOrigin(
  bvh: MeshBVH,
  geometry: THREE.BufferGeometry,
  frame: ProjectionFrame,
  halfDepth: number,
): { point: THREE.Vector3; normal: THREE.Vector3 } | null {
  const closest = bvh.closestPointToPoint(frame.origin, _closest, 0, 3)
  if (closest && closest.distance < 0.85) {
    const normal = surfaceNormal(geometry, closest.faceIndex, frame.z)
    frame.origin.copy(closest.point)
    return { point: closest.point.clone(), normal }
  }
  _ray.origin.copy(frame.origin).addScaledVector(frame.z, halfDepth)
  _ray.direction.copy(frame.z).multiplyScalar(-1)
  const cast = bvh.raycastFirst(_ray, THREE.FrontSide, 0, halfDepth * 2)
  if (cast?.point) {
    const normal = hitNormal(geometry, cast)
    if (normal.dot(frame.z) < 0) normal.negate()
    frame.origin.copy(cast.point)
    return { point: cast.point.clone(), normal }
  }
  if (!closest) return null
  const normal = surfaceNormal(geometry, closest.faceIndex, frame.z)
  frame.origin.copy(closest.point)
  return { point: closest.point.clone(), normal }
}

function acceptHit(
  frame: ProjectionFrame,
  point: THREE.Vector3,
  normal: THREE.Vector3,
  u: number,
  v: number,
  minDot: number,
  maxSurfaceDepth: number,
  opts?: { allowSteep?: boolean },
): ProjectedHit | null {
  // Only allow tiny numerical flips — full backfaces are far walls / undersides.
  const facing = normal.dot(frame.z)
  if (facing < -0.12) return null
  if (facing < 0) normal.negate()
  // Groove walls may need a slightly looser facing gate than wrapDeg, but never
  // jump all the way to cos(160°) — that made wrapDeg a no-op on cylinders.
  let steepFloor = minDot
  if (opts?.allowSteep) {
    const wrapRad = Math.acos(THREE.MathUtils.clamp(minDot, -1, 1))
    steepFloor = Math.cos(Math.min(Math.PI - 0.05, wrapRad + (25 * Math.PI) / 180))
    // Absolute floor so extreme wrapDeg still rejects full backfaces.
    steepFloor = Math.max(steepFloor, steepFacingFloor(160))
  }
  if (normal.dot(frame.z) < steepFloor) return null
  // Drop punch-through hits deeper than the measured surface band.
  const depth = frame.origin.dot(frame.z) - point.dot(frame.z)
  if (depth > surfaceDepthLimit(maxSurfaceDepth)) return null
  return {
    point: point.clone(),
    normal,
    u,
    v,
    dist: frame.origin.distanceTo(point),
  }
}

/** How far above its start a sample's ray looks for a surface it began under (mm). */
const MAX_RISE_MM = 15

/**
 * Where the ray in `_ray` starts inside the model (a click in a groove, with a
 * ridge beside it standing higher than the rays start), the ridge's surface
 * above is what the sticker lies on: a ray cast down from inside saw nothing.
 */
function surfaceAbove(
  bvh: MeshBVH,
  geometry: THREE.BufferGeometry,
  frame: ProjectionFrame,
  halfDepth: number,
): { point: THREE.Vector3; normal: THREE.Vector3 } | null {
  const down = bvh.raycastFirst(_ray, THREE.DoubleSide)
  // Seen from behind: the ray is on its way out of the model.
  if (!down?.face || down.face.normal.dot(_ray.direction) <= 0) return null
  const up = new THREE.Ray(_ray.origin, frame.z.clone())
  const reach = Math.max(halfDepth, Math.min(MAX_RISE_MM, Math.hypot(frame.width, frame.height) * 0.5))
  const out = bvh.raycastFirst(up, THREE.DoubleSide, 0, reach)
  if (!out?.face || out.face.normal.dot(up.direction) <= 0) return null
  return { point: out.point, normal: hitNormal(geometry, out) }
}

/**
 * Orthographic (parallel) ray from the sticker plane onto the mesh.
 * Same model as DecalGeometry / vinyl-sticker projection: UVs live in the
 * tangent plane; depth + wrapDeg keep hits on the near, facing surface.
 *
 * Ray/triangle cracks (edge/vertex misses) leave pinholes in the grid, so a
 * tight closest-point fallback reseals those samples without leaping to far walls.
 */
function projectPointBelow(
  bvh: MeshBVH,
  geometry: THREE.BufferGeometry,
  frame: ProjectionFrame,
  u: number,
  v: number,
  halfDepth: number,
  minDot: number,
  maxSurfaceDepth: number,
  opts?: { allowSteep?: boolean },
): ProjectedHit | null {
  const allowSteep = opts?.allowSteep !== false
  const lx = (u - 0.5) * frame.width
  const ly = (0.5 - v) * frame.height

  _planePoint.copy(frame.origin).addScaledVector(frame.x, lx).addScaledVector(frame.y, ly)
  _ray.origin.copy(_planePoint).addScaledVector(frame.z, halfDepth)
  _ray.direction.copy(frame.z).multiplyScalar(-1)

  let sawGeometry = false
  // Collect all hits so overhanging ridges don't steal groove-floor samples.
  const casts = bvh.raycast(_ray, THREE.FrontSide, 0, halfDepth * 2) as THREE.Intersection[]
  if (casts.length) {
    sawGeometry = true
    casts.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))
    const scored = casts
      .map((c) => {
        const n = hitNormal(geometry, c)
        const facing = n.dot(frame.z)
        const depth = frame.origin.dot(frame.z) - c.point.dot(frame.z)
        return { c, n, facing, depth }
      })
      .filter((s) => s.depth <= surfaceDepthLimit(maxSurfaceDepth))
    if (scored.length) {
      const nearest = scored[0]
      // If the nearest hit is a steep overhang lip, prefer a deeper upward-facing hit.
      const preferred =
        nearest.facing < 0.35
          ? (scored.find((s) => s.facing >= 0.35) ?? nearest)
          : nearest
      const hit = acceptHit(
        frame,
        preferred.c.point,
        preferred.n,
        u,
        v,
        minDot,
        maxSurfaceDepth,
        { allowSteep },
      )
      if (hit) return hit
    }
  }

  // Tiny UV jitters catch most watertight cracks before we snap.
  const jitter = Math.max(frame.width, frame.height) * 0.0025
  for (const [jx, jy] of [
    [jitter, 0],
    [-jitter, 0],
    [0, jitter],
    [0, -jitter],
  ] as const) {
    _planePoint
      .copy(frame.origin)
      .addScaledVector(frame.x, lx + jx)
      .addScaledVector(frame.y, ly + jy)
    _ray.origin.copy(_planePoint).addScaledVector(frame.z, halfDepth)
    const retry = bvh.raycastFirst(_ray, THREE.FrontSide, 0, halfDepth * 2)
    if (retry?.point) {
      sawGeometry = true
      const hit = acceptHit(
        frame,
        retry.point,
        hitNormal(geometry, retry),
        u,
        v,
        minDot,
        maxSurfaceDepth,
        { allowSteep },
      )
      if (hit) return hit
    }
  }

  // Shallow snap only for true ray misses (cracks) — not deep wraps around edges.
  if (!sawGeometry) {
    _planePoint.copy(frame.origin).addScaledVector(frame.x, lx).addScaledVector(frame.y, ly)
    const snap = bvh.closestPointToPoint(_planePoint, _closest, 0, Math.min(halfDepth * 0.45, 2.2))
    if (!snap) return null
    const normal = surfaceNormal(geometry, snap.faceIndex, frame.z)
    const sx = snap.point.x - _planePoint.x
    const sy = snap.point.y - _planePoint.y
    const sz = snap.point.z - _planePoint.z
    const along = -(sx * frame.z.x + sy * frame.z.y + sz * frame.z.z)
    const latSq = sx * sx + sy * sy + sz * sz - along * along
    if (along < -0.1) return null
    if (latSq > (Math.max(frame.width, frame.height) * 0.06) ** 2) return null
    return acceptHit(frame, snap.point, normal, u, v, minDot, maxSurfaceDepth)
  }

  // Closest snap from points pushed into the volume — reaches groove floors
  // under overhanging gyri that the first parallel ray clipped on a ridge wall.
  // Only when a ray already saw geometry (not empty space past a hard edge).
  const pushDepths = [
    Math.min(halfDepth * 0.25, maxSurfaceDepth * 0.25),
    Math.min(halfDepth * 0.55, maxSurfaceDepth * 0.55),
    Math.min(halfDepth * 0.85, maxSurfaceDepth * 0.85),
  ]
  for (const push of pushDepths) {
    _planePoint
      .copy(frame.origin)
      .addScaledVector(frame.x, lx)
      .addScaledVector(frame.y, ly)
      .addScaledVector(frame.z, -push)
    const snap = bvh.closestPointToPoint(_planePoint, _closest, 0, halfDepth * 1.35)
    if (!snap) continue
    const normal = surfaceNormal(geometry, snap.faceIndex, frame.z)
    const planeX = frame.origin.x + frame.x.x * lx + frame.y.x * ly
    const planeY = frame.origin.y + frame.x.y * lx + frame.y.y * ly
    const planeZ = frame.origin.z + frame.x.z * lx + frame.y.z * ly
    const sx = snap.point.x - planeX
    const sy = snap.point.y - planeY
    const sz = snap.point.z - planeZ
    const along = -(sx * frame.z.x + sy * frame.z.y + sz * frame.z.z)
    const latSq = sx * sx + sy * sy + sz * sz - along * along
    if (along < -0.15) continue
    if (latSq > (Math.max(frame.width, frame.height) * 0.1) ** 2) continue
    const hit = acceptHit(frame, snap.point, normal, u, v, minDot, maxSurfaceDepth, {
      allowSteep,
    })
    if (hit) return hit
  }
  return null
}

function projectPoint(...args: Parameters<typeof projectPointBelow>): ProjectedHit | null {
  const below = projectPointBelow(...args)
  if (below) return below
  const [bvh, geometry, frame, u, v, halfDepth, minDot, maxSurfaceDepth, opts] = args
  _planePoint
    .copy(frame.origin)
    .addScaledVector(frame.x, (u - 0.5) * frame.width)
    .addScaledVector(frame.y, (0.5 - v) * frame.height)
  _ray.origin.copy(_planePoint).addScaledVector(frame.z, halfDepth)
  _ray.direction.copy(frame.z).multiplyScalar(-1)
  const rise = surfaceAbove(bvh, geometry, frame, halfDepth)
  // Only a ridge of the same surface: a roof or handle above the click isn't.
  if (!rise || !surfaceConnected(bvh, frame.origin, rise.point, rise.point.distanceTo(frame.origin) * 1.4 + 2)) return null
  return acceptHit(frame, rise.point, rise.normal, u, v, minDot, maxSurfaceDepth, { allowSteep: opts?.allowSteep !== false })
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
  const { halfDepth, maxSurfaceDepth, oversized } = measureProjectorHalfDepth(
    bvh,
    frame,
    wrapDeg,
  )
  const wrapDot = Math.cos((wrapDeg * Math.PI) / 180)
  // Huge stickers on organic meshes: a tilted plane slab + loose wrapDeg lets
  // sidewall rays paint the far hemisphere (96mm on brain TOP looked like it
  // shredded through to the bottom). Keep facing near the placement normal.
  const minDot = oversized
    ? Math.max(wrapDot, Math.cos((65 * Math.PI) / 180))
    : wrapDot
  const start = snapOrigin(bvh, geometry, frame, halfDepth)

  const hits: (ProjectedHit | null)[] = new Array(vertexCount(gridW, gridH)).fill(null)
  if (start) {
    // Keep the click/placement normal as the projector axis. Re-basing onto a
    // faceted triangle normal tilts parallel rays so the center sample can miss.
    for (let j = 0; j <= gridH; j++) {
      for (let i = 0; i <= gridW; i++) {
        const u = i / gridW
        const v = j / gridH
        hits[vertIndex(gridW, i, j)] = projectPoint(
          bvh,
          geometry,
          frame,
          u,
          v,
          halfDepth,
          minDot,
          maxSurfaceDepth,
          { allowSteep: !oversized },
        )
      }
    }
  }

  const cellW = frame.width / gridW
  const cellH = frame.height / gridH
  // Multiple passes: sealing one crack can enclose the next.
  const filled = [
    ...fillGridPinholes(hits, gridW, gridH),
    ...fillGridPinholes(hits, gridW, gridH),
    ...fillGridPinholes(hits, gridW, gridH),
  ]
  const connected = keepConnectedHits(
    hits,
    gridW,
    gridH,
    cellW,
    cellH,
    frame,
    maxSurfaceDepth,
    !!oversized,
    bvh,
  )
  if (!oversized) recoverGrooves(connected, gridW, gridH, geometry, bvh, frame, halfDepth, minDot, maxSurfaceDepth)
  // A filled sample is its neighbors' average, which between a ridge and a
  // groove or over a corner lies off the model (in the air or inside it) by
  // about the sticker's thickness: the sticker floated or sank there. Put it
  // on the surface. Only now, after keepConnectedHits: the average is what
  // keeps a crack from splitting the grid, and moving it sideways onto a wall
  // could cut a piece off.
  for (const hit of filled) {
    if (!connected[hit.index]) continue
    const snap = bvh.closestPointToPoint(hit.hit.point, _closest)
    if (!snap) continue
    hit.hit.point.copy(snap.point)
    hit.hit.dist = frame.origin.distanceTo(snap.point)
  }

  return withHugging(bvh, {
    gridW,
    gridH,
    hits: connected,
    coverage: connected.reduce((n, hit) => n + (hit ? 1 : 0), 0) / hits.length,
    wrapDeg,
    cellW,
    cellH,
    projectorZ: [frame.z.x, frame.z.y, frame.z.z],
    mapping: 'project',
  })
}

/** How much deeper than the measured band a groove may be followed (mm). */
const GROOVE_EXTRA_MM = 12
/** Longest step between neighboring samples down a groove wall (mm). */
const GROOVE_STEP_MM = 8

/**
 * The measured depth band keeps rays off the far side of the model, but it
 * also cut off the floors of deep grooves, leaving gaps across the picture.
 * Grow back into them from the samples already placed: a dropped sample's
 * first hit is taken when it is a short walk over the surface from a
 * neighbor's, which a far wall or another part behind never is.
 */
function recoverGrooves(
  hits: (ProjectedHit | null)[],
  gridW: number,
  gridH: number,
  geometry: THREE.BufferGeometry,
  bvh: MeshBVH,
  frame: ProjectionFrame,
  halfDepth: number,
  minDot: number,
  maxSurfaceDepth: number,
) {
  const cols = gridW + 1
  const deepest = surfaceDepthLimit(maxSurfaceDepth) + GROOVE_EXTRA_MM
  const around = (k: number) => {
    const x = k % cols
    const y = (k - x) / cols
    const list: number[] = []
    if (x > 0) list.push(k - 1)
    if (x < gridW) list.push(k + 1)
    if (y > 0) list.push(k - cols)
    if (y < gridH) list.push(k + cols)
    return list
  }
  // First hit per dropped sample, found once.
  const first = new Map<number, ProjectedHit | null>()
  const firstHit = (k: number) => {
    let hit = first.get(k)
    if (hit !== undefined) return hit
    const u = (k % cols) / gridW
    const v = Math.floor(k / cols) / gridH
    _ray.origin
      .copy(frame.origin)
      .addScaledVector(frame.x, (u - 0.5) * frame.width)
      .addScaledVector(frame.y, (0.5 - v) * frame.height)
      .addScaledVector(frame.z, halfDepth)
    _ray.direction.copy(frame.z).multiplyScalar(-1)
    const cast = bvh.raycastFirst(_ray, THREE.FrontSide, 0, halfDepth + deepest)
    hit = cast ? acceptHit(frame, cast.point, hitNormal(geometry, cast), u, v, minDot, deepest, { allowSteep: true }) : null
    first.set(k, hit)
    return hit
  }
  const queue: number[] = []
  for (let k = 0; k < hits.length; k++) {
    if (!hits[k] && around(k).some((n) => hits[n])) queue.push(k)
  }
  for (let q = 0; q < queue.length; q++) {
    const k = queue[q]!
    if (hits[k]) continue
    const hit = firstHit(k)
    if (!hit) continue
    const joined = around(k).some((n) => {
      const from = hits[n]
      if (!from) return false
      const step = from.point.distanceTo(hit.point)
      return step <= GROOVE_STEP_MM && surfaceConnected(bvh, from.point, hit.point, step * 2 + 1)
    })
    if (!joined) continue
    hits[k] = hit
    for (const n of around(k)) if (!hits[n]) queue.push(n)
  }
}

/** Longest side of a stretched cell that can still count as lying on the model (mm). */
const HUG_MAX_MM = 6

/**
 * Marks the cells whose corners are far apart yet whose sides and middle stay
 * on the model: steep groove walls, not quads bridging an opening.
 */
function withHugging(bvh: MeshBVH, field: ProjectionField): ProjectionField {
  const { gridW, gridH, hits } = field
  const hugging = new Uint8Array(gridW * gridH)
  const mid = new THREE.Vector3()
  const near = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 }
  const onModel = (length: number) => {
    const allowed = Math.min(0.6, Math.max(0.15, length * 0.12))
    return !!bvh.closestPointToPoint(mid, near, 0, allowed)
  }
  let any = false
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const a = hits[vertIndex(gridW, gx, gy)]
      const b = hits[vertIndex(gridW, gx + 1, gy)]
      const c = hits[vertIndex(gridW, gx + 1, gy + 1)]
      const d = hits[vertIndex(gridW, gx, gy + 1)]
      if (!a || !b || !c || !d || cellRenderable(field, a, b, c, d)) continue
      if (field.mapping === 'wrap' && cellFolded(a, b, c, d)) continue
      // The four sides and both diagonals.
      const pairs = [[a, b], [b, c], [c, d], [d, a], [a, c], [b, d]] as const
      const lies = pairs.every(([p, q]) => {
        const length = p.point.distanceTo(q.point)
        if (length > HUG_MAX_MM) return false
        mid.addVectors(p.point, q.point).multiplyScalar(0.5)
        return onModel(length)
      })
      if (!lies) continue
      hugging[gy * gridW + gx] = 1
      any = true
    }
  }
  return any ? { ...field, hugging } : field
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
  const { samples, flattened } = wrapGrid(bvh, frame.origin, frame, xs, ys, { stopAtBack: !!target.noWrapBack })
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
  const layout = wrapLayout(hits, gridW, gridH, frame.width, frame.height)
  const { crumpled } = layout
  // A flattened sheet never laps itself, and its bumps' turning normals would
  // pass for laps.
  const layers = flattened ? new Uint8Array(gridW * gridH) : layout.layers
  return withHugging(bvh, {
    gridW,
    gridH,
    hits,
    coverage: kept / hits.length,
    wrapDeg: stickerWrapDeg(target),
    cellW: frame.width / gridW,
    cellH: frame.height / gridH,
    projectorZ: [frame.z.x, frame.z.y, frame.z.z],
    mapping: 'wrap',
    overlapLayer: layers,
    crumpled: crumpled.some(Boolean) ? crumpled : undefined,
  })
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
    areaKey(sticker.area),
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
  // The unpainted field is cached on its own, so each dab only has to re-mask it.
  const field = sticker.area?.length
    ? limitToArea(
        projectStickerFieldCached(geometry, { ...sticker, area: undefined }, gridOverride),
        geometry,
        sticker.area,
      )
    : projectStickerField(geometry, sticker, gridW, gridH)
  entries.push({ key, field })
  if (entries.length > cacheRoom()) entries.shift()
  return field
}

/**
 * The field with the samples outside the painted area dropped. Everything
 * built from the field (preview, print check, exports) then stops at the
 * area's edge, as it does at a rim.
 */
function limitToArea(
  field: ProjectionField,
  geometry: THREE.BufferGeometry,
  area: PaintDab[],
): ProjectionField {
  const inArea = areaTest(area, area.some((d) => d.fillDeg !== undefined || d.loopEdge) ? ensureBoundsTree(geometry) : undefined)
  const hits = field.hits.map((h) => (h && inArea(h.point.x, h.point.y, h.point.z) ? h : null))
  return { ...field, hits }
}

/**
 * Interpolate isolated null samples from their hit neighbors.
 * Seals single-cell ray cracks that jitter/closest-point still missed.
 * Returns the samples it filled (see projectStickerField, which puts them on
 * the surface).
 */
function fillGridPinholes(
  hits: (ProjectedHit | null)[],
  gridW: number,
  gridH: number,
): { index: number; hit: ProjectedHit }[] {
  const patches: { index: number; hit: ProjectedHit }[] = []
  for (let j = 0; j <= gridH; j++) {
    for (let i = 0; i <= gridW; i++) {
      const index = vertIndex(gridW, i, j)
      if (hits[index]) continue
      const neighbors = [
        [i - 1, j],
        [i + 1, j],
        [i, j - 1],
        [i, j + 1],
      ]
        .filter(([x, y]) => x >= 0 && y >= 0 && x <= gridW && y <= gridH)
        .map(([x, y]) => hits[vertIndex(gridW, x, y)])
        .filter((h): h is ProjectedHit => !!h)
      // Prefer four cardinals (enclosed crack). Allow three when depths agree so
      // oversized footprints on folded meshes (brain sulci) don't stay Swiss cheese.
      if (neighbors.length < 3) continue
      if (neighbors.length === 3) {
        const ds = neighbors.map((n) => n.dist)
        const spread = Math.max(...ds) - Math.min(...ds)
        if (spread > 1.75) continue
      }

      const point = new THREE.Vector3()
      const normal = new THREE.Vector3()
      let dist = 0
      for (const n of neighbors) {
        point.add(n.point)
        normal.add(n.normal)
        dist += n.dist
      }
      const inv = 1 / neighbors.length
      point.multiplyScalar(inv)
      normal.normalize()
      // Reject if neighbors themselves span an opening (far apart in 3D).
      let maxPair = 0
      let nearPair = Infinity
      for (let a = 0; a < neighbors.length; a++) {
        for (let b = a + 1; b < neighbors.length; b++) {
          const d = neighbors[a].point.distanceToSquared(neighbors[b].point)
          maxPair = Math.max(maxPair, d)
          nearPair = Math.min(nearPair, d)
        }
      }
      if (nearPair < Infinity && nearPair > 1e-10 && maxPair > nearPair * 8) continue
      patches.push({
        index,
        hit: {
          point,
          normal,
          u: i / gridW,
          v: j / gridH,
          dist: dist * inv,
        },
      })
    }
  }
  for (const { index, hit } of patches) hits[index] = hit
  return patches
}

function keepConnectedHits(
  hits: (ProjectedHit | null)[],
  gridW: number,
  gridH: number,
  cellW: number,
  cellH: number,
  frame: ProjectionFrame,
  maxSurfaceDepth: number,
  oversized: boolean,
  bvh: MeshBVH,
) {
  // Drop islands separated by openings (windows) so shells don't bridge.
  // Compare LATERAL distance in the sticker plane so ridge↔groove neighbors
  // (large depth delta, small UV step) stay connected on brain-like surfaces.
  const limit = Math.max(cellW, cellH) * (oversized ? 2.4 : 3.6)
  const limitSq = limit * limit
  // Reject UV neighbors that sit almost on the same projector ray but at very
  // different depths (roof → chimney / near wall → far cabin through a window).
  // Oversized organic meshes: a loose jump walks the BFS around the silhouette
  // onto the far hemisphere (96mm brain TOP → bottom shreds).
  // Oversized: also cap the per-step slope (~65°) so fine grids can't creep
  // down steep sides one small step at a time.
  const depthJumpLimit = oversized
    ? Math.min(Math.max(1.8, maxSurfaceDepth * 0.35 + 0.6), Math.max(0.5, Math.max(cellW, cellH) * 2.2))
    : Math.max(3.5, maxSurfaceDepth * 0.95 + 1.75)
  // Depth steps past this get the (slower) walk-over-the-surface check.
  const gapCheckDepth = Math.max(1.5, Math.max(cellW, cellH) * 3)
  let start = vertIndex(gridW, Math.round(gridW / 2), Math.round(gridH / 2))
  if (!hits[start]) {
    let best = -1
    let bestD = Infinity
    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i]
      if (!hit) continue
      const d = (hit.u - 0.5) ** 2 + (hit.v - 0.5) ** 2
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    start = best
  }
  if (start < 0 || !hits[start]) return hits.map(() => null)

  const neighborOk = (a: ProjectedHit, b: ProjectedHit) => {
    const dx = a.point.x - b.point.x
    const dy = a.point.y - b.point.y
    const dz = a.point.z - b.point.z
    const along = dx * frame.z.x + dy * frame.z.y + dz * frame.z.z
    const latSq = dx * dx + dy * dy + dz * dz - along * along
    if (latSq > limitSq) return false
    if (Math.abs(along) > depthJumpLimit) return false
    // A big depth step is fine down a groove wall, but not onto a different
    // part of the model that only sits behind the sticker (a knot's other
    // strand, a handle): those are far apart when walking over the surface.
    if (Math.abs(along) > gapCheckDepth) {
      const step = Math.sqrt(latSq + along * along)
      if (!surfaceConnected(bvh, a.point, b.point, step * 2.5 + 2)) return false
    }
    return true
  }

  const keep = new Array(hits.length).fill(false)
  const queue = [start]
  keep[start] = true
  const cols = gridW + 1
  while (queue.length) {
    const i = queue.pop()!
    const x = i % cols
    const y = Math.floor(i / cols)
    const here = hits[i]
    if (!here) continue
    const neighbors = [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ]
    for (const [nx, ny] of neighbors) {
      if (nx < 0 || ny < 0 || nx > gridW || ny > gridH) continue
      const j = vertIndex(gridW, nx, ny)
      const next = hits[j]
      if (!next || keep[j]) continue
      if (!neighborOk(here, next)) continue
      keep[j] = true
      queue.push(j)
    }
  }
  return hits.map((hit, i) => (keep[i] ? hit : null))
}

const _nearA = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 }
const _nearB = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 }
/** Give up (and trust the depth gates) past this many faces per query. */
const SURFACE_WALK_MAX_FACES = 60000

/**
 * True when `a` and `b` are joined by a walk over the mesh surface that stays
 * inside the ellipsoid |x − a| + |x − b| ≤ maxLen. A groove floor is reached
 * down its wall; a separate part of the model that only sits behind the
 * sticker (a knot's other strand, a handle) is not.
 */
export function surfaceConnected(
  bvh: MeshBVH,
  a: THREE.Vector3,
  b: THREE.Vector3,
  maxLen: number,
): boolean {
  const fa = bvh.closestPointToPoint(a, _nearA)?.faceIndex
  const fb = bvh.closestPointToPoint(b, _nearB)?.faceIndex
  if (fa == null || fb == null) return true
  if (fa === fb) return true
  const graph = surfaceGraph(bvh)
  const { neighbor, centroid, radius, visited } = graph
  const stamp = ++graph.stamp
  if (stamp >= 0x7fffffff) {
    visited.fill(0)
    graph.stamp = 1
  }
  const inside = (f: number) => {
    const x = centroid[f * 3]
    const y = centroid[f * 3 + 1]
    const z = centroid[f * 3 + 2]
    const da = Math.hypot(x - a.x, y - a.y, z - a.z)
    const db = Math.hypot(x - b.x, y - b.y, z - b.z)
    return da + db - 2 * radius[f] <= maxLen
  }
  // Best-first toward b: connected pairs (the common case) finish quickly.
  const heap: number[] = []
  const key: number[] = []
  const push = (f: number) => {
    const d = Math.hypot(centroid[f * 3] - b.x, centroid[f * 3 + 1] - b.y, centroid[f * 3 + 2] - b.z)
    heap.push(f)
    key.push(d)
    let i = heap.length - 1
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (key[parent] <= key[i]) break
      ;[heap[parent], heap[i]] = [heap[i], heap[parent]]
      ;[key[parent], key[i]] = [key[i], key[parent]]
      i = parent
    }
  }
  const pop = (): number => {
    const top = heap[0]
    const lastF = heap.pop()!
    const lastK = key.pop()!
    if (heap.length) {
      heap[0] = lastF
      key[0] = lastK
      let i = 0
      for (;;) {
        const l = i * 2 + 1
        const r = l + 1
        let m = i
        if (l < heap.length && key[l] < key[m]) m = l
        if (r < heap.length && key[r] < key[m]) m = r
        if (m === i) break
        ;[heap[m], heap[i]] = [heap[i], heap[m]]
        ;[key[m], key[i]] = [key[i], key[m]]
        i = m
      }
    }
    return top
  }
  visited[fa] = stamp
  push(fa)
  let seen = 0
  while (heap.length) {
    const f = pop()
    if (f === fb) return true
    if (++seen > SURFACE_WALK_MAX_FACES) return true
    for (let k: number = f * 3; k < f * 3 + 3; k++) {
      const g = neighbor[k]
      if (g < 0 || visited[g] === stamp) continue
      visited[g] = stamp
      if (!inside(g)) continue
      push(g)
    }
  }
  return false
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
  if (field.crumpled?.[gy * field.gridW + gx]) return false
  const { a, b, c, d, count } = cellCorners(field, gx, gy, mask)
  // Shells and the preview patch both need a full quad.
  return count === 4 && (!!field.hugging?.[gy * field.gridW + gx] || cellRenderable(field, a!, b!, c!, d!))
}

/**
 * A full quad that isn't torn: its corners neither stretch far apart in 3D
 * nor step across a groove cliff in depth.
 */
function cellRenderable(
  field: ProjectionField,
  a: ProjectedHit,
  b: ProjectedHit,
  c: ProjectedHit,
  d: ProjectedHit,
): boolean {
  // Cells torn like this become the floating "shred" triangles on brain-like
  // meshes: corners on either side of a sulcus land far apart (stretched) or
  // at very different depths along the ray (a cliff).
  const pts = [a, b, c, d]
  let maxCornerDistance = 0
  let maxDepthDelta = 0
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      maxCornerDistance = Math.max(maxCornerDistance, pts[i].point.distanceTo(pts[j].point))
      maxDepthDelta = Math.max(maxDepthDelta, Math.abs(pts[i].dist - pts[j].dist))
    }
  }
  const cellDiagonal = Math.hypot(field.cellW, field.cellH)
  if (maxCornerDistance > cellDiagonal * 2.8) return false
  if (maxDepthDelta > Math.max(2.2, cellDiagonal * 1.1)) return false
  // Wrap: a cell whose corners came out in mirror order has folded over (two
  // columns or rows crossed where the surface pinches) — a crumple, not vinyl.
  if (field.mapping === 'wrap' && cellFolded(a, b, c, d)) return false
  return true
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
  sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'insetMm' | 'chamferMm' | 'relief' | 'colorHeights'>,
  printed: (cell: number) => boolean,
  outside: 'none' | 'edge' = 'none',
  /**
   * Relief heights per cell (0 … 1, see stickerRelief) for a sticker that
   * has one: the top drops to follow them, under the chamfer's own drop.
   */
  relief?: ArrayLike<number> | null,
): ShellChamfer | null {
  const spec = stickerChamfer(sticker)
  const useRelief = !!relief && (stickerHasRelief(sticker) || stickerHasColorHeights(sticker))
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
