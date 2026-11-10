import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import type { Sticker } from '../types'
import {
  selectSurfaceBandDepth,
  steepFacingFloor,
  surfaceDepthLimit,
} from './projectionPolicy'
import { stickerBasis } from './stickerFrame'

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
}

export interface ProjectionTarget {
  position: [number, number, number]
  normal: [number, number, number]
  rotation: number
  width: number
  height: number
  wrapDeg?: number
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

export function stickerProjectionRes(sticker: { width: number; height: number; projectRes?: number }) {
  // Allow denser grids for huge footprints (brain-sized stickers on ~80 models).
  const res = Math.max(6, Math.min(64, Math.round(sticker.projectRes ?? 20)))
  const gridW = res
  const gridH = Math.max(6, Math.round(res * (sticker.height / Math.max(sticker.width, 0.001))))
  return { gridW, gridH }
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
        const n = cast.face?.normal?.clone() ?? frame.z.clone()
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
  // Only footprints that rival the whole model (~80 long axis) need the hard
  // plane-slab clamp. Applying that clamp to normal ~12–40mm stickers was
  // starving brain sulci and forcing the sparse "oversized" field path —
  // which reads as shredded stickers on folded meshes.
  const span = Math.hypot(frame.width, frame.height)
  const oversized = span >= 64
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

/**
 * Orthographic (parallel) ray from the sticker plane onto the mesh.
 * Same model as DecalGeometry / vinyl-sticker projection: UVs live in the
 * tangent plane; depth + wrapDeg keep hits on the near, facing surface.
 *
 * Ray/triangle cracks (edge/vertex misses) leave pinholes in the grid, so a
 * tight closest-point fallback reseals those samples without leaping to far walls.
 */
function projectPoint(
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
    if (snap.distance > halfDepth * 1.35) continue
    const hit = acceptHit(frame, snap.point, normal, u, v, minDot, maxSurfaceDepth, {
      allowSteep,
    })
    if (hit) return hit
  }
  return null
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

  const hits: (ProjectedHit | null)[] = new Array(vertexCount(gridW, gridH))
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
  fillGridPinholes(hits, gridW, gridH)
  fillGridPinholes(hits, gridW, gridH)
  fillGridPinholes(hits, gridW, gridH)
  const connected = keepConnectedHits(
    hits,
    gridW,
    gridH,
    cellW,
    cellH,
    frame,
    maxSurfaceDepth,
    !!oversized,
  )
  const kept = connected.reduce((n, hit) => n + (hit ? 1 : 0), 0)

  return {
    gridW,
    gridH,
    hits: connected,
    coverage: kept / hits.length,
    wrapDeg,
    cellW,
    cellH,
    projectorZ: [frame.z.x, frame.z.y, frame.z.z],
  }
}

/**
 * Interpolate isolated null samples from their hit neighbors.
 * Seals single-cell ray cracks that jitter/closest-point still missed.
 */
function fillGridPinholes(
  hits: (ProjectedHit | null)[],
  gridW: number,
  gridH: number,
) {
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
}

function keepConnectedHits(
  hits: (ProjectedHit | null)[],
  gridW: number,
  gridH: number,
  cellW: number,
  cellH: number,
  frame?: ProjectionFrame,
  maxSurfaceDepth = 8,
  oversized = false,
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
  const depthJumpLimit = oversized
    ? Math.max(1.8, maxSurfaceDepth * 0.35 + 0.6)
    : Math.max(3.5, maxSurfaceDepth * 0.95 + 1.75)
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
    if (!frame) return dx * dx + dy * dy + dz * dz <= limitSq
    const along = dx * frame.z.x + dy * frame.z.y + dz * frame.z.z
    const latSq = dx * dx + dy * dy + dz * dz - along * along
    if (latSq > limitSq) return false
    if (Math.abs(along) > depthJumpLimit) return false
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

function cellCorners(
  field: ProjectionField,
  gx: number,
  gy: number,
  mask?: { alpha: number }[],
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
  mask?: { alpha: number }[],
): boolean {
  // Shells/prisms need a full quad; preview patches may triangulate 3-corners.
  return cellCorners(field, gx, gy, mask).count === 4
}

function cellRenderable(
  field: ProjectionField,
  gx: number,
  gy: number,
  mask?: { alpha: number }[],
): boolean {
  const { a, b, c, d, count } = cellCorners(field, gx, gy, mask)
  if (count < 3) return false
  // Reject cells whose corners span a groove cliff in 3D — those quads become
  // the floating "shred" triangles on brain-like meshes.
  const pts = [a, b, c, d].filter(Boolean) as ProjectedHit[]
  let maxSpan = 0
  let maxDepthDelta = 0
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      maxSpan = Math.max(maxSpan, pts[i].point.distanceTo(pts[j].point))
      maxDepthDelta = Math.max(maxDepthDelta, Math.abs(pts[i].dist - pts[j].dist))
    }
  }
  const cellSpan = Math.hypot(field.cellW, field.cellH)
  if (maxSpan > cellSpan * 2.8) return false
  if (maxDepthDelta > Math.max(2.2, cellSpan * 1.1)) return false
  return true
}

function pushOffset(
  positions: number[],
  uvs: number[],
  hit: ProjectedHit,
  offset: number,
  along?: THREE.Vector3 | null,
) {
  const nx = along?.x ?? hit.normal.x
  const ny = along?.y ?? hit.normal.y
  const nz = along?.z ?? hit.normal.z
  positions.push(hit.point.x + nx * offset, hit.point.y + ny * offset, hit.point.z + nz * offset)
  uvs.push(hit.u, hit.v)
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
}

