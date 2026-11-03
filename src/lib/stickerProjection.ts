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
const _closest = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 }
const _triA = new THREE.Vector3()
const _triB = new THREE.Vector3()
const _triC = new THREE.Vector3()
const _ab = new THREE.Vector3()
const _ac = new THREE.Vector3()
const _faceN = new THREE.Vector3()
const _hitNormal = new THREE.Vector3()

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

function projectionDepthLimit(frame: ProjectionFrame, reach: number) {
  const span = Math.min(frame.width, frame.height)
  return Math.max(2.2, Math.min(reach * 0.45, span * 0.5))
}

function projectionClosestLimit(frame: ProjectionFrame) {
  const span = Math.min(frame.width, frame.height)
  return Math.min(2.4, Math.max(0.9, span * 0.22))
}

/** Sit the tangent plane on the mesh so rays start on the clicked surface. */
function snapFrameToSurface(
  bvh: MeshBVH,
  geometry: THREE.BufferGeometry,
  frame: ProjectionFrame,
  minAlign: number,
) {
  const closest = bvh.closestPointToPoint(frame.origin, _closest, 0, 3)
  if (closest && closest.distance < 0.85) {
    frame.origin.copy(closest.point)
    return
  }
  _ray.origin.copy(frame.origin).addScaledVector(frame.z, 2.5)
  _ray.direction.copy(frame.z).multiplyScalar(-1)
  const cast = bvh.raycastFirst(_ray, THREE.FrontSide, 0, 8)
  if (cast?.point) {
    const normal = hitNormal(geometry, cast)
    if (normal.dot(frame.z) >= minAlign * 0.45) {
      frame.origin.copy(cast.point)
    }
  }
}

function acceptHit(
  point: THREE.Vector3,
  normal: THREE.Vector3,
  frame: ProjectionFrame,
  u: number,
  v: number,
  dist: number,
  minAlign: number,
  maxDepth: number,
): ProjectedHit | null {
  const depth = _planePoint.dot(frame.z) - point.dot(frame.z)
  if (depth < -0.4 || depth > maxDepth) return null
  _hitNormal.copy(normal)
  if (_hitNormal.dot(frame.z) < 0 && dist < 0.55) _hitNormal.negate()
  if (_hitNormal.dot(frame.z) < minAlign) return null
  return { point: point.clone(), normal: _hitNormal.clone(), u, v, dist }
}

/**
 * Project one UV of the sticker square onto the nearest facing surface.
 * A short ray from the tangent plane keeps the outline square and avoids
 * punching through a torus hole or wrapping the back of the tube.
 */
function projectPoint(
  bvh: MeshBVH,
  geometry: THREE.BufferGeometry,
  frame: ProjectionFrame,
  u: number,
  v: number,
  reach: number,
  minAlign: number,
): ProjectedHit | null {
  const lx = (u - 0.5) * frame.width
  const ly = (0.5 - v) * frame.height
  _planePoint.copy(frame.origin).addScaledVector(frame.x, lx).addScaledVector(frame.y, ly)

  const maxDepth = projectionDepthLimit(frame, reach)
  const maxClosest = projectionClosestLimit(frame)

  _ray.origin.copy(_planePoint).addScaledVector(frame.z, 0.4)
  _ray.direction.copy(frame.z).multiplyScalar(-1)
  const cast = bvh.raycastFirst(_ray, THREE.FrontSide, 0, maxDepth + 0.8)
  if (cast?.point) {
    const accepted = acceptHit(
      cast.point,
      hitNormal(geometry, cast),
      frame,
      u,
      v,
      cast.distance,
      minAlign,
      maxDepth,
    )
    if (accepted) return accepted
  }

  const closest = bvh.closestPointToPoint(_planePoint, _closest, 0, maxClosest)
  if (!closest || closest.distance > maxClosest) return null
  return acceptHit(
    closest.point,
    triangleNormal(geometry, closest.faceIndex),
    frame,
    u,
    v,
    closest.distance,
    minAlign,
    maxDepth,
  )
}

export function projectStickerField(
  geometry: THREE.BufferGeometry,
  target: ProjectionTarget,
  gridW: number,
  gridH: number,
): ProjectionField {
  const frame = projectionFrame(target)
  const bvh = ensureBoundsTree(geometry)
  if (!geometry.boundingSphere) geometry.computeBoundingSphere()
  const reach = Math.max(8, (geometry.boundingSphere?.radius ?? 20) * 1.6)
  const wrapDeg = stickerWrapDeg(target)
  const minAlign = Math.cos((wrapDeg * Math.PI) / 180)

  snapFrameToSurface(bvh, geometry, frame, minAlign)

  const hits: (ProjectedHit | null)[] = new Array(vertexCount(gridW, gridH))
  for (let j = 0; j <= gridH; j++) {
    for (let i = 0; i <= gridW; i++) {
      const u = i / gridW
      const v = j / gridH
      hits[vertIndex(gridW, i, j)] = projectPoint(bvh, geometry, frame, u, v, reach, minAlign)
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
  const limit = Math.max(cellW, cellH) * 2.8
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

export function shellOffsets(sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'recessMm' | 'shellMm'>) {
  const overshoot = 0.08
  if (sticker.mode === 'raise') return { inner: -overshoot, outer: sticker.raiseMm }
  if (sticker.mode === 'recess') return { inner: -sticker.recessMm, outer: overshoot }
  if (sticker.mode === 'combined') return { inner: -sticker.recessMm, outer: sticker.raiseMm }
  return { inner: 0.02, outer: 0.02 + Math.max(0.05, sticker.shellMm) }
}

export function patchOffset(sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'recessMm' | 'shellMm'>) {
  if (sticker.mode === 'raise' || sticker.mode === 'combined') return 0.03
  if (sticker.mode === 'recess') return 0.03
  return 0.03
}

/** Viewer mesh sits on the surface. Raise height is for the exported solid. */
export function buildStickerDisplay(
  field: ProjectionField,
  _sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'recessMm' | 'shellMm'>,
  _ghost = false,
): THREE.BufferGeometry | null {
  return buildProjectedPatch(field, 0.02)
}
