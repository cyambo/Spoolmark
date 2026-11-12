/**
 * Sticker preview via geometry-central's discrete logarithmic map (WASM).
 *
 * Pipeline:
 *   1. Weld STL verts
 *   2. Extract a local manifold face neighborhood around the seed
 *   3. AffineLocal log map → tangent (x,y) with |·| ≈ geodesic distance
 *   4. Rotate chart into the sticker frame and paint source triangles
 *
 * Falls back to null when the local patch is not manifold / WASM fails —
 * callers keep DecalGeometry as a last resort.
 */
import * as THREE from 'three'
import type { Sticker } from '../types'
import {
  closestWeldedVertex,
  weldTriangleMesh,
  type WeldedMesh,
} from './meshWeld'
import {
  euclideanFaceBall,
  geodesicFaceBall,
  isManifoldWithBoundary,
  logmapRadiusForSticker,
  type LogmapSubmesh,
} from './logmapNeighborhood'
import { computeLogMapXY } from './logmapWasm'
import {
  ensureBoundsTree,
  measureProjectorHalfDepth,
  projectionFrame,
  stickerWrapDeg,
  type ProjectionFrame,
  type ProjectionTarget,
} from './stickerProjection'

const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _c = new THREE.Vector3()
const _ab = new THREE.Vector3()
const _ac = new THREE.Vector3()
const _n = new THREE.Vector3()
const _closest = {
  point: new THREE.Vector3(),
  distance: 0,
  faceIndex: 0,
}

const weldCache = new WeakMap<THREE.BufferGeometry, WeldedMesh>()

function weldedFor(geometry: THREE.BufferGeometry): WeldedMesh {
  let w = weldCache.get(geometry)
  if (!w) {
    w = weldTriangleMesh(geometry)
    weldCache.set(geometry, w)
  }
  return w
}

function pickNeighborhood(
  welded: WeldedMesh,
  seed: number,
  radius: number,
): LogmapSubmesh | null {
  const geo = geodesicFaceBall(welded, seed, radius)
  if (geo && isManifoldWithBoundary(geo) && geo.nFaces >= 8) return geo

  const euc = euclideanFaceBall(welded, seed, radius)
  if (euc && isManifoldWithBoundary(euc) && euc.nFaces >= 8) return euc

  // Shrink until manifold — hollow shells often pinch past doorways.
  for (const scale of [0.85, 0.7, 0.55]) {
    const r = radius * scale
    const g2 = geodesicFaceBall(welded, seed, r)
    if (g2 && isManifoldWithBoundary(g2) && g2.nFaces >= 8) return g2
    const e2 = euclideanFaceBall(welded, seed, r)
    if (e2 && isManifoldWithBoundary(e2) && e2.nFaces >= 8) return e2
  }
  return geo && geo.nFaces >= 8 ? geo : euc
}

/**
 * Align arbitrary log-map axes to the sticker frame with a 2D Procrustes
 * rotation (and optional reflection) fit on near-seed vertices.
 */
export function alignLogmapToFrame(
  xy: Float64Array,
  sub: LogmapSubmesh,
  frame: ProjectionFrame,
): { cos: number; sin: number; flip: number } {
  const { positions, nVerts, seed } = sub
  const sx = positions[seed * 3]
  const sy = positions[seed * 3 + 1]
  const sz = positions[seed * 3 + 2]

  // Covariance between logmap (lx,ly) and planar (px,py).
  let a = 0
  let b = 0
  let c = 0
  let d = 0
  let n = 0
  const maxR = Math.max(frame.width, frame.height) * 0.55
  const minR = Math.max(frame.width, frame.height) * 0.05

  for (let i = 0; i < nVerts; i++) {
    const lx = xy[i * 2]
    const ly = xy[i * 2 + 1]
    if (!Number.isFinite(lx) || !Number.isFinite(ly)) continue
    const lr = Math.hypot(lx, ly)
    if (lr < minR || lr > maxR) continue
    const dx = positions[i * 3] - sx
    const dy = positions[i * 3 + 1] - sy
    const dz = positions[i * 3 + 2] - sz
    const px = dx * frame.x.x + dy * frame.x.y + dz * frame.x.z
    const py = dx * frame.y.x + dy * frame.y.y + dz * frame.y.z
    a += lx * px
    b += lx * py
    c += ly * px
    d += ly * py
    n++
  }

  if (n < 3) {
    return { cos: 1, sin: 0, flip: 1 }
  }

  // Polar decomposition of 2x2 M = [[a,b],[c,d]] ≈ R S.
  // For rotation: angle from (a+d, c-b); also test reflected fit.
  const det = a * d - b * c
  const flip = det < 0 ? -1 : 1
  const aa = a
  const bb = b
  const cc = flip * c
  const dd = flip * d
  const x = aa + dd
  const y = cc - bb
  const len = Math.hypot(x, y)
  if (len < 1e-12) return { cos: 1, sin: 0, flip: 1 }
  return { cos: x / len, sin: y / len, flip }
}

function logmapToStickerUV(
  lx: number,
  ly: number,
  align: { cos: number; sin: number; flip: number },
  frame: ProjectionFrame,
): { u: number; v: number } {
  const x = align.cos * lx + align.sin * ly
  const y = align.flip * (-align.sin * lx + align.cos * ly)
  return {
    u: x / frame.width + 0.5,
    v: 0.5 - y / frame.height,
  }
}

function seedVertexForSticker(
  geometry: THREE.BufferGeometry,
  welded: WeldedMesh,
  frame: ProjectionFrame,
): number {
  const bvh = ensureBoundsTree(geometry)
  const snap = bvh.closestPointToPoint(frame.origin, _closest, 0, 12)
  if (snap?.point) return closestWeldedVertex(welded, snap.point)
  return closestWeldedVertex(welded, frame.origin)
}

