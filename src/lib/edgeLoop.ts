/**
 * The mesh's edges as a modeler sees them, and the loops they make. Triangles
 * that lie flat together read as one many-sided face, so the edges between
 * them are left out. Picking one of the remaining edges gives the closed run of
 * creases it belongs to, which walls off a part of the surface to fill.
 */
import * as THREE from 'three'
import type { MeshBVH } from 'three-mesh-bvh'
import { faceNormals } from './surfaceFill'
import { surfaceGraph, type SurfaceGraph } from './surfaceGraph'

/** Two faces that turn less than this (degrees) are one flat face. */
export const FLAT_DEG = 0.1
/**
 * How much softer than the picked edge the rest of its loop may be, as parts of
 * the picked edge's angle, tried in turn until the loop closes.
 */
const LOOP_SHARES = [0.7, 0.4, 0]

/** An edge by its two ends, in the order the face on one side of it runs them. */
export type LoopEdge = [[number, number, number], [number, number, number]]

export interface Loop {
  /** Edge slots (face * 3 + corner) nothing crosses, from both sides. */
  walls: Set<number>
  /** The loop's edges, six numbers each, to draw. */
  positions: Float32Array
}

/** A face squeezed to a line: it has no side of its own. */
function collapsed(graph: SurfaceGraph, f: number): boolean {
  const a = graph.corner[f * 3]!
  const b = graph.corner[f * 3 + 1]!
  const c = graph.corner[f * 3 + 2]!
  return a === b || b === c || c === a
}

/** How far the surface turns across an edge; an open edge counts as a half turn. */
function creaseDeg(graph: SurfaceGraph, normals: Float32Array, slot: number): number {
  const f = Math.floor(slot / 3)
  const n = graph.neighbor[slot]!
  if (n < 0) return collapsed(graph, f) ? 0 : 180
  const dot =
    normals[f * 3]! * normals[n * 3]! +
    normals[f * 3 + 1]! * normals[n * 3 + 1]! +
    normals[f * 3 + 2]! * normals[n * 3 + 2]!
  return (Math.acos(Math.min(1, Math.max(-1, dot))) * 180) / Math.PI
}

function pushEdge(out: number[], graph: SurfaceGraph, slot: number) {
  const f = Math.floor(slot / 3)
  for (const k of [slot % 3, (slot + 1) % 3]) {
    const o = f * 9 + k * 3
    out.push(graph.cornerPos[o]!, graph.cornerPos[o + 1]!, graph.cornerPos[o + 2]!)
  }
}

/** Every edge but those inside a flat face, once each, as line segments. */
export function outlinePositions(bvh: MeshBVH): Float32Array {
  const graph = surfaceGraph(bvh)
  const normals = faceNormals(graph)
  const out: number[] = []
  for (let slot = 0; slot < graph.faceCount * 3; slot++) {
    const n = graph.neighbor[slot]!
    // The face across draws it.
    if (n >= 0 && n < Math.floor(slot / 3)) continue
    if (creaseDeg(graph, normals, slot) >= FLAT_DEG) pushEdge(out, graph, slot)
  }
  return Float32Array.from(out)
}

const corner = (graph: SurfaceGraph, f: number, k: number) => new THREE.Vector3().fromArray(graph.cornerPos, f * 9 + (k % 3) * 3)

/** Faces reached from `start` without crossing an edge `wall` stops at. */
function flood(graph: SurfaceGraph, start: number, wall: (slot: number) => boolean): Uint8Array {
  const filled = new Uint8Array(graph.faceCount)
  filled[start] = 1
  const queue = [start]
  while (queue.length) {
    const f = queue.pop()!
    for (let slot = f * 3; slot < f * 3 + 3; slot++) {
      const n = graph.neighbor[slot]!
      if (n < 0 || filled[n] || wall(slot)) continue
      filled[n] = 1
      queue.push(n)
    }
  }
  return filled
}

/**
 * The outline edge of the flat face under `point` (on triangle `face`) that is
 * nearest to it, and how far off it is (mm).
 */
export function nearestEdge(
  bvh: MeshBVH,
  face: number,
  point: THREE.Vector3,
): { edge: LoopEdge; distance: number } | null {
  const graph = surfaceGraph(bvh)
  if (face < 0 || face >= graph.faceCount) return null
  const normals = faceNormals(graph)
  const flat = flood(graph, face, (slot) => creaseDeg(graph, normals, slot) >= FLAT_DEG)
  const line = new THREE.Line3()
  const near = new THREE.Vector3()
  let best: { edge: LoopEdge; distance: number } | null = null
  for (let slot = 0; slot < graph.faceCount * 3; slot++) {
    const f = Math.floor(slot / 3)
    if (!flat[f] || creaseDeg(graph, normals, slot) < FLAT_DEG) continue
    line.set(corner(graph, f, slot), corner(graph, f, slot + 1))
    const distance = line.closestPointToPoint(point, true, near).distanceTo(point)
    if (!best || distance < best.distance) {
      best = { edge: [line.start.toArray(), line.end.toArray()], distance }
    }
  }
  return best
}

