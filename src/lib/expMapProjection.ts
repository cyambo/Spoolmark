/**
 * Surface-flood sticker projection for folded meshes.
 *
 * Vinyl / Decal / pure ExpMap each fail a different way on brain-like geometry:
 *   - Planar Decal / raycast: only paints what a flat projector box sees → peaks
 *   - Pure geodesic ExpMap (Schmidt): chart length is consumed by sulcus walls,
 *     so groove floors under the sticker footprint fall outside [0,1]² → shreds
 *
 * This hybrid keeps the useful parts of both:
 *   1. Flood the welded mesh from the seed so walls & floors are *visited*
 *      even when occluded from the projector.
 *   2. Assign UVs by planar sticker-frame projection so anything under the
 *      footprint stays inside the image square (continuous look).
 *
 * ExpMap references still apply for the geodesic walk / weld adjacency:
 * "Interactive Decal Compositing with Discrete Exponential Maps"
 * https://www.dgp.toronto.edu/~rms/pubs/DecalingTR06.pdf
 */
import * as THREE from 'three'
import type { Sticker } from '../types'
import {
  ensureBoundsTree,
  measureProjectorHalfDepth,
  projectionFrame,
  stickerWrapDeg,
  type ProjectionFrame,
} from './stickerProjection'

export type ExpMapResult = {
  /** Per-vertex sticker UVs; NaN means outside the decal. */
  uvs: Float32Array
  /** Geodesic graph distance from the seed; Infinity if unvisited. */
  dist: Float64Array
  visited: number
  seedVertex: number
}

type Adj = { to: number; len: number }[]

export type MeshAdjacency = {
  adj: Adj[]
  /** Welded representative for each vertex index. */
  rep: Int32Array
}

const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _c = new THREE.Vector3()
const _n = new THREE.Vector3()
const _tmp = new THREE.Vector3()
const _tmp2 = new THREE.Vector3()
const _closest = {
  point: new THREE.Vector3(),
  distance: 0,
  faceIndex: 0,
}

/** Area-weighted vertex normals for welded representatives (and aliased dupes). */
function buildVertexNormals(
  posAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  index: THREE.BufferAttribute | null,
  rep: Int32Array,
): Float32Array {
  const nVerts = posAttr.count
  const out = new Float32Array(nVerts * 3)
  const triCount = index ? index.count / 3 : Math.floor(nVerts / 3)
  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
    _a.fromBufferAttribute(posAttr, i0)
    _b.fromBufferAttribute(posAttr, i1)
    _c.fromBufferAttribute(posAttr, i2)
    _tmp.subVectors(_b, _a)
    _tmp2.subVectors(_c, _a)
    _n.copy(_tmp).cross(_tmp2)
    if (!(_n.lengthSq() > 1e-20)) continue
    const r0 = rep[i0]
    const r1 = rep[i1]
    const r2 = rep[i2]
    out[r0 * 3] += _n.x
    out[r0 * 3 + 1] += _n.y
    out[r0 * 3 + 2] += _n.z
    out[r1 * 3] += _n.x
    out[r1 * 3 + 1] += _n.y
    out[r1 * 3 + 2] += _n.z
    out[r2 * 3] += _n.x
    out[r2 * 3 + 1] += _n.y
    out[r2 * 3 + 2] += _n.z
  }
  for (let i = 0; i < nVerts; i++) {
    const r = rep[i]
    if (r !== i) {
      out[i * 3] = out[r * 3]
      out[i * 3 + 1] = out[r * 3 + 1]
      out[i * 3 + 2] = out[r * 3 + 2]
      continue
    }
    const x = out[i * 3]
    const y = out[i * 3 + 1]
    const z = out[i * 3 + 2]
    const len = Math.hypot(x, y, z)
    if (len > 1e-12) {
      out[i * 3] = x / len
      out[i * 3 + 1] = y / len
      out[i * 3 + 2] = z / len
    } else {
      out[i * 3] = 0
      out[i * 3 + 1] = 1
      out[i * 3 + 2] = 0
    }
  }
  return out
}

function readNormal(normals: Float32Array, vert: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(normals[vert * 3], normals[vert * 3 + 1], normals[vert * 3 + 2])
}

/**
 * Build undirected edge adjacency with lengths.
 * STL meshes duplicate vertices per triangle — weld by position so geodesic
 * walks can cross triangle boundaries.
 */
