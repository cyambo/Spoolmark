/**
 * Fill, as in a slicer: from the face clicked, take every face reached without
 * crossing an edge sharper than the angle set.
 */
import type * as THREE from 'three'
import type { MeshBVH } from 'three-mesh-bvh'
import { surfaceGraph, type SurfaceGraph } from './surfaceGraph'

export const FILL_ANGLE_MIN_DEG = 1
export const FILL_ANGLE_MAX_DEG = 90
export const DEFAULT_FILL_ANGLE_DEG = 30

function computeNormals(graph: SurfaceGraph): Float32Array {
  const out = new Float32Array(graph.faceCount * 3)
  const p = graph.cornerPos
  for (let f = 0; f < graph.faceCount; f++) {
    const o = f * 9
    const ax = p[o + 3]! - p[o]!
    const ay = p[o + 4]! - p[o + 1]!
    const az = p[o + 5]! - p[o + 2]!
    const bx = p[o + 6]! - p[o]!
    const by = p[o + 7]! - p[o + 1]!
    const bz = p[o + 8]! - p[o + 2]!
    const x = ay * bz - az * by
    const y = az * bx - ax * bz
    const z = ax * by - ay * bx
    const len = Math.hypot(x, y, z) || 1
    out[f * 3] = x / len
    out[f * 3 + 1] = y / len
    out[f * 3 + 2] = z / len
  }
  return out
}

const normalsCache = new WeakMap<SurfaceGraph, Float32Array>()

/** Each face's unit normal, three numbers a face. */
export function faceNormals(graph: SurfaceGraph): Float32Array {
  let normals = normalsCache.get(graph)
  if (!normals) {
    normals = computeNormals(graph)
    normalsCache.set(graph, normals)
  }
  return normals
}

/** Per face of the geometry: 1 where a fill from `seed` at `angleDeg` reaches. */
export function fillFaces(bvh: MeshBVH, seed: THREE.Vector3, angleDeg: number): Uint8Array {
  return fillFromFace(bvh, bvh.closestPointToPoint(seed)?.faceIndex, angleDeg)
}

/** The same from a face whose number is already known. */
export function fillFromFace(bvh: MeshBVH, start: number | undefined, angleDeg: number): Uint8Array {
  const graph = surfaceGraph(bvh)
  const normals = faceNormals(graph)
  const filled = new Uint8Array(graph.faceCount)
  if (start === undefined) return filled
  // A hair of slack, so faces at exactly the angle set are taken.
  const minDot = Math.cos((angleDeg * Math.PI) / 180) - 1e-5
  filled[start] = 1
  const queue = [start]
  while (queue.length) {
    const f = queue.pop()!
    for (let k = 0; k < 3; k++) {
      const n = graph.neighbor[f * 3 + k]!
      if (n < 0 || filled[n]) continue
      const dot =
        normals[f * 3]! * normals[n * 3]! +
        normals[f * 3 + 1]! * normals[n * 3 + 1]! +
        normals[f * 3 + 2]! * normals[n * 3 + 2]!
      if (dot < minDot) continue
      filled[n] = 1
      queue.push(n)
    }
  }
  return filled
}

/** The filled faces on their own, three corners each, to highlight. */
export function filledPositions(bvh: MeshBVH, filled: Uint8Array): Float32Array {
  const { cornerPos } = surfaceGraph(bvh)
  let count = 0
  for (const f of filled) count += f
  const out = new Float32Array(count * 9)
  let at = 0
  for (let f = 0; f < filled.length; f++) {
    if (!filled[f]) continue
    out.set(cornerPos.subarray(f * 9, f * 9 + 9), at)
    at += 9
  }
  return out
}

/** The fill angle after an Alt+scroll: scrolling up takes in more. */
export function fillAngleAfterWheel(angleDeg: number, deltaY: number): number {
  return Math.min(FILL_ANGLE_MAX_DEG, Math.max(FILL_ANGLE_MIN_DEG, angleDeg - deltaY * 0.03))
}
