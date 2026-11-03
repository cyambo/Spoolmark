import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  ensureBoundsTree,
  projectionFrame,
  stickerWrapDeg,
  type ProjectionTarget,
} from './stickerProjection'

export interface DecalVert {
  x: number
  y: number
  z: number
  nx: number
  ny: number
  nz: number
  u: number
  v: number
  depth: number
}

export interface DecalMesh {
  positions: number[]
  normals: number[]
  uvs: number[]
  indices: number[]
}

const _box = new THREE.Box3()
const _corner = new THREE.Vector3()
const _ab = new THREE.Vector3()
const _ac = new THREE.Vector3()
const _faceN = new THREE.Vector3()
const _pa = new THREE.Vector3()
const _pb = new THREE.Vector3()
const _pc = new THREE.Vector3()
const _ray = new THREE.Ray()
const _planePoint = new THREE.Vector3()

function decalWrapDeg(wrapDeg: number) {
  return Math.min(Math.max(wrapDeg, 20), 70)
}

function projectionMaxDepth(width: number, height: number, wrapDeg: number, reach: number) {
  const span = Math.min(width, height)
  const wrapRad = (decalWrapDeg(wrapDeg) * Math.PI) / 180
  const local = 1.3 + span * 0.22 * (1 - Math.cos(wrapRad))
  return Math.min(reach * 0.2, Math.max(1.6, local))
}

function toVert(
  frame: { origin: THREE.Vector3; x: THREE.Vector3; y: THREE.Vector3; z: THREE.Vector3; width: number; height: number },
  px: number,
  py: number,
  pz: number,
  nx: number,
  ny: number,
  nz: number,
): DecalVert {
  const rx = px - frame.origin.x
  const ry = py - frame.origin.y
  const rz = pz - frame.origin.z
  const sx = rx * frame.x.x + ry * frame.x.y + rz * frame.x.z
  const sy = rx * frame.y.x + ry * frame.y.y + rz * frame.y.z
  const sz = rx * frame.z.x + ry * frame.z.y + rz * frame.z.z
  return {
    x: px,
    y: py,
    z: pz,
    nx,
    ny,
    nz,
    u: sx / frame.width + 0.5,
    v: 0.5 - sy / frame.height,
    depth: -sz,
  }
}

function lerpVert(a: DecalVert, b: DecalVert, t: number): DecalVert {
  const s = 1 - t
  const nx = a.nx * s + b.nx * t
  const ny = a.ny * s + b.ny * t
  const nz = a.nz * s + b.nz * t
  const nlen = Math.hypot(nx, ny, nz) || 1
  return {
    x: a.x * s + b.x * t,
    y: a.y * s + b.y * t,
    z: a.z * s + b.z * t,
    nx: nx / nlen,
    ny: ny / nlen,
    nz: nz / nlen,
    u: a.u * s + b.u * t,
    v: a.v * s + b.v * t,
    depth: a.depth * s + b.depth * t,
  }
}

function planeT(a: number, b: number, plane: number) {
  const d = a - b
  if (Math.abs(d) < 1e-12) return 0
  return Math.min(1, Math.max(0, (a - plane) / d))
}

function clipPoly(
  poly: DecalVert[],
  inside: (v: DecalVert) => boolean,
  tAt: (a: DecalVert, b: DecalVert) => number,
): DecalVert[] {
  if (poly.length === 0) return poly
  const out: DecalVert[] = []
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i]
    const prev = poly[(i + poly.length - 1) % poly.length]
    const curIn = inside(cur)
    const prevIn = inside(prev)
    if (curIn) {
      if (!prevIn) out.push(lerpVert(prev, cur, tAt(prev, cur)))
      out.push(cur)
    } else if (prevIn) {
      out.push(lerpVert(prev, cur, tAt(prev, cur)))
    }
  }
  return out
}

function clipToProjector(poly: DecalVert[], maxDepth: number): DecalVert[] {
  let next = clipPoly(poly, (v) => v.u >= 0, (a, b) => planeT(a.u, b.u, 0))
  next = clipPoly(next, (v) => v.u <= 1, (a, b) => planeT(a.u, b.u, 1))
  next = clipPoly(next, (v) => v.v >= 0, (a, b) => planeT(a.v, b.v, 0))
  next = clipPoly(next, (v) => v.v <= 1, (a, b) => planeT(a.v, b.v, 1))
  next = clipPoly(next, (v) => v.depth >= -0.2, (a, b) => planeT(a.depth, b.depth, -0.2))
  return clipPoly(next, (v) => v.depth <= maxDepth, (a, b) => planeT(a.depth, b.depth, maxDepth))
}