export function buildMeshAdjacency(
  geometry: THREE.BufferGeometry,
  weldEps = 1e-4,
): MeshAdjacency {
  const posAttr = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const n = posAttr.count
  const adj: Adj[] = Array.from({ length: n }, () => [])
  const inv = 1 / Math.max(weldEps, 1e-8)
  const cellKey = (x: number, y: number, z: number) =>
    `${Math.round(x * inv)}:${Math.round(y * inv)}:${Math.round(z * inv)}`

  const rep = new Int32Array(n)
  const buckets = new Map<string, number[]>()
  for (let i = 0; i < n; i++) {
    _a.fromBufferAttribute(posAttr, i)
    const key = cellKey(_a.x, _a.y, _a.z)
    let list = buckets.get(key)
    if (!list) {
      list = []
      buckets.set(key, list)
    }
    let found = -1
    for (const j of list) {
      _b.fromBufferAttribute(posAttr, j)
      if (_a.distanceToSquared(_b) <= weldEps * weldEps) {
        found = j
        break
      }
    }
    if (found < 0) {
      list.push(i)
      rep[i] = i
    } else {
      rep[i] = found
    }
  }

  const seen = new Set<string>()
  const addEdge = (ia: number, ib: number) => {
    const i = rep[ia]
    const j = rep[ib]
    if (i === j) return
    const a = i < j ? i : j
    const b = i < j ? j : i
    const key = `${a}:${b}`
    if (seen.has(key)) return
    seen.add(key)
    _a.fromBufferAttribute(posAttr, i)
    _b.fromBufferAttribute(posAttr, j)
    const len = _a.distanceTo(_b)
    if (!(len > 1e-12)) return
    adj[i].push({ to: j, len })
    adj[j].push({ to: i, len })
  }

  const triCount = index ? index.count / 3 : Math.floor(n / 3)
  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
    addEdge(i0, i1)
    addEdge(i1, i2)
    addEdge(i2, i0)
  }

  return { adj, rep }
}

function planarUv(
  px: number,
  py: number,
  pz: number,
  frame: ProjectionFrame,
): { u: number; v: number; lx: number; ly: number; depth: number } {
  const dx = px - frame.origin.x
  const dy = py - frame.origin.y
  const dz = pz - frame.origin.z
  const lx = dx * frame.x.x + dy * frame.x.y + dz * frame.x.z
  const ly = dx * frame.y.x + dy * frame.y.y + dz * frame.y.z
  const depth = -(dx * frame.z.x + dy * frame.z.y + dz * frame.z.z)
  return {
    lx,
    ly,
    depth,
    u: lx / frame.width + 0.5,
    v: 0.5 - ly / frame.height,
  }
}

/**
 * Compute surface-flood UVs for a sticker seed on `geometry`.
 * UVs are planar sticker-image coords [0,1]² (v=0 at image top); the flood
 * walks mesh connectivity so occluded groove surfaces under the footprint
 * still receive UVs.
 */