/**
 * Build a flush preview patch: original source triangles with log-map UVs.
 */
export async function buildLogmapPreviewGeometry(
  baseGeometry: THREE.BufferGeometry,
  sticker: ProjectionTarget &
    Pick<Sticker, 'width' | 'height' | 'rotation' | 'wrapDeg'>,
  options?: { extraOffsetMm?: number },
): Promise<THREE.BufferGeometry | null> {
  const frame = projectionFrame(sticker)
  const welded = weldedFor(baseGeometry)
  const seed = seedVertexForSticker(baseGeometry, welded, frame)
  const radius = logmapRadiusForSticker(sticker.width, sticker.height)
  const sub = pickNeighborhood(welded, seed, radius)
  if (!sub || !isManifoldWithBoundary(sub)) return null

  const result = await computeLogMapXY(
    sub.positions,
    sub.faces,
    sub.nVerts,
    sub.nFaces,
    sub.seed,
  )
  if (!result.ok) return null

  const align = alignLogmapToFrame(result.xy, sub, frame)

  // Per welded-global UV from submesh logmap.
  const globalUV = new Float32Array(welded.nVerts * 2)
  globalUV.fill(Number.NaN)
  for (let i = 0; i < welded.nVerts; i++) {
    const k = sub.keep[i]
    if (k < 0) continue
    const lx = result.xy[k * 2]
    const ly = result.xy[k * 2 + 1]
    if (!Number.isFinite(lx) || !Number.isFinite(ly)) continue
    const { u, v } = logmapToStickerUV(lx, ly, align, frame)
    globalUV[i * 2] = u
    globalUV[i * 2 + 1] = v
  }

  const posAttr = baseGeometry.getAttribute('position')
  const index = baseGeometry.getIndex()
  const nOrig = posAttr.count
  const triCount = index ? index.count / 3 : Math.floor(nOrig / 3)
  const lift = Math.max(0, options?.extraOffsetMm ?? 0)
  const pad = 0.02
  const wrapDeg = stickerWrapDeg(sticker)
  // Same wrap gate as Decal/field preview — log map reaches walls geodesically.
  const minDot = Math.cos((Math.min(wrapDeg, 160) * Math.PI) / 180)
  const measured = measureProjectorHalfDepth(
    ensureBoundsTree(baseGeometry),
    frame,
    wrapDeg,
  )
  // Depth along -projector: into grooves (+), above the plane toward ridges (-).
  const depthLimit = Math.max(2.5, measured.maxSurfaceDepth + 1.25)
  const ridge = Math.max(0.8, measured.maxSurfaceDepth * 0.15 + 0.4)

  const positions: number[] = []
  const uvs: number[] = []
  const normals: number[] = []

  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
    const r0 = welded.rep[i0]
    const r1 = welded.rep[i1]
    const r2 = welded.rep[i2]
    const u0 = globalUV[r0 * 2]
    const v0 = globalUV[r0 * 2 + 1]
    const u1 = globalUV[r1 * 2]
    const v1 = globalUV[r1 * 2 + 1]
    const u2 = globalUV[r2 * 2]
    const v2 = globalUV[r2 * 2 + 1]
    if (
      !Number.isFinite(u0) ||
      !Number.isFinite(u1) ||
      !Number.isFinite(u2) ||
      !Number.isFinite(v0) ||
      !Number.isFinite(v1) ||
      !Number.isFinite(v2)
    ) {
      continue
    }
    // Keep tris that overlap the sticker square (any vertex inside padded [0,1]²
    // or the triangle crosses it). Strict all-inside leaves holes on coarse meshes.
    const inside = (u: number, v: number) =>
      u >= -pad && u <= 1 + pad && v >= -pad && v <= 1 + pad
    if (!inside(u0, v0) && !inside(u1, v1) && !inside(u2, v2)) {
      // Also keep if centroid is inside — covers large tris spanning the border.
      const cu = (u0 + u1 + u2) / 3
      const cv = (v0 + v1 + v2) / 3
      if (!inside(cu, cv)) continue
    }
    _a.fromBufferAttribute(posAttr, i0)
    _b.fromBufferAttribute(posAttr, i1)
    _c.fromBufferAttribute(posAttr, i2)
    _ab.subVectors(_b, _a)
    _ac.subVectors(_c, _a)
    _n.copy(_ab).cross(_ac)
    if (_n.lengthSq() < 1e-14) continue
    _n.normalize()
    let facing = _n.dot(frame.z)
    if (facing < 0) {
      _n.negate()
      facing = -facing
    }
    if (facing < minDot) continue

    // Reject tray walls / far lids that the geodesic chart still reaches.
    const cx = (_a.x + _b.x + _c.x) / 3
    const cy = (_a.y + _b.y + _c.y) / 3
    const cz = (_a.z + _b.z + _c.z) / 3
    const depth =
      -((cx - frame.origin.x) * frame.z.x +
        (cy - frame.origin.y) * frame.z.y +
        (cz - frame.origin.z) * frame.z.z)
    if (depth > depthLimit || depth < -ridge) continue

    for (const [ii, uu, vv] of [
      [i0, u0, v0],
      [i1, u1, v1],
      [i2, u2, v2],
    ] as const) {
      _a.fromBufferAttribute(posAttr, ii)
      if (lift > 0) _a.addScaledVector(_n, lift)
      positions.push(_a.x, _a.y, _a.z)
      uvs.push(uu, vv)
      normals.push(_n.x, _n.y, _n.z)
    }
  }

  // Need a real patch — a single leftover triangle should not suppress Decal fallback.
  if (positions.length < 9 * 3) return null
  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  return geom
}