function readCorner(
  geometry: THREE.BufferGeometry,
  faceIndex: number,
  corner: number,
  fallback: THREE.Vector3,
) {
  const pos = geometry.getAttribute('position')
  const nrm = geometry.getAttribute('normal')
  const index = geometry.getIndex()
  const vi = index ? index.getX(faceIndex * 3 + corner) : faceIndex * 3 + corner
  if (!pos || vi >= pos.count) {
    return { x: fallback.x, y: fallback.y, z: fallback.z, nx: 0, ny: 0, nz: 1 }
  }
  return {
    x: pos.getX(vi),
    y: pos.getY(vi),
    z: pos.getZ(vi),
    nx: nrm ? nrm.getX(vi) : 0,
    ny: nrm ? nrm.getY(vi) : 0,
    nz: nrm ? nrm.getZ(vi) : 1,
  }
}

function vertKey(v: DecalVert) {
  return `${v.x.toFixed(5)}|${v.y.toFixed(5)}|${v.z.toFixed(5)}`
}

function maskAllows(
  u: number,
  v: number,
  mask?: { alpha: number }[],
  gridW?: number,
  gridH?: number,
) {
  if (!mask || !gridW || !gridH) return true
  const gx = Math.min(gridW - 1, Math.max(0, Math.floor(u * gridW)))
  const gy = Math.min(gridH - 1, Math.max(0, Math.floor(v * gridH)))
  return (mask[gy * gridW + gx]?.alpha ?? 0) >= 24
}

/** Clip the model's own triangles to the sticker projector. */
export function clipProjectedDecal(
  geometry: THREE.BufferGeometry,
  target: ProjectionTarget,
  mask?: { alpha: number }[],
  maskGrid?: { gridW: number; gridH: number },
): DecalMesh | null {
  const frame = projectionFrame(target)
  const bvh = ensureBoundsTree(geometry)
  if (!geometry.boundingSphere) geometry.computeBoundingSphere()
  const reach = Math.max(8, (geometry.boundingSphere?.radius ?? 20) * 1.6)
  const wrapDeg = stickerWrapDeg(target)
  const minAlign = Math.cos((decalWrapDeg(wrapDeg) * Math.PI) / 180)
  const maxDepth = projectionMaxDepth(frame.width, frame.height, wrapDeg, reach)

  _box.makeEmpty()
  for (const su of [-0.5, 0.5]) {
    for (const sv of [-0.5, 0.5]) {
      for (const sd of [-0.2, maxDepth]) {
        _corner
          .copy(frame.origin)
          .addScaledVector(frame.x, su * frame.width)
          .addScaledVector(frame.y, sv * frame.height)
          .addScaledVector(frame.z, -sd)
        _box.expandByPoint(_corner)
      }
    }
  }

  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const cache = new Map<string, number>()

  const pushVert = (v: DecalVert) => {
    const key = vertKey(v)
    const existing = cache.get(key)
    if (existing !== undefined) return existing
    const idx = positions.length / 3
    positions.push(v.x, v.y, v.z)
    normals.push(v.nx, v.ny, v.nz)
    uvs.push(v.u, v.v)
    cache.set(key, idx)
    return idx
  }

  bvh.shapecast({
    intersectsBounds: (box) => box.intersectsBox(_box),
    intersectsTriangle: (tri, triIndex) => {
      _pa.copy(tri.a)
      _pb.copy(tri.b)
      _pc.copy(tri.c)
      _ab.subVectors(_pb, _pa)
      _ac.subVectors(_pc, _pa)
      _faceN.copy(_ab).cross(_ac)
      if (_faceN.lengthSq() < 1e-12) return false
      _faceN.normalize()
      if (_faceN.dot(frame.z) < minAlign) return false

      const ca = readCorner(geometry, triIndex, 0, _pa)
      const cb = readCorner(geometry, triIndex, 1, _pb)
      const cc = readCorner(geometry, triIndex, 2, _pc)
      const match =
        Math.hypot(ca.x - _pa.x, ca.y - _pa.y, ca.z - _pa.z) < 1e-5 &&
        Math.hypot(cb.x - _pb.x, cb.y - _pb.y, cb.z - _pb.z) < 1e-5 &&
        Math.hypot(cc.x - _pc.x, cc.y - _pc.y, cc.z - _pc.z) < 1e-5
      const nA = match ? [ca.nx, ca.ny, ca.nz] : [_faceN.x, _faceN.y, _faceN.z]
      const nB = match ? [cb.nx, cb.ny, cb.nz] : [_faceN.x, _faceN.y, _faceN.z]
      const nC = match ? [cc.nx, cc.ny, cc.nz] : [_faceN.x, _faceN.y, _faceN.z]
      const nlenA = Math.hypot(nA[0], nA[1], nA[2]) || 1
      const nlenB = Math.hypot(nB[0], nB[1], nB[2]) || 1
      const nlenC = Math.hypot(nC[0], nC[1], nC[2]) || 1
      const poly = clipToProjector(
        [
          toVert(frame, _pa.x, _pa.y, _pa.z, nA[0] / nlenA, nA[1] / nlenA, nA[2] / nlenA),
          toVert(frame, _pb.x, _pb.y, _pb.z, nB[0] / nlenB, nB[1] / nlenB, nB[2] / nlenB),
          toVert(frame, _pc.x, _pc.y, _pc.z, nC[0] / nlenC, nC[1] / nlenC, nC[2] / nlenC),
        ],
        maxDepth,
      )
      if (poly.length < 3) return false

      const cu = (poly[0].u + poly[1].u + poly[2].u) / 3
      const cv = (poly[0].v + poly[1].v + poly[2].v) / 3
      if (!maskAllows(cu, cv, mask, maskGrid?.gridW, maskGrid?.gridH)) return false

      const i0 = pushVert(poly[0])
      for (let i = 1; i < poly.length - 1; i++) {
        const i1 = pushVert(poly[i])
        const i2 = pushVert(poly[i + 1])
        if (i0 === i1 || i1 === i2 || i2 === i0) continue
        indices.push(i0, i1, i2)
      }
      return false
    },
  })

  if (indices.length < 3) return null
  return { positions, normals, uvs, indices }
}