export function computeExpMapUVs(
  geometry: THREE.BufferGeometry,
  frame: ProjectionFrame,
  wrapDeg: number,
  options?: {
    meshAdj?: MeshAdjacency
    radiusScale?: number
    maxSurfaceDepth?: number
  },
): ExpMapResult {
  const posAttr = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const nVerts = posAttr.count
  const meshAdj = options?.meshAdj ?? buildMeshAdjacency(geometry)
  const { adj, rep } = meshAdj
  const normals = buildVertexNormals(posAttr, index, rep)
  const radiusScale = options?.radiusScale ?? 1.12

  const halfW = frame.width * 0.5
  const halfH = frame.height * 0.5
  // Planar extent — anything under the sticker rectangle (plus pad).
  const stopUv = Math.max(halfW, halfH) * radiusScale
  // Graph distance must be long enough to dive into grooves and climb out.
  const stopDist = Math.hypot(halfW, halfH) * radiusScale * 6.0

  let maxDepth = options?.maxSurfaceDepth
  if (maxDepth == null) {
    const measured = measureProjectorHalfDepth(
      ensureBoundsTree(geometry),
      frame,
      wrapDeg,
    )
    maxDepth = measured.maxSurfaceDepth
  }
  // Depth band: below the plane into grooves, slight ridge allowance above.
  const depthLimit = Math.max(2.5, maxDepth + 1.25)
  const ridge = Math.max(0.8, maxDepth * 0.15 + 0.4)

  const uvs = new Float32Array(nVerts * 2)
  const dist = new Float64Array(nVerts)
  const settled = new Uint8Array(nVerts)
  uvs.fill(Number.NaN)
  dist.fill(Number.POSITIVE_INFINITY)

  const bvh = ensureBoundsTree(geometry)
  const snap = bvh.closestPointToPoint(frame.origin, _closest, 0, 8)
  if (!snap || snap.faceIndex == null) {
    return { uvs, dist, visited: 0, seedVertex: -1 }
  }

  const seedN = frame.z.clone().normalize()
  {
    const i0 = index ? index.getX(snap.faceIndex * 3) : snap.faceIndex * 3
    const i1 = index ? index.getX(snap.faceIndex * 3 + 1) : snap.faceIndex * 3 + 1
    const i2 = index ? index.getX(snap.faceIndex * 3 + 2) : snap.faceIndex * 3 + 2
    _a.fromBufferAttribute(posAttr, i0)
    _b.fromBufferAttribute(posAttr, i1)
    _c.fromBufferAttribute(posAttr, i2)
    _tmp.subVectors(_b, _a)
    _tmp2.subVectors(_c, _a)
    _n.copy(_tmp).cross(_tmp2)
    if (_n.lengthSq() > 1e-20) {
      _n.normalize()
      if (_n.dot(seedN) < 0) _n.negate()
      if (_n.dot(seedN) > 0.25) seedN.copy(_n)
    }
  }

  // Very loose: only reject verts that clearly face into the volume / far side.
  const minDot = Math.cos((Math.min(Math.max(wrapDeg, 140), 175) * Math.PI) / 180)

  const faceVerts: number[] = index
    ? [
        index.getX(snap.faceIndex * 3),
        index.getX(snap.faceIndex * 3 + 1),
        index.getX(snap.faceIndex * 3 + 2),
      ]
    : [snap.faceIndex * 3, snap.faceIndex * 3 + 1, snap.faceIndex * 3 + 2]

  type Node = { i: number; d: number }
  const heap: Node[] = []
  const push = (node: Node) => {
    heap.push(node)
    let c = heap.length - 1
    while (c > 0) {
      const p = (c - 1) >> 1
      if (heap[p].d <= heap[c].d) break
      const tmp = heap[p]
      heap[p] = heap[c]
      heap[c] = tmp
      c = p
    }
  }
  const pop = (): Node | undefined => {
    if (!heap.length) return undefined
    const top = heap[0]
    const last = heap.pop()!
    if (heap.length) {
      heap[0] = last
      let i = 0
      for (;;) {
        let best = i
        const l = i * 2 + 1
        const r = l + 1
        if (l < heap.length && heap[l].d < heap[best].d) best = l
        if (r < heap.length && heap[r].d < heap[best].d) best = r
        if (best === i) break
        const tmp = heap[i]
        heap[i] = heap[best]
        heap[best] = tmp
        i = best
      }
    }
    return top
  }

  const acceptVert = (vi: number): boolean => {
    _a.fromBufferAttribute(posAttr, vi)
    const { lx, ly, depth, u, v } = planarUv(_a.x, _a.y, _a.z, frame)
    if (Math.max(Math.abs(lx), Math.abs(ly)) > stopUv) return false
    if (depth > depthLimit || depth < -ridge) return false
    const vn = readNormal(normals, vi, _n)
    if (vn.dot(seedN) < 0) vn.negate()
    // Keep steep walls; drop only clear backsides.
    if (vn.dot(seedN) < minDot && depth > 1.0) {
      // Deep + strongly backfacing → likely far wall through a hole.
      if (vn.dot(seedN) < -0.2) return false
    }
    uvs[vi * 2] = u
    uvs[vi * 2 + 1] = v
    return true
  }

  let seedVertex = rep[faceVerts[0]]
  let seedBest = Infinity
  const seeded = new Set<number>()
  for (const raw of faceVerts) {
    const vi = rep[raw]
    if (seeded.has(vi)) continue
    seeded.add(vi)
    _a.fromBufferAttribute(posAttr, vi)
    const d = _a.distanceTo(snap.point)
    if (d < seedBest) {
      seedBest = d
      seedVertex = vi
    }
    if (!acceptVert(vi)) continue
    dist[vi] = d
    push({ i: vi, d })
  }

  let visited = 0
  while (heap.length) {
    const cur = pop()!
    const u = cur.i
    if (settled[u]) continue
    if (cur.d > dist[u] + 1e-9) continue
    settled[u] = 1
    visited++

    const neighbors = adj[u]
    for (let k = 0; k < neighbors.length; k++) {
      const { to: v, len } = neighbors[k]
      if (settled[v]) continue
      const nd = dist[u] + len
      if (nd >= dist[v] || nd > stopDist) continue
      if (!acceptVert(v)) continue
      dist[v] = nd
      push({ i: v, d: nd })
    }
  }

  // Scatter UVs from welded representatives onto duplicate STL verts.
  for (let i = 0; i < nVerts; i++) {
    const r = rep[i]
    if (r === i) continue
    if (!Number.isFinite(uvs[r * 2])) continue
    uvs[i * 2] = uvs[r * 2]
    uvs[i * 2 + 1] = uvs[r * 2 + 1]
    dist[i] = dist[r]
  }

  return { uvs, dist, visited, seedVertex }
}

