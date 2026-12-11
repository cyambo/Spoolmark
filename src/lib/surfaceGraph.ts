import type * as THREE from 'three'
import type { MeshBVH } from 'three-mesh-bvh'

/**
 * Triangle adjacency over welded vertices, cached per geometry. Lets the
 * connectivity pass ask "are these two hits joined by a short walk over the
 * surface?" — the difference between a groove floor (joined via its wall) and
 * another part of the model that merely sits behind the sticker.
 */
export type SurfaceGraph = {
  faceCount: number
  /** Neighbour across each of a face's three edges (−1 = open edge). Edge k runs corner k → k+1. */
  neighbor: Int32Array
  /** Welded vertex id of each face corner (faceCount * 3). */
  corner: Int32Array
  /** Corner positions (faceCount * 9). */
  cornerPos: Float32Array
  centroid: Float32Array
  /** Max centroid → vertex distance per face (so big faces aren't pruned). */
  radius: Float32Array
  visited: Int32Array
  stamp: number
}

const surfaceGraphs = new WeakMap<THREE.BufferGeometry, SurfaceGraph>()

function hashTableSize(n: number) {
  let size = 1
  while (size < n * 2) size <<= 1
  return size
}

export function surfaceGraph(bvh: MeshBVH): SurfaceGraph {
  const geometry = bvh.geometry
  const cached = surfaceGraphs.get(geometry)
  if (cached) return cached
  const pos = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const faceCount = Math.floor((index ? index.count : pos.count) / 3)
  const vertCount = pos.count

  // Weld by quantized position (STL triangles share no vertices).
  const q = 1e4
  const qx = new Int32Array(vertCount)
  const qy = new Int32Array(vertCount)
  const qz = new Int32Array(vertCount)
  for (let v = 0; v < vertCount; v++) {
    qx[v] = Math.round(pos.getX(v) * q)
    qy[v] = Math.round(pos.getY(v) * q)
    qz[v] = Math.round(pos.getZ(v) * q)
  }
  const vSize = hashTableSize(vertCount)
  const vMask = vSize - 1
  const vTable = new Int32Array(vSize).fill(-1)
  const welded = new Int32Array(vertCount)
  for (let v = 0; v < vertCount; v++) {
    let h = (Math.imul(qx[v], 73856093) ^ Math.imul(qy[v], 19349663) ^ Math.imul(qz[v], 83492791)) & vMask
    for (;;) {
      const r = vTable[h]
      if (r < 0) {
        vTable[h] = v
        welded[v] = v
        break
      }
      if (qx[r] === qx[v] && qy[r] === qy[v] && qz[r] === qz[v]) {
        welded[v] = r
        break
      }
      h = (h + 1) & vMask
    }
  }

  // Pair faces across shared edges.
  const neighbor = new Int32Array(faceCount * 3).fill(-1)
  const eSize = hashTableSize(faceCount * 3)
  const eMask = eSize - 1
  const eLo = new Int32Array(eSize)
  const eHi = new Int32Array(eSize)
  const eSlot = new Int32Array(eSize).fill(-1)
  const centroid = new Float32Array(faceCount * 3)
  const radius = new Float32Array(faceCount)
  const corner = new Int32Array(faceCount * 3)
  const cornerPos = new Float32Array(faceCount * 9)
  const ids = [0, 0, 0]
  const px = [0, 0, 0]
  const py = [0, 0, 0]
  const pz = [0, 0, 0]
  for (let f = 0; f < faceCount; f++) {
    for (let k = 0; k < 3; k++) {
      const v = index ? index.getX(f * 3 + k) : f * 3 + k
      ids[k] = welded[v]
      px[k] = pos.getX(v)
      py[k] = pos.getY(v)
      pz[k] = pos.getZ(v)
      corner[f * 3 + k] = ids[k]
      cornerPos[f * 9 + k * 3] = px[k]
      cornerPos[f * 9 + k * 3 + 1] = py[k]
      cornerPos[f * 9 + k * 3 + 2] = pz[k]
    }
    // A face with two corners welded together duplicates an edge of its real
    // neighbours and covers nothing: keep it out of the adjacency entirely, or
    // it hijacks walks across that edge.
    const collapsed = ids[0] === ids[1] || ids[1] === ids[2] || ids[2] === ids[0]
    for (let k = 0; k < 3 && !collapsed; k++) {
      const a = ids[k]
      const b = ids[(k + 1) % 3]
      const lo = Math.min(a, b)
      const hi = Math.max(a, b)
      let h = (Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663)) & eMask
      const slot = f * 3 + k
      for (;;) {
        const other = eSlot[h]
        if (other < 0) {
          eSlot[h] = slot
          eLo[h] = lo
          eHi[h] = hi
          break
        }
        if (eLo[h] === lo && eHi[h] === hi) {
          // Manifold edges pair once; extra faces on a non-manifold edge
          // link to the first face only (enough for reachability).
          neighbor[slot] = Math.floor(other / 3)
          if (neighbor[other] < 0) neighbor[other] = f
          break
        }
        h = (h + 1) & eMask
      }
    }
    const cx = (px[0] + px[1] + px[2]) / 3
    const cy = (py[0] + py[1] + py[2]) / 3
    const cz = (pz[0] + pz[1] + pz[2]) / 3
    centroid[f * 3] = cx
    centroid[f * 3 + 1] = cy
    centroid[f * 3 + 2] = cz
    let rad = 0
    for (let k = 0; k < 3; k++) rad = Math.max(rad, Math.hypot(px[k] - cx, py[k] - cy, pz[k] - cz))
    radius[f] = rad
  }

  const graph: SurfaceGraph = {
    faceCount,
    neighbor,
    corner,
    cornerPos,
    centroid,
    radius,
    visited: new Int32Array(faceCount),
    stamp: 0,
  }
  surfaceGraphs.set(geometry, graph)
  return graph
}