/** Textured surface that sits on the mesh. */
export function buildProjectedPatch(
  field: ProjectionField,
  offset = 0.04,
  mask?: { alpha: number }[],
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

  const vert = (i: number, j: number) => {
    const key = `${i}:${j}`
    const existing = cache.get(key)
    if (existing !== undefined) return existing
    const hit = field.hits[vertIndex(field.gridW, i, j)]
    if (!hit) return -1
    const idx = positions.length / 3
    pushOffset(positions, uvs, hit, offset, along)
    cache.set(key, idx)
    return idx
  }

  for (let gy = 0; gy < field.gridH; gy++) {
    for (let gx = 0; gx < field.gridW; gx++) {
      if (!cellRenderable(field, gx, gy, mask)) continue
      const a = vert(gx, gy)
      const b = vert(gx + 1, gy)
      const c = vert(gx + 1, gy + 1)
      const d = vert(gx, gy + 1)
      if (a >= 0 && b >= 0 && c >= 0 && d >= 0) {
        // CCW from outside so FrontSide faces outward along the normal.
        indices.push(a, d, c, a, c, b)
      } else {
        // Seal pinholes when one corner missed — one triangle instead of a dropped quad.
        const tri = [a, d, c, b].filter((i) => i >= 0)
        if (tri.length === 3) indices.push(tri[0], tri[1], tri[2])
      }
    }
  }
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

/** Watertight volume between two normal offsets. */
export function buildProjectedShell(
  field: ProjectionField,
  innerOffset: number,
  outerOffset: number,
  mask?: { alpha: number }[],
): THREE.BufferGeometry | null {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const cache = new Map<string, number>()

  const vert = (i: number, j: number, which: 'in' | 'out') => {
    const key = `${i}:${j}:${which}`
    const existing = cache.get(key)
    if (existing !== undefined) return existing
    const hit = field.hits[vertIndex(field.gridW, i, j)]
    if (!hit) return -1
    const idx = positions.length / 3
    pushOffset(positions, uvs, hit, which === 'out' ? outerOffset : innerOffset)
    cache.set(key, idx)
    return idx
  }

  const valid = Array.from({ length: field.gridW * field.gridH }, (_, n) =>
    cellValid(field, n % field.gridW, Math.floor(n / field.gridW), mask),
  )

  for (let gy = 0; gy < field.gridH; gy++) {
    for (let gx = 0; gx < field.gridW; gx++) {
      if (!valid[gy * field.gridW + gx]) continue
      const oa = vert(gx, gy, 'out')
      const ob = vert(gx + 1, gy, 'out')
      const oc = vert(gx + 1, gy + 1, 'out')
      const od = vert(gx, gy + 1, 'out')
      const ia = vert(gx, gy, 'in')
      const ib = vert(gx + 1, gy, 'in')
      const ic = vert(gx + 1, gy + 1, 'in')
      const id = vert(gx, gy + 1, 'in')
      if ([oa, ob, oc, od, ia, ib, ic, id].some((n) => n < 0)) continue

      indices.push(oa, od, oc, oa, oc, ob)
      indices.push(ia, ib, ic, ia, ic, id)

      const left = gx === 0 || !valid[gy * field.gridW + (gx - 1)]
      const right = gx === field.gridW - 1 || !valid[gy * field.gridW + (gx + 1)]
      const bottom = gy === 0 || !valid[(gy - 1) * field.gridW + gx]
      const top = gy === field.gridH - 1 || !valid[(gy + 1) * field.gridW + gx]
      if (bottom) addWall(indices, oa, ob, ib, ia)
      if (right) addWall(indices, ob, oc, ic, ib)
      if (top) addWall(indices, oc, od, id, ic)
      if (left) addWall(indices, od, oa, ia, id)
    }
  }

  return finishGeometry(positions, uvs, indices)
}

export function buildProjectedCellPrism(
  field: ProjectionField,
  gx: number,
  gy: number,
  innerOffset: number,
  outerOffset: number,
): THREE.BufferGeometry | null {
  if (!cellValid(field, gx, gy)) return null
  return buildProjectedShell(
    {
      ...field,
      gridW: 1,
      gridH: 1,
      hits: [
        field.hits[vertIndex(field.gridW, gx, gy)],
        field.hits[vertIndex(field.gridW, gx + 1, gy)],
        field.hits[vertIndex(field.gridW, gx, gy + 1)],
        field.hits[vertIndex(field.gridW, gx + 1, gy + 1)],
      ],
    },
    innerOffset,
    outerOffset,
  )
}

export function fieldCellHit(field: ProjectionField, gx: number, gy: number): ProjectedHit | null {
  if (!cellValid(field, gx, gy)) return null
  const hits = [
    field.hits[vertIndex(field.gridW, gx, gy)],
    field.hits[vertIndex(field.gridW, gx + 1, gy)],
    field.hits[vertIndex(field.gridW, gx + 1, gy + 1)],
    field.hits[vertIndex(field.gridW, gx, gy + 1)],
  ].filter((h): h is ProjectedHit => !!h)
  if (hits.length === 0) return null
  const point = new THREE.Vector3()
  const normal = new THREE.Vector3()
  for (const hit of hits) {
    point.add(hit.point)
    normal.add(hit.normal)
  }
  point.multiplyScalar(1 / hits.length)
  normal.normalize()
  return {
    point,
    normal,
    u: (gx + 0.5) / field.gridW,
    v: (gy + 0.5) / field.gridH,
    dist: hits.reduce((s, h) => s + h.dist, 0) / hits.length,
  }
}

export function shellOffsets(sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'shellMm'>) {
  const overshoot = 0.08
  if (sticker.mode === 'raise') return { inner: -overshoot, outer: Math.max(0.05, sticker.raiseMm) }
  return { inner: 0.02, outer: 0.02 + Math.max(0.05, sticker.shellMm) }
}
