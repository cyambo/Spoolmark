import * as THREE from 'three'
import type { MeshBVH } from 'three-mesh-bvh'
import type { SurfaceGraph } from './surfaceGraph'

/**
 * Lids over the holes in flat faces, for Wrap.
 *
 * A hole's rim is an ordinary convex edge, so a wrap folded over it and went
 * down the hole, taking everything past it along. Vinyl spans an opening
 * instead. The graph returned here sends a walk that leaves a flat face into
 * such a hole across a flat lid and onto the face on the far side; faces from
 * `faceCount` up are lid, and nothing prints there. A walk coming up the
 * hole's wall onto the face is not changed.
 */

/** Neighboring faces this close in direction (and plane) are one flat face. */
const FLAT_DOT = Math.cos(THREE.MathUtils.degToRad(0.5))
const FLAT_MM = 0.01

const lidded = new WeakMap<SurfaceGraph, SurfaceGraph>()

/**
 * `graph` with its holes lidded. A hole counts when the surface turns down
 * at every edge of its rim and nothing lies within `minDepth` mm below it:
 * shallower pockets and grooves are wrapped into, as before.
 */
export function withHoleLids(bvh: MeshBVH, graph: SurfaceGraph, minDepth: number): SurfaceGraph {
  let out = lidded.get(graph)
  if (!out) {
    out = build(bvh, graph, minDepth)
    lidded.set(graph, out)
  }
  return out
}