/** The edge slot running from `edge[0]` to `edge[1]`, or -1 if the mesh has none. */
function slotOf(bvh: MeshBVH, graph: SurfaceGraph, edge: LoopEdge): number {
  const a = new THREE.Vector3(...edge[0])
  const b = new THREE.Vector3(...edge[1])
  const slack = Math.max(1e-3, a.distanceTo(b) * 1e-3)
  const seed = bvh.closestPointToPoint(a.clone().add(b).multiplyScalar(0.5))?.faceIndex
  if (seed === undefined) return -1
  // The nearest face is on one side of the edge or the other.
  const faces = [seed, ...[0, 1, 2].map((k) => graph.neighbor[seed * 3 + k]!)]
  for (const f of faces) {
    if (f < 0) continue
    for (let k = 0; k < 3; k++) {
      if (corner(graph, f, k).distanceTo(a) < slack && corner(graph, f, k + 1).distanceTo(b) < slack) return f * 3 + k
    }
  }
  return -1
}

/** The slot on the other side of the same edge, or -1. */
function twin(graph: SurfaceGraph, slot: number): number {
  const n = graph.neighbor[slot]!
  if (n < 0) return -1
  const f = Math.floor(slot / 3)
  const a = graph.corner[slot]!
  const b = graph.corner[f * 3 + ((slot + 1) % 3)]!
  for (let k = 0; k < 3; k++) {
    const c = graph.corner[n * 3 + k]!
    const d = graph.corner[n * 3 + ((k + 1) % 3)]!
    if ((c === a && d === b) || (c === b && d === a)) return n * 3 + k
  }
  return -1
}

/**
 * The closed loop of creases through `edge`: the outline of the area beside it
 * (on the side whose face runs the edge that way round). Null when the edge
 * closes nothing off.
 */
export function findLoop(bvh: MeshBVH, edge: LoopEdge): Loop | null {
  const graph = surfaceGraph(bvh)
  const normals = faceNormals(graph)
  const picked = slotOf(bvh, graph, edge)
  if (picked < 0) return null
  const angle = creaseDeg(graph, normals, picked)
  if (angle < FLAT_DEG) return null
  const face = Math.floor(picked / 3)
  const across = graph.neighbor[picked]!
  const ends = (slot: number) => [graph.corner[slot]!, graph.corner[Math.floor(slot / 3) * 3 + ((slot + 1) % 3)]!]

  for (const share of LOOP_SHARES) {
    // A hair of slack, so a loop of one angle all round is taken whole.
    const least = Math.max(FLAT_DEG, angle * share - 0.05)
    const region = flood(graph, face, (slot) => creaseDeg(graph, normals, slot) >= least)
    // The region's outline, by the corners each of its edges touches.
    const at = new Map<number, number[]>()
    const outline = new Set<number>()
    for (let slot = 0; slot < graph.faceCount * 3; slot++) {
      if (!region[Math.floor(slot / 3)] || creaseDeg(graph, normals, slot) < least) continue
      const n = graph.neighbor[slot]!
      if (n >= 0 && region[n]) continue
      outline.add(slot)
      for (const v of ends(slot)) {
        const list = at.get(v)
        if (list) list.push(slot)
        else at.set(v, [slot])
      }
    }
    // The edge leads back into its own area: it isn't part of an outline.
    if (!outline.has(picked)) continue
    // Only the run joined to the picked edge: a tube's other end is another loop.
    const run = new Set([picked])
    const queue = [picked]
    while (queue.length) {
      for (const v of ends(queue.pop()!)) {
        for (const slot of at.get(v)!) {
          if (run.has(slot)) continue
          run.add(slot)
          queue.push(slot)
        }
      }
    }
    const walls = new Set<number>()
    const positions: number[] = []
    for (const slot of run) {
      walls.add(slot)
      const other = twin(graph, slot)
      if (other >= 0) walls.add(other)
      pushEdge(positions, graph, slot)
    }
    // A loop around a ring's tube, say, still leaves both sides joined.
    if (across >= 0 && flood(graph, face, (slot) => walls.has(slot))[across]) continue
    return { walls, positions: Float32Array.from(positions) }
  }
  return null
}

/** Per face: 1 on the same side of the loop as `face`. */
export function sideOfLoop(bvh: MeshBVH, loop: Loop, face: number | undefined): Uint8Array {
  const graph = surfaceGraph(bvh)
  if (face === undefined || face < 0) return new Uint8Array(graph.faceCount)
  return flood(graph, face, (slot) => loop.walls.has(slot))
}

/** The faces a saved loop fill takes: the side of `edge`'s loop that `seed` is on. */
export function loopFillFaces(bvh: MeshBVH, seed: THREE.Vector3, edge: LoopEdge): Uint8Array {
  const loop = findLoop(bvh, edge)
  if (!loop) return new Uint8Array(surfaceGraph(bvh).faceCount)
  return sideOfLoop(bvh, loop, bvh.closestPointToPoint(seed)?.faceIndex)
}