/**
 * Build a sealed UV-grid membrane from the surface flood.
 *
 * Source-triangle patches follow every fold but look shredded in the projector
 * view: edge-on sulcus walls cover almost no pixels, so dark base shows between
 * gyri. Resampling onto a regular sticker UV grid yields a continuous preview
 * that still dips into grooves wherever the flood found surface.
 */
export function buildExpMapPatch(
  geometry: THREE.BufferGeometry,
  sticker: Pick<
    Sticker,
    'position' | 'normal' | 'rotation' | 'width' | 'height' | 'wrapDeg'
  >,
  offset = 0.05,
  options?: { meshAdj?: MeshAdjacency; grid?: number },
): THREE.BufferGeometry | null {
  const frame = projectionFrame(sticker)
  const wrapDeg = stickerWrapDeg(sticker)
  const measured = measureProjectorHalfDepth(
    ensureBoundsTree(geometry),
    frame,
    wrapDeg,
  )
  const { uvs } = computeExpMapUVs(geometry, frame, wrapDeg, {
    meshAdj: options?.meshAdj,
    maxSurfaceDepth: measured.maxSurfaceDepth,
  })

  const posAttr = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const grid = Math.max(16, Math.min(64, options?.grid ?? 40))
  const triCount = index ? index.count / 3 : Math.floor(posAttr.count / 3)

  type Sample = { x: number; y: number; z: number; depth: number }
  const samples: (Sample | null)[] = Array.from(
    { length: (grid + 1) * (grid + 1) },
    () => null,
  )

  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const p = new THREE.Vector3()
  const maxEdge = Math.max(frame.width, frame.height) * 1.25

  // Rasterize flooded source tris into the UV grid (keep nearest-to-camera sample).
  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
    const u0 = uvs[i0 * 2]
    const v0 = uvs[i0 * 2 + 1]
    const u1 = uvs[i1 * 2]
    const v1 = uvs[i1 * 2 + 1]
    const u2 = uvs[i2 * 2]
    const v2 = uvs[i2 * 2 + 1]
    if (![u0, v0, u1, v1, u2, v2].every(Number.isFinite)) continue

    a.fromBufferAttribute(posAttr, i0)
    b.fromBufferAttribute(posAttr, i1)
    c.fromBufferAttribute(posAttr, i2)
    if (
      Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) > maxEdge
    ) {
      continue
    }

    const minU = Math.min(u0, u1, u2)
    const maxU = Math.max(u0, u1, u2)
    const minV = Math.min(v0, v1, v2)
    const maxV = Math.max(v0, v1, v2)
    if (maxU < 0 || minU > 1 || maxV < 0 || minV > 1) continue

    const iMin = Math.max(0, Math.floor(minU * grid))
    const iMax = Math.min(grid, Math.ceil(maxU * grid))
    const jMin = Math.max(0, Math.floor(minV * grid))
    const jMax = Math.min(grid, Math.ceil(maxV * grid))
    const den =
      (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0)
    if (Math.abs(den) < 1e-12) continue

    for (let j = jMin; j <= jMax; j++) {
      for (let i = iMin; i <= iMax; i++) {
        const u = i / grid
        const v = j / grid
        const w1 = ((u - u0) * (v2 - v0) - (v - v0) * (u2 - u0)) / den
        const w2 = ((u0 - u) * (v1 - v0) - (v0 - v) * (u1 - u0)) / den
        const w0 = 1 - w1 - w2
        if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue
        p.set(
          a.x * w0 + b.x * w1 + c.x * w2,
          a.y * w0 + b.y * w1 + c.y * w2,
          a.z * w0 + b.z * w1 + c.z * w2,
        )
        const depth =
          frame.origin.dot(frame.z) - p.dot(frame.z)
        const slot = j * (grid + 1) + i
        const prev = samples[slot]
        // Prefer the near surface (small depth) so the membrane seats on ridges
        // and still includes groove floors when they're the only sample.
        if (!prev || depth < prev.depth) {
          samples[slot] = { x: p.x, y: p.y, z: p.z, depth }
        }
      }
    }
  }

  // Seal remaining UV cells: raycast the projector, then neighbor fill.
  // Flood raster alone leaves comb-tooth holes where source tris are edge-on
  // in UV; rays catch the near surface for a continuous membrane.
  const bvh = ensureBoundsTree(geometry)
  const probe = Math.max(12, measured.halfDepth * 2.5)
  const ray = new THREE.Ray()
  for (let j = 0; j <= grid; j++) {
    for (let i = 0; i <= grid; i++) {
      const slot = j * (grid + 1) + i
      if (samples[slot]) continue
      const u = i / grid
      const v = j / grid
      const lx = (u - 0.5) * frame.width
      const ly = (0.5 - v) * frame.height
      _a
        .copy(frame.origin)
        .addScaledVector(frame.x, lx)
        .addScaledVector(frame.y, ly)
        .addScaledVector(frame.z, probe)
      ray.origin.copy(_a)
      ray.direction.copy(frame.z).multiplyScalar(-1)
      // DoubleSide so steep sulcus walls still seal the membrane.
      const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, probe * 2)
      if (!hit?.point) continue
      const depth = frame.origin.dot(frame.z) - hit.point.dot(frame.z)
      if (depth < -1.0 || depth > measured.maxSurfaceDepth + 3.5) continue
      samples[slot] = {
        x: hit.point.x,
        y: hit.point.y,
        z: hit.point.z,
        depth,
      }
    }
  }

  for (let pass = 0; pass < 4; pass++) {
    const next = samples.slice()
    for (let j = 0; j <= grid; j++) {
      for (let i = 0; i <= grid; i++) {
        const slot = j * (grid + 1) + i
        if (samples[slot]) continue
        let sx = 0
        let sy = 0
        let sz = 0
        let sd = 0
        let n = 0
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            if (di === 0 && dj === 0) continue
            const ii = i + di
            const jj = j + dj
            if (ii < 0 || jj < 0 || ii > grid || jj > grid) continue
            const s = samples[jj * (grid + 1) + ii]
            if (!s) continue
            sx += s.x
            sy += s.y
            sz += s.z
            sd += s.depth
            n++
          }
        }
        if (n >= 2) {
          next[slot] = {
            x: sx / n,
            y: sy / n,
            z: sz / n,
            depth: sd / n,
          }
        }
      }
    }
    for (let k = 0; k < samples.length; k++) samples[k] = next[k]
  }

  const positions: number[] = []
  const outUvs: number[] = []
  const indices: number[] = []
  const vertIndex = new Int32Array(samples.length).fill(-1)
  const ox = frame.z.x * offset
  const oy = frame.z.y * offset
  const oz = frame.z.z * offset

  for (let j = 0; j <= grid; j++) {
    for (let i = 0; i <= grid; i++) {
      const slot = j * (grid + 1) + i
      const s = samples[slot]
      if (!s) continue
      vertIndex[slot] = positions.length / 3
      positions.push(s.x + ox, s.y + oy, s.z + oz)
      outUvs.push(i / grid, j / grid)
    }
  }

  // Only reject through-mesh slabs (near corner + far wall in one quad).
  const depthJump = Math.max(10, measured.maxSurfaceDepth + 5)
  const cornerDepth = (slot: number) => samples[slot]?.depth ?? 0

  for (let j = 0; j < grid; j++) {
    for (let i = 0; i < grid; i++) {
      const s00 = j * (grid + 1) + i
      const s10 = j * (grid + 1) + i + 1
      const s11 = (j + 1) * (grid + 1) + i + 1
      const s01 = (j + 1) * (grid + 1) + i
      const aI = vertIndex[s00]
      const bI = vertIndex[s10]
      const cI = vertIndex[s11]
      const dI = vertIndex[s01]
      if (aI < 0 || bI < 0 || cI < 0 || dI < 0) {
        const triSlots = [s00, s01, s11, s10].filter((s) => vertIndex[s] >= 0)
        if (triSlots.length === 3) {
          const ds = triSlots.map(cornerDepth)
          if (Math.max(...ds) - Math.min(...ds) <= depthJump) {
            indices.push(
              vertIndex[triSlots[0]],
              vertIndex[triSlots[1]],
              vertIndex[triSlots[2]],
            )
          }
        }
        continue
      }
      const ds = [cornerDepth(s00), cornerDepth(s10), cornerDepth(s11), cornerDepth(s01)]
      if (Math.max(...ds) - Math.min(...ds) > depthJump) continue
      indices.push(aI, dI, cI, aI, cI, bI)
    }
  }

  if (indices.length < 3 || positions.length < 9) return null
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  out.setAttribute('uv', new THREE.Float32BufferAttribute(outUvs, 2))
  out.setIndex(indices)
  out.computeVertexNormals()
  out.computeBoundingBox()
  return out
}

