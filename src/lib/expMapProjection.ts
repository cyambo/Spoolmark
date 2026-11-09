/**
 * Surface-flood sticker projection for folded / curved meshes (any STL).
 *
 * Planar Decal / pure ExpMap each fail a different way on deep folds:
 *   - Planar Decal / raycast: only paints what a flat projector box sees → peaks
 *   - Pure geodesic ExpMap (Schmidt): chart length is consumed by fold walls,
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
 * Fallback continuous preview membrane (when source-triangle clip is sparse).
 *
 * Built from a projector-space heightfield for *any* mesh: fill holes, soften
 * only extreme depth outliers vs a local near surface, and slope-limit cliffs
 * so fold walls keep screen area. Preview prefers clipped source tris first;
 * export still uses the real surface field.
 */
export function buildExpMapPatch(
  geometry: THREE.BufferGeometry,
  sticker: Pick<
    Sticker,
    'position' | 'normal' | 'rotation' | 'width' | 'height' | 'wrapDeg'
  >,
  offset = 0.12,
  options?: { meshAdj?: MeshAdjacency; grid?: number },
): THREE.BufferGeometry | null {
  const frame = projectionFrame(sticker)
  const wrapDeg = stickerWrapDeg(sticker)
  const bvh = ensureBoundsTree(geometry)
  const measured = measureProjectorHalfDepth(bvh, frame, wrapDeg)
  const grid = Math.max(32, Math.min(96, options?.grid ?? 64))
  const cols = grid + 1
  const depthMap = new Float64Array(cols * cols)
  depthMap.fill(Number.NaN)

  const probe = Math.max(14, measured.halfDepth * 3)
  const depthCap = measured.maxSurfaceDepth + 4
  const ray = new THREE.Ray()

  // 1) Near-surface depth per UV cell (projector raycast).
  for (let j = 0; j <= grid; j++) {
    for (let i = 0; i <= grid; i++) {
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
      const hit = bvh.raycastFirst(ray, THREE.FrontSide, 0, probe * 2)
      if (!hit?.point) continue
      const depth = frame.origin.dot(frame.z) - hit.point.dot(frame.z)
      if (depth < -1.25 || depth > depthCap) continue
      depthMap[j * cols + i] = depth
    }
  }

  // 2) Fill misses from neighbors until the grid is sealed (or stuck).
  for (let pass = 0; pass < 12; pass++) {
    let filled = 0
    const next = depthMap.slice()
    for (let j = 0; j <= grid; j++) {
      for (let i = 0; i <= grid; i++) {
        const slot = j * cols + i
        if (Number.isFinite(depthMap[slot])) continue
        let sum = 0
        let n = 0
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            if (di === 0 && dj === 0) continue
            const ii = i + di
            const jj = j + dj
            if (ii < 0 || jj < 0 || ii > grid || jj > grid) continue
            const d = depthMap[jj * cols + ii]
            if (!Number.isFinite(d)) continue
            sum += d
            n++
          }
        }
        if (n >= 1) {
          next[slot] = sum / n
          filled++
        }
      }
    }
    depthMap.set(next)
    if (filled === 0) break
  }

  let finite = 0
  for (let k = 0; k < depthMap.length; k++) if (Number.isFinite(depthMap[k])) finite++
  if (finite < cols * cols * 0.55) return null

  const finiteVals: number[] = []
  for (let k = 0; k < depthMap.length; k++) {
    if (Number.isFinite(depthMap[k])) finiteVals.push(depthMap[k])
  }
  finiteVals.sort((a, b) => a - b)
  const median = finiteVals[Math.floor(finiteVals.length / 2)] ?? 0
  for (let k = 0; k < depthMap.length; k++) {
    if (!Number.isFinite(depthMap[k])) depthMap[k] = median
  }

  // 3) Follow surface undulation, but seal tears: cliffs that go edge-on from
  //    the camera read as shreds. Cap dive vs local near surface, slope-limit,
  //    then a tiny morph-close + blur (all scaled from measured fold depth).
  const wideR = Math.max(2, Math.min(6, Math.ceil(grid * 0.08)))
  const nearEnv = depthMap.slice()
  for (let j = 0; j <= grid; j++) {
    for (let i = 0; i <= grid; i++) {
      let best = depthMap[j * cols + i]
      for (let dj = -wideR; dj <= wideR; dj++) {
        for (let di = -wideR; di <= wideR; di++) {
          if (di * di + dj * dj > wideR * wideR) continue
          const ii = i + di
          const jj = j + dj
          if (ii < 0 || jj < 0 || ii > grid || jj > grid) continue
          const d = depthMap[jj * cols + ii]
          if (d < best) best = d
        }
      }
      nearEnv[j * cols + i] = best
    }
  }

  // Keep fold undulation in the interior. Pin a rim of UV cells to a stable
  // near-surface depth so the sticker silhouette stays a clean rectangle
  // instead of notching/tearing where folds cross the edge.
  const softDive = Math.max(2.8, Math.min(6.5, measured.maxSurfaceDepth * 0.4))
  const rim = Math.max(3, Math.ceil(grid * 0.1))
  let rimSum = 0
  let rimN = 0
  for (let j = 0; j <= grid; j++) {
    for (let i = 0; i <= grid; i++) {
      const dist = Math.min(i, j, grid - i, grid - j)
      if (dist <= rim) {
        rimSum += nearEnv[j * cols + i]
        rimN++
      }
    }
  }
  const rimDepth = rimN > 0 ? rimSum / rimN : median
  let smooth = depthMap.slice()
  for (let j = 0; j <= grid; j++) {
    for (let i = 0; i <= grid; i++) {
      const slot = j * cols + i
      const raw = depthMap[slot]
      const ceiling = nearEnv[slot] + softDive
      let d = raw > ceiling ? ceiling : raw
      const dist = Math.min(i, j, grid - i, grid - j)
      if (dist <= rim) {
        const t = dist / rim
        // Outer ring → pinned rim depth; fade into surface toward interior.
        d = rimDepth * (1 - t) + d * t
      }
      smooth[slot] = d
    }
  }

  const cellMm = Math.max(frame.width, frame.height) / grid
  // ~35° max rise per cell — walls keep screen area instead of tearing.
  const maxStep = Math.max(0.45, Math.min(0.95, cellMm * 0.95))
  for (let pass = 0; pass < 14; pass++) {
    const next = smooth.slice()
    let changed = 0
    for (let j = 0; j <= grid; j++) {
      for (let i = 0; i <= grid; i++) {
        const slot = j * cols + i
        let d = smooth[slot]
        for (const [di, dj] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const ii = i + di
          const jj = j + dj
          if (ii < 0 || jj < 0 || ii > grid || jj > grid) continue
          const cap = smooth[jj * cols + ii] + maxStep
          if (d > cap) {
            d = cap
            changed++
          }
        }
        next[slot] = d
      }
    }
    smooth = next
    if (changed === 0) break
  }

  // Morph-close seals residual pinholes / edge notches.
  const bridgeR = Math.max(2, Math.min(5, Math.ceil(grid * 0.06)))
  {
    const closed = smooth.slice()
    for (let j = 0; j <= grid; j++) {
      for (let i = 0; i <= grid; i++) {
        let best = smooth[j * cols + i]
        for (let dj = -bridgeR; dj <= bridgeR; dj++) {
          for (let di = -bridgeR; di <= bridgeR; di++) {
            if (di * di + dj * dj > bridgeR * bridgeR) continue
            const ii = i + di
            const jj = j + dj
            if (ii < 0 || jj < 0 || ii > grid || jj > grid) continue
            const d = smooth[jj * cols + ii]
            if (d < best) best = d
          }
        }
        closed[j * cols + i] = best
      }
    }
    smooth = closed
  }

  // Two blur passes — kills stair-step tears on silhouette.
  for (let pass = 0; pass < 2; pass++) {
    const next = smooth.slice()
    for (let j = 0; j <= grid; j++) {
      for (let i = 0; i <= grid; i++) {
        let sum = 0
        let n = 0
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            const ii = i + di
            const jj = j + dj
            if (ii < 0 || jj < 0 || ii > grid || jj > grid) continue
            sum += smooth[jj * cols + ii]
            n++
          }
        }
        next[j * cols + i] = sum / n
      }
    }
    smooth = next
  }

  // 4) Rebuild positions from UV + wrapped depth. Full grid, every quad.
  const positions: number[] = []
  const outUvs: number[] = []
  const indices: number[] = []
  const lift = Math.max(0.12, offset)

  for (let j = 0; j <= grid; j++) {
    for (let i = 0; i <= grid; i++) {
      const u = i / grid
      const v = j / grid
      const lx = (u - 0.5) * frame.width
      const ly = (0.5 - v) * frame.height
      const depth = smooth[j * cols + i]
      const px =
        frame.origin.x +
        frame.x.x * lx +
        frame.y.x * ly -
        frame.z.x * depth +
        frame.z.x * lift
      const py =
        frame.origin.y +
        frame.x.y * lx +
        frame.y.y * ly -
        frame.z.y * depth +
        frame.z.y * lift
      const pz =
        frame.origin.z +
        frame.x.z * lx +
        frame.y.z * ly -
        frame.z.z * depth +
        frame.z.z * lift
      positions.push(px, py, pz)
      outUvs.push(u, v)
    }
  }

  for (let j = 0; j < grid; j++) {
    for (let i = 0; i < grid; i++) {
      const aI = j * cols + i
      const bI = j * cols + i + 1
      const cI = (j + 1) * cols + i + 1
      const dI = (j + 1) * cols + i
      indices.push(aI, dI, cI, aI, cI, bI)
    }
  }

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