function finishDecal(positions: number[], uvs: number[], indices: number[]): THREE.BufferGeometry | null {
  if (indices.length < 3 || positions.length < 9) return null
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  return geometry
}

function offsetPositions(
  decal: DecalMesh,
  offset: number,
  along?: THREE.Vector3,
) {
  const positions: number[] = []
  for (let i = 0; i < decal.positions.length; i += 3) {
    if (along) {
      positions.push(
        decal.positions[i] + along.x * offset,
        decal.positions[i + 1] + along.y * offset,
        decal.positions[i + 2] + along.z * offset,
      )
    } else {
      positions.push(
        decal.positions[i] + decal.normals[i] * offset,
        decal.positions[i + 1] + decal.normals[i + 1] * offset,
        decal.positions[i + 2] + decal.normals[i + 2] * offset,
      )
    }
  }
  return positions
}

/** Textured surface that sits on the model's own triangles. */
export function buildDecalPatch(
  geometry: THREE.BufferGeometry,
  target: ProjectionTarget,
  offset = 0.04,
  mask?: { alpha: number }[],
  maskGrid?: { gridW: number; gridH: number },
  along: 'normal' | 'projector' = 'normal',
): THREE.BufferGeometry | null {
  const decal = clipProjectedDecal(geometry, target, mask, maskGrid)
  if (!decal) return null
  const dir = along === 'projector' ? projectionFrame(target).z : undefined
  return finishDecal(offsetPositions(decal, offset, dir), decal.uvs, decal.indices)
}

/** Watertight volume between two normal offsets of the clipped decal. */
export function buildDecalShell(
  geometry: THREE.BufferGeometry,
  target: ProjectionTarget,
  innerOffset: number,
  outerOffset: number,
  mask?: { alpha: number }[],
  maskGrid?: { gridW: number; gridH: number },
): THREE.BufferGeometry | null {
  const decal = clipProjectedDecal(geometry, target, mask, maskGrid)
  if (!decal) return null

  const outer = offsetPositions(decal, outerOffset)
  const inner = offsetPositions(decal, innerOffset)
  const positions = outer.concat(inner)
  const uvs = decal.uvs.concat(decal.uvs)
  const n = decal.positions.length / 3
  const indices: number[] = []

  for (let i = 0; i < decal.indices.length; i += 3) {
    const a = decal.indices[i]
    const b = decal.indices[i + 1]
    const c = decal.indices[i + 2]
    indices.push(a, b, c)
    indices.push(a + n, c + n, b + n)
  }

  const directed = new Map<string, [number, number]>()
  const addDir = (a: number, b: number) => {
    const rev = `${b}:${a}`
    if (directed.has(rev)) directed.delete(rev)
    else directed.set(`${a}:${b}`, [a, b])
  }
  for (let i = 0; i < decal.indices.length; i += 3) {
    addDir(decal.indices[i], decal.indices[i + 1])
    addDir(decal.indices[i + 1], decal.indices[i + 2])
    addDir(decal.indices[i + 2], decal.indices[i])
  }
  for (const [a, b] of directed.values()) {
    indices.push(a, b, b + n, a, b + n, a + n)
  }

  return finishDecal(positions, uvs, indices)
}