/** Fraction of sticker UV cells that hit a flooded surface sample. */
export function expMapUvCoverage(
  geometry: THREE.BufferGeometry,
  sticker: Pick<
    Sticker,
    'position' | 'normal' | 'rotation' | 'width' | 'height' | 'wrapDeg'
  >,
  grid = 24,
): number {
  const frame = projectionFrame(sticker)
  const wrapDeg = stickerWrapDeg(sticker)
  const { uvs } = computeExpMapUVs(geometry, frame, wrapDeg)
  const posAttr = geometry.getAttribute('position')
  const index = geometry.getIndex()

  const occ = new Uint8Array(grid * grid)
  const triCount = index ? index.count / 3 : Math.floor(posAttr.count / 3)
  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
    const pts = [
      [uvs[i0 * 2], uvs[i0 * 2 + 1]],
      [uvs[i1 * 2], uvs[i1 * 2 + 1]],
      [uvs[i2 * 2], uvs[i2 * 2 + 1]],
    ]
    if (!pts.every(([u, v]) => Number.isFinite(u) && Number.isFinite(v))) continue
    const minU = Math.min(pts[0][0], pts[1][0], pts[2][0])
    const maxU = Math.max(pts[0][0], pts[1][0], pts[2][0])
    const minV = Math.min(pts[0][1], pts[1][1], pts[2][1])
    const maxV = Math.max(pts[0][1], pts[1][1], pts[2][1])
    if (maxU < 0 || minU > 1 || maxV < 0 || minV > 1) continue
    const iMin = Math.max(0, Math.floor(minU * grid))
    const iMax = Math.min(grid - 1, Math.floor(maxU * grid))
    const jMin = Math.max(0, Math.floor(minV * grid))
    const jMax = Math.min(grid - 1, Math.floor(maxV * grid))
    for (let j = jMin; j <= jMax; j++) {
      for (let i = iMin; i <= iMax; i++) {
        const u = (i + 0.5) / grid
        const v = (j + 0.5) / grid
        const den =
          (pts[1][1] - pts[2][1]) * (pts[0][0] - pts[2][0]) +
          (pts[2][0] - pts[1][0]) * (pts[0][1] - pts[2][1])
        if (Math.abs(den) < 1e-12) continue
        const a =
          ((pts[1][1] - pts[2][1]) * (u - pts[2][0]) +
            (pts[2][0] - pts[1][0]) * (v - pts[2][1])) /
          den
        const b =
          ((pts[2][1] - pts[0][1]) * (u - pts[2][0]) +
            (pts[0][0] - pts[2][0]) * (v - pts[2][1])) /
          den
        const c = 1 - a - b
        if (a >= -0.02 && b >= -0.02 && c >= -0.02) occ[j * grid + i] = 1
      }
    }
  }
  let filled = 0
  for (let i = 0; i < occ.length; i++) filled += occ[i]
  return filled / occ.length
}
