import * as THREE from 'three'
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js'
import type { MeshBVH } from 'three-mesh-bvh'
import type { Sticker } from '../types'
import {
  ensureBoundsTree,
  measureProjectorHalfDepth,
  projectionFrame,
  stickerWrapDeg,
  type ProjectionFrame,
  type ProjectionTarget,
} from './stickerProjection'

/**
 * Live sticker preview = Three.js DecalGeometry (clipped source triangles).
 *
 * Flush on the real mesh — not a UV-grid membrane (those bite jagged holes in
 * cabin roofs). After the library clip we keep only tris that:
 *   1. face the projector within wrapDeg
 *   2. sit on the first-hit surface along the projector ray (rejects far walls
 *      inside the same clip box on hollow models like Benchy)
 */

export function decalRotation(
  normal: [number, number, number],
  spin: number,
): THREE.Euler {
  const o = new THREE.Object3D()
  const n = new THREE.Vector3(...normal).normalize()
  o.lookAt(n)
  o.rotateZ(Math.PI)
  o.rotateY(Math.PI)
  o.rotateZ(spin)
  return o.rotation.clone()
}

/** Full projector Z size (box centered on the sticker plane). */
export function decalProjectorDepth(
  baseGeometry: THREE.BufferGeometry,
  sticker: ProjectionTarget & Pick<Sticker, 'mode' | 'raiseMm' | 'shellMm'>,
): number {
  const frame = projectionFrame(sticker)
  const wrapDeg = stickerWrapDeg(sticker)
  const measured = measureProjectorHalfDepth(
    ensureBoundsTree(baseGeometry),
    frame,
    wrapDeg,
  )

  let half = Math.max(0.4, Math.min(measured.maxSurfaceDepth + 0.2, 2.2))

  if (measured.bimodal) {
    const punch = measured.punchThroughAt
    half = Math.min(half, punch != null ? punch * 0.18 : 0.75, 0.75)
  }
  if (measured.oversized) {
    half = Math.min(half, 0.65)
  }

  return Math.min(4.5, Math.max(0.9, half * 2))
}

function appendTri(
  positions: number[],
  uvs: number[],
  normals: number[],
  pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  uv: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null,
  nrm: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null,
  i0: number,
  faceN: THREE.Vector3,
) {
  for (let k = 0; k < 3; k++) {
    const idx = i0 + k
    positions.push(pos.getX(idx), pos.getY(idx), pos.getZ(idx))
    if (uv) uvs.push(uv.getX(idx), uv.getY(idx))
    if (nrm) normals.push(nrm.getX(idx), nrm.getY(idx), nrm.getZ(idx))
    else normals.push(faceN.x, faceN.y, faceN.z)
  }
}

/**
 * Keep DecalGeometry tris on the near surface only.
 * Facing + first-hit depth along the projector (three-mesh-bvh).
 */
export function filterDecalNearSurface(
  geometry: THREE.BufferGeometry,
  bvh: MeshBVH,
  frame: ProjectionFrame,
  wrapDeg: number,
  depthTol = 1.15,
): THREE.BufferGeometry {
  const minDot = Math.cos((Math.min(wrapDeg, 160) * Math.PI) / 180)
  const pos = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  const nrm = geometry.getAttribute('normal')
  if (!pos || pos.count < 3) return geometry

  const positions: number[] = []
  const uvs: number[] = []
  const normals: number[] = []
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  const faceN = new THREE.Vector3()
  const centroid = new THREE.Vector3()
  const planePoint = new THREE.Vector3()
  const ray = new THREE.Ray()
  const probe = Math.max(frame.width, frame.height, 12) * 2

  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i)
    b.fromBufferAttribute(pos, i + 1)
    c.fromBufferAttribute(pos, i + 2)
    ab.subVectors(b, a)
    ac.subVectors(c, a)
    faceN.copy(ab).cross(ac)
    if (faceN.lengthSq() < 1e-14) continue
    faceN.normalize()
    let facing = faceN.dot(frame.z)
    if (facing < 0) {
      faceN.negate()
      facing = -facing
    }
    if (facing < minDot) continue

    centroid.copy(a).add(b).add(c).multiplyScalar(1 / 3)
    const depth = frame.origin.dot(frame.z) - centroid.dot(frame.z)
    const lx = centroid.clone().sub(frame.origin).dot(frame.x)
    const ly = centroid.clone().sub(frame.origin).dot(frame.y)
    planePoint
      .copy(frame.origin)
      .addScaledVector(frame.x, lx)
      .addScaledVector(frame.y, ly)
    ray.origin.copy(planePoint).addScaledVector(frame.z, probe)
    ray.direction.copy(frame.z).multiplyScalar(-1)
    const hit = bvh.raycastFirst(ray, THREE.FrontSide, 0, probe * 2)
    if (!hit?.point) continue
    const hitDepth = frame.origin.dot(frame.z) - hit.point.dot(frame.z)
    // Far wall / opposite cabin side: same UV box, much deeper along Z.
    if (Math.abs(depth - hitDepth) > depthTol) continue

    appendTri(positions, uvs, normals, pos, uv, nrm, i, faceN)
  }

  if (positions.length < 9) return geometry

  const filtered = new THREE.BufferGeometry()
  filtered.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  if (uvs.length) filtered.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  filtered.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.dispose()
  return filtered
}

