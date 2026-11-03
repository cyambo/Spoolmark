import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import type { Sticker } from '../types'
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
const _walk = new THREE.Vector3()
const _prev = new THREE.Vector3()
const _tbx = new THREE.Vector3()
const _tby = new THREE.Vector3()
const _tn = new THREE.Vector3()
const _closest = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 }
const _triA = new THREE.Vector3()
const _triB = new THREE.Vector3()
const _triC = new THREE.Vector3()
const _ab = new THREE.Vector3()
const _ac = new THREE.Vector3()
const _faceN = new THREE.Vector3()

export function stickerWrapDeg(sticker: { wrapDeg?: number }): number {
  const value = sticker.wrapDeg ?? 80
  return Math.max(20, Math.min(180, value))
}

export function stickerProjectionRes(sticker: { width: number; height: number; projectRes?: number }) {
  const res = Math.max(6, Math.min(36, Math.round(sticker.projectRes ?? 20)))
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

function transportBasis(bx: THREE.Vector3, by: THREE.Vector3, n: THREE.Vector3) {
  bx.addScaledVector(n, -bx.dot(n))
  if (bx.lengthSq() < 1e-10) bx.crossVectors(by, n)
  bx.normalize()
  by.copy(n).cross(bx).normalize()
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

function snapOrigin(
  bvh: MeshBVH,
  geometry: THREE.BufferGeometry,
  frame: ProjectionFrame,
): { point: THREE.Vector3; normal: THREE.Vector3 } | null {
  const closest = bvh.closestPointToPoint(frame.origin, _closest, 0, 3)
  if (closest && closest.distance < 0.85) {
    const normal = surfaceNormal(geometry, closest.faceIndex, frame.z)
    frame.origin.copy(closest.point)
    return { point: closest.point.clone(), normal }
  }
  _ray.origin.copy(frame.origin).addScaledVector(frame.z, 2.5)
  _ray.direction.copy(frame.z).multiplyScalar(-1)
  const cast = bvh.raycastFirst(_ray, THREE.FrontSide, 0, 8)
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

/**
 * Walk one UV of the sticker square along the surface so the image wraps
 * instead of being clipped to the facing sheet.
 */
function projectPoint(
  bvh: MeshBVH,
  geometry: THREE.BufferGeometry,
  frame: ProjectionFrame,
  start: { point: THREE.Vector3; normal: THREE.Vector3 },
  u: number,
  v: number,
): ProjectedHit | null {
  const lx = (u - 0.5) * frame.width
  const ly = (0.5 - v) * frame.height
  const targetDist = Math.hypot(lx, ly)
  if (targetDist < 1e-5) {
    return { point: start.point.clone(), normal: start.normal.clone(), u, v, dist: 0 }
  }
  const dx = lx / targetDist
  const dy = ly / targetDist

  _walk.copy(start.point)
  _tn.copy(start.normal)
  _tbx.copy(frame.x)
  _tby.copy(frame.y)
  transportBasis(_tbx, _tby, _tn)

  const step = Math.min(0.4, Math.max(0.14, targetDist / 18))
  let traveled = 0
  while (traveled < targetDist - 1e-6) {
    const ds = Math.min(step, targetDist - traveled)
    _prev.copy(_walk)
    // Intended step in the current tangent plane.
    _planePoint.copy(_walk).addScaledVector(_tbx, dx * ds).addScaledVector(_tby, dy * ds)
    // Tight snap radius so we fall off openings instead of leaping to a rim/far wall.
    let snapped = bvh.closestPointToPoint(_planePoint, _closest, 0, ds * 1.45)
    if (!snapped || snapped.distance > ds * 1.25) {
      // Sharp crease: nudge into the volume and retry once (cube edges, flutes).
      _planePoint
        .copy(_prev)
        .addScaledVector(_tn, -Math.max(0.22, ds * 0.75))
        .addScaledVector(_tbx, dx * ds)
        .addScaledVector(_tby, dy * ds)
      snapped = bvh.closestPointToPoint(_planePoint, _closest, 0, ds * 1.8)
      if (!snapped || snapped.distance > ds * 1.5) return null
    }
    _walk.copy(snapped.point)
    // Require real progress along the intended UV direction. Rim-crawling around a
    // hole burns step budget sideways and would otherwise membrane the opening.
    const stepVecX = _walk.x - _prev.x
    const stepVecY = _walk.y - _prev.y
    const stepVecZ = _walk.z - _prev.z
    const progress =
      stepVecX * (_tbx.x * dx + _tby.x * dy) +
      stepVecY * (_tbx.y * dx + _tby.y * dy) +
      stepVecZ * (_tbx.z * dx + _tby.z * dy)
    if (progress < ds * 0.28) return null
    _tn.copy(surfaceNormal(geometry, snapped.faceIndex, _tn))
    // Reject opposite walls reached through an opening (cabin window, torus hole)
    // while still allowing ≈90° crease wraps (cube edges, hull chines).
    const intoModel = _walk.clone().sub(start.point).dot(start.normal)
    if (intoModel < -0.55 && _tn.dot(start.normal) < -0.2) return null
    if (_tn.dot(start.normal) < -0.15 && _tn.dot(frame.z) < 0.15) return null
    transportBasis(_tbx, _tby, _tn)
    traveled += ds
  }

  return {
    point: _walk.clone(),
    normal: _tn.clone(),
    u,
    v,
    dist: start.point.distanceTo(_walk),
  }
}

export function projectStickerField(
  geometry: THREE.BufferGeometry,
  target: ProjectionTarget,
  gridW: number,
  gridH: number,
): ProjectionField {
  const frame = projectionFrame(target)
  const bvh = ensureBoundsTree(geometry)
  const wrapDeg = stickerWrapDeg(target)
  const start = snapOrigin(bvh, geometry, frame)

  const hits: (ProjectedHit | null)[] = new Array(vertexCount(gridW, gridH))
  if (start) {
    for (let j = 0; j <= gridH; j++) {
      for (let i = 0; i <= gridW; i++) {
        const u = i / gridW
        const v = j / gridH
        hits[vertIndex(gridW, i, j)] = projectPoint(bvh, geometry, frame, start, u, v)
      }
    }
  }

  const cellW = frame.width / gridW
  const cellH = frame.height / gridH
  const connected = keepConnectedHits(hits, gridW, gridH, cellW, cellH)
  const kept = connected.reduce((n, hit) => n + (hit ? 1 : 0), 0)

  return {
    gridW,
    gridH,
    hits: connected,
    coverage: kept / hits.length,
    wrapDeg,
    cellW,
    cellH,
  }
}

function keepConnectedHits(
  hits: (ProjectedHit | null)[],
  gridW: number,
  gridH: number,
  cellW: number,
  cellH: number,
) {
  // Keep adjacency tight so opposite window-rim samples don't bridge openings.
  const limit = Math.max(cellW, cellH) * 1.65
  const limitSq = limit * limit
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
      if (here.point.distanceToSquared(next.point) > limitSq) continue
      keep[j] = true
      queue.push(j)
    }
  }
  return hits.map((hit, i) => (keep[i] ? hit : null))
}

function cellValid(
  field: ProjectionField,
  gx: number,
  gy: number,
  mask?: { alpha: number }[],
): boolean {
  if (mask && (mask[gy * field.gridW + gx]?.alpha ?? 0) < 24) return false
  const a = field.hits[vertIndex(field.gridW, gx, gy)]
  const b = field.hits[vertIndex(field.gridW, gx + 1, gy)]
  const c = field.hits[vertIndex(field.gridW, gx + 1, gy + 1)]
  const d = field.hits[vertIndex(field.gridW, gx, gy + 1)]
  return !!(a && b && c && d)
}

function pushOffset(
  positions: number[],
  uvs: number[],
  hit: ProjectedHit,
  offset: number,
) {
  positions.push(
    hit.point.x + hit.normal.x * offset,
    hit.point.y + hit.normal.y * offset,
    hit.point.z + hit.normal.z * offset,
  )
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

/** Textured surface that sits on the mesh. */
export function buildProjectedPatch(
  field: ProjectionField,
  offset = 0.04,
  mask?: { alpha: number }[],
): THREE.BufferGeometry | null {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const cache = new Map<string, number>()

  const vert = (i: number, j: number) => {
    const key = `${i}:${j}`
    const existing = cache.get(key)
    if (existing !== undefined) return existing
    const hit = field.hits[vertIndex(field.gridW, i, j)]
    if (!hit) return -1
    const idx = positions.length / 3
    pushOffset(positions, uvs, hit, offset)
    cache.set(key, idx)
    return idx
  }

  for (let gy = 0; gy < field.gridH; gy++) {
    for (let gx = 0; gx < field.gridW; gx++) {
      if (!cellValid(field, gx, gy, mask)) continue
      const a = vert(gx, gy)
      const b = vert(gx + 1, gy)
      const c = vert(gx + 1, gy + 1)
      const d = vert(gx, gy + 1)
      if (a < 0 || b < 0 || c < 0 || d < 0) continue
      // CCW from the projector so FrontSide faces outward along the normal.
      indices.push(a, d, c, a, c, b)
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

export function patchOffset(_sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'shellMm'>) {
  return 0.03
}

/** Viewer mesh sits flush on the surface. Raise height is for the exported solid. */
export function buildStickerDisplay(
  field: ProjectionField,
  _sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'shellMm'>,
  _ghost = false,
): THREE.BufferGeometry | null {
  return buildProjectedPatch(field, 0.02)
}