function castFrameUv(
  bvh: ReturnType<typeof ensureBoundsTree>,
  frame: ReturnType<typeof projectionFrame>,
  u: number,
  v: number,
  reach: number,
  minAlign: number,
  maxDepth: number,
): { point: THREE.Vector3; normal: THREE.Vector3; u: number; v: number } | null {
  const lx = (u - 0.5) * frame.width
  const ly = (0.5 - v) * frame.height
  _planePoint.copy(frame.origin).addScaledVector(frame.x, lx).addScaledVector(frame.y, ly)
  _ray.origin.copy(_planePoint).addScaledVector(frame.z, reach)
  _ray.direction.copy(frame.z).multiplyScalar(-1)
  const cast = bvh.raycastFirst(_ray, THREE.FrontSide, 0, reach * 2)
  if (!cast?.point) return null
  const depth = _planePoint.dot(frame.z) - cast.point.dot(frame.z)
  if (depth > maxDepth || depth < -0.2) return null
  const normal = cast.face?.normal.clone().normalize() ?? frame.z.clone()
  if (normal.dot(frame.z) < minAlign) return null
  return { point: cast.point.clone(), normal, u, v }
}

function buildUvRim(
  geometry: THREE.BufferGeometry,
  target: ProjectionTarget,
  innerOffset: number,
  outerOffset: number,
): THREE.BufferGeometry | null {
  const frame = projectionFrame(target)
  const bvh = ensureBoundsTree(geometry)
  if (!geometry.boundingSphere) geometry.computeBoundingSphere()
  const reach = Math.max(8, (geometry.boundingSphere?.radius ?? 20) * 1.6)
  const wrapDeg = stickerWrapDeg(target)
  const minAlign = Math.cos((decalWrapDeg(wrapDeg) * Math.PI) / 180)
  const maxDepth = projectionMaxDepth(frame.width, frame.height, wrapDeg, reach)
  const steps = 28
  const maxStep = Math.hypot(frame.width, frame.height) / steps * 2.4

  const edges: [number, number, number, number][] = [
    [0, 0, 1, 0],
    [1, 0, 1, 1],
    [1, 1, 0, 1],
    [0, 1, 0, 0],
  ]

  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  const push = (
    point: THREE.Vector3,
    normal: THREE.Vector3,
    offset: number,
    u: number,
    v: number,
  ) => {
    const idx = positions.length / 3
    positions.push(
      point.x + normal.x * offset,
      point.y + normal.y * offset,
      point.z + normal.z * offset,
    )
    uvs.push(u, v)
    return idx
  }

  for (const [u0, v0, u1, v1] of edges) {
    const samples: NonNullable<ReturnType<typeof castFrameUv>>[] = []
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const hit = castFrameUv(
        bvh,
        frame,
        u0 + (u1 - u0) * t,
        v0 + (v1 - v0) * t,
        reach,
        minAlign,
        maxDepth,
      )
      if (hit) samples.push(hit)
    }
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i]
      const b = samples[i + 1]
      if (a.point.distanceTo(b.point) > maxStep) continue
      const i0 = push(a.point, a.normal, outerOffset, a.u, a.v)
      const i1 = push(b.point, b.normal, outerOffset, b.u, b.v)
      const i2 = push(b.point, b.normal, innerOffset, b.u, b.v)
      const i3 = push(a.point, a.normal, innerOffset, a.u, a.v)
      indices.push(i0, i1, i2, i0, i2, i3)
    }
  }

  return finishDecal(positions, uvs, indices)
}

/** Raised sticker: smooth cap plus a UV-rectangle rim, no jagged clip walls. */
export function buildRaisedDecal(
  geometry: THREE.BufferGeometry,
  target: ProjectionTarget,
  innerOffset: number,
  outerOffset: number,
  mask?: { alpha: number }[],
  maskGrid?: { gridW: number; gridH: number },
): THREE.BufferGeometry | null {
  const cap = buildDecalPatch(geometry, target, outerOffset, mask, maskGrid)
  const rim = buildUvRim(geometry, target, innerOffset, outerOffset)
  if (!cap) return rim
  if (!rim) return cap
  const merged = mergeGeometries([cap, rim], false)
  cap.dispose()
  rim.dispose()
  return merged
}