function build(bvh: MeshBVH, graph: SurfaceGraph, minDepth: number): SurfaceGraph {
  const { faceCount, neighbor, corner, cornerPos } = graph
  const point = (face: number, k: number, out = new THREE.Vector3()) =>
    out.fromArray(cornerPos, face * 9 + (k % 3) * 3)
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const faceNormal = (face: number, out: THREE.Vector3) => {
    point(face, 0, a)
    point(face, 1, b).sub(a)
    point(face, 2, c).sub(a)
    return out.crossVectors(b, c).normalize()
  }

  const seen = new Uint8Array(faceCount)
  const lids: { corner: number[]; pos: number[]; neighbor: number[] }[] = []
  const redirect: { slot: number; face: number }[] = []
  let lidFaces = 0
  const n = new THREE.Vector3()
  const m = new THREE.Vector3()
  const origin = new THREE.Vector3()
  const p = new THREE.Vector3()

  for (let seed = 0; seed < faceCount; seed++) {
    if (seen[seed]) continue
    seen[seed] = 1
    faceNormal(seed, n)
    if (n.lengthSq() < 0.5) continue
    point(seed, 0, origin)
    const region = [seed]
    // Boundary edges of the flat face, by the vertex they start at.
    const from = new Map<number, number>()
    let pinched = false
    for (let i = 0; i < region.length; i++) {
      const f = region[i]
      for (let k = 0; k < 3; k++) {
        const g = neighbor[f * 3 + k]
        let inside = false
        if (g >= 0) {
          inside = faceNormal(g, m).dot(n) >= FLAT_DOT
          for (let j = 0; inside && j < 3; j++) {
            inside = Math.abs(point(g, j, p).sub(origin).dot(n)) <= FLAT_MM
          }
        }
        if (inside) {
          if (!seen[g]) {
            seen[g] = 1
            region.push(g)
          }
        } else {
          const v = corner[f * 3 + k]
          if (from.has(v)) pinched = true
          from.set(v, f * 3 + k)
        }
      }
    }
    // A hole needs an outline round it and one of its own: six edges at least.
    if (pinched || from.size < 6) continue

    while (from.size) {
      const [start] = from.keys()
      const loop: number[] = []
      for (let v = start; from.has(v); ) {
        const slot = from.get(v)!
        from.delete(v)
        loop.push(slot)
        const f = Math.floor(slot / 3)
        v = corner[f * 3 + ((slot + 1) % 3)]
      }
      if (loop.length < 3) continue
      const pts = loop.map((slot) => point(Math.floor(slot / 3), slot % 3))
      // Signed area about the face normal: an outline runs one way, a hole the other.
      const sum = new THREE.Vector3()
      for (let i = 0; i < pts.length; i++) {
        sum.add(c.crossVectors(a.subVectors(pts[i], origin), b.subVectors(pts[(i + 1) % pts.length], origin)))
      }
      if (sum.dot(n) >= 0) continue
      const turnsDown = loop.every((slot) => {
        const g = neighbor[slot]
        if (g < 0) return false
        return [0, 1, 2].some((j) => point(g, j, p).sub(origin).dot(n) < -FLAT_MM)
      })
      if (!turnsDown) continue

      const u = new THREE.Vector3().subVectors(pts[1], pts[0]).normalize()
      const w = new THREE.Vector3().crossVectors(n, u)
      const flat = pts.map((q) => new THREE.Vector2(a.subVectors(q, origin).dot(u), a.dot(w)))
      const tris = THREE.ShapeUtils.triangulateShape(flat, [])
      if (!tris.length) continue
      for (const t of tris) {
        const [i, j, k] = t
        const area = (flat[j].x - flat[i].x) * (flat[k].y - flat[i].y) - (flat[j].y - flat[i].y) * (flat[k].x - flat[i].x)
        if (area < 0) t.reverse()
      }
      // Something close below (a shallow pocket, a floor) is no hole.
      const [i, j, k] = tris[0]
      const below = new THREE.Vector3().add(pts[i]).add(pts[j]).add(pts[k]).divideScalar(3).addScaledVector(n, -2 * FLAT_MM)
      const hit = bvh.raycastFirst(new THREE.Ray(below, n.clone().negate()), THREE.DoubleSide)
      if (hit && hit.distance < minDepth) continue

      const first = faceCount + lidFaces
      const vertex = loop.map((slot) => corner[slot])
      // Lid edges by their ends: the other lid triangle, or the face across the rim.
      const edges = new Map<string, number>()
      tris.forEach((t, ti) => t.forEach((x, e) => edges.set(`${x},${t[(e + 1) % 3]}`, first + ti)))
      const lid = { corner: [] as number[], pos: [] as number[], neighbor: [] as number[] }
      tris.forEach((t) => {
        t.forEach((x, e) => {
          const y = t[(e + 1) % 3]
          lid.corner.push(vertex[x])
          lid.pos.push(pts[x].x, pts[x].y, pts[x].z)
          // The hole's loop runs x → x+1 the other way round from its
          // triangles, so a rim edge shows up here as x+1 → x.
          const across = edges.get(`${y},${x}`)
          const rim = (y + 1) % loop.length === x ? y : (x + 1) % loop.length === y ? x : -1
          lid.neighbor.push(across ?? (rim >= 0 ? Math.floor(loop[rim] / 3) : -1))
        })
      })
      loop.forEach((slot, x) => {
        const face = edges.get(`${(x + 1) % loop.length},${x}`)
        if (face !== undefined) redirect.push({ slot, face })
      })
      lids.push(lid)
      lidFaces += tris.length
    }
  }
  if (!lidFaces) return graph

  const total = faceCount + lidFaces
  const next: SurfaceGraph = {
    ...graph,
    neighbor: new Int32Array(total * 3),
    corner: new Int32Array(total * 3),
    cornerPos: new Float32Array(total * 9),
  }
  next.neighbor.set(neighbor)
  next.corner.set(corner.subarray(0, faceCount * 3))
  next.cornerPos.set(cornerPos.subarray(0, faceCount * 9))
  let at = faceCount
  for (const lid of lids) {
    next.neighbor.set(lid.neighbor, at * 3)
    next.corner.set(lid.corner, at * 3)
    next.cornerPos.set(lid.pos, at * 9)
    at += lid.corner.length / 3
  }
  for (const { slot, face } of redirect) next.neighbor[slot] = face
  return next
}