/** @deprecated use filterDecalNearSurface */
export function filterDecalFacing(
  geometry: THREE.BufferGeometry,
  projectorZ: THREE.Vector3,
  wrapDeg: number,
): THREE.BufferGeometry {
  const frame: ProjectionFrame = {
    origin: new THREE.Vector3(),
    x: new THREE.Vector3(1, 0, 0),
    y: new THREE.Vector3(0, 1, 0),
    z: projectorZ.clone().normalize(),
    width: 1,
    height: 1,
  }
  // Facing-only path without BVH — keep for unit tests of wrapDeg.
  const minDot = Math.cos((Math.min(wrapDeg, 160) * Math.PI) / 180)
  const pos = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  const nrm = geometry.getAttribute('normal')
  if (!pos || pos.count < 3) return geometry
  const positions: number[] = []
  const uvs: number[] = []
  const normals: number[] = []
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  const faceN = new THREE.Vector3()
  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i)
    b.fromBufferAttribute(pos, i + 1)
    c.fromBufferAttribute(pos, i + 2)
    faceN.copy(ab.subVectors(b, a)).cross(ac.subVectors(c, a))
    if (faceN.lengthSq() < 1e-14) continue
    faceN.normalize()
    let facing = faceN.dot(frame.z)
    if (facing < 0) {
      faceN.negate()
      facing = -facing
    }
    if (facing < minDot) continue
    appendTri(positions, uvs, normals, pos, uv, nrm, i, faceN)
  }
  if (positions.length < 9) return geometry
  const filtered = new THREE.BufferGeometry()
  filtered.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  if (uvs.length) filtered.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  filtered.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.dispose()
  return filtered
}

/**
 * Flush DecalGeometry on the source mesh. Do not inflate along normals —
 * that opens the jagged roof "bite" holes.
 */
export function buildDecalPreviewGeometry(
  baseGeometry: THREE.BufferGeometry,
  sticker: ProjectionTarget &
    Pick<Sticker, 'width' | 'height' | 'mode' | 'raiseMm' | 'shellMm' | 'rotation' | 'wrapDeg'>,
  options?: { extraOffsetMm?: number },
): THREE.BufferGeometry | null {
  const bvh = ensureBoundsTree(baseGeometry)
  const frame = projectionFrame(sticker)
  const mesh = new THREE.Mesh(baseGeometry)
  mesh.updateMatrixWorld(true)

  const normal = new THREE.Vector3(...sticker.normal).normalize()
  const lift = Math.max(0, options?.extraOffsetMm ?? 0)
  const position = new THREE.Vector3(...sticker.position).addScaledVector(normal, lift)
  const orientation = decalRotation(sticker.normal, sticker.rotation)
  const size = new THREE.Vector3(
    sticker.width,
    sticker.height,
    decalProjectorDepth(baseGeometry, sticker),
  )

  let geometry: THREE.BufferGeometry = new DecalGeometry(
    mesh,
    position,
    orientation,
    size,
  )
  // Hollow shells: tighten wrap so vertical cabin walls across a doorway
  // don't stay in the same clip box as a roof sticker.
  const wrap = stickerWrapDeg(sticker)
  const measured = measureProjectorHalfDepth(bvh, frame, wrap)
  const previewWrap = measured.bimodal ? Math.min(wrap, 75) : wrap
  geometry = filterDecalNearSurface(geometry, bvh, frame, previewWrap)

  const count = geometry.getAttribute('position')?.count ?? 0
  if (count < 3) {
    geometry.dispose()
    return null
  }
  return geometry
}
