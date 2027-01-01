import * as THREE from 'three'
import type { MeshBVH } from 'three-mesh-bvh'
import type { SurfaceGraph } from './surfaceGraph'

/**
 * Lids over holes, for Wrap.
 *
 * A hole's rim is an ordinary convex edge, so a wrap folded over it and went
 * down the hole, taking everything past it along. Vinyl spans an opening
 * instead. The graph returned here sends a walk that leaves the surface into
 * such a hole across a lid and onto the surface on the far side; faces from
 * `faceCount` up are lid, and nothing prints there. A walk coming up the
 * hole's wall onto the surface is not changed.
 */

/** Neighboring faces closer in direction than this are one smooth surface; a rim is sharper. */
const SMOOTH_DOT = Math.cos(THREE.MathUtils.degToRad(30))
/** A rim's outline has to face the way the surface round it does, this closely. */
const FACING_DOT = 0.8
const EPS_MM = 0.01

export type LiddedGraph = SurfaceGraph & {
  /** For each lid face, numbered from `faceCount`, the outline of its hole. */
  rims: THREE.Vector3[][]
}

const lidded = new WeakMap<SurfaceGraph, LiddedGraph>()

/**
 * `graph` with its holes lidded. A hole counts when the surface turns down
 * sharply at every edge of its rim and there is air at least `minDepth` mm
 * deep below it: shallower pockets and grooves are wrapped into, as before.
 */
export function withHoleLids(bvh: MeshBVH, graph: SurfaceGraph, minDepth: number): LiddedGraph {
  let out = lidded.get(graph)
  if (!out) {
    out = build(bvh, graph, minDepth)
    lidded.set(graph, out)
  }
  return out
}

function build(bvh: MeshBVH, graph: SurfaceGraph, minDepth: number): LiddedGraph {
  const { faceCount, neighbor, corner, cornerPos } = graph
  const point = (face: number, k: number, out = new THREE.Vector3()) =>
    out.fromArray(cornerPos, face * 9 + (k % 3) * 3)
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()

  const normals = new Float32Array(faceCount * 3)
  for (let f = 0; f < faceCount; f++) {
    point(f, 0, a)
    point(f, 1, b).sub(a)
    point(f, 2, c).sub(a)
    b.cross(c).normalize().toArray(normals, f * 3)
  }
  const smooth = (f: number, g: number) =>
    normals[f * 3] * normals[g * 3] + normals[f * 3 + 1] * normals[g * 3 + 1] + normals[f * 3 + 2] * normals[g * 3 + 2] >=
    SMOOTH_DOT

  const lids: { corner: number[]; pos: number[]; neighbor: number[] }[] = []
  const redirect: { slot: number; face: number }[] = []
  const rims: THREE.Vector3[][] = []
  let lidFaces = 0
  const seen = new Uint8Array(faceCount * 3)
  const m = new THREE.Vector3()
  const p = new THREE.Vector3()

  /** Whether edge `slot` is sharp: the surface ends here. */
  const sharp = (slot: number) => {
    const g = neighbor[slot]
    return g >= 0 && !smooth(Math.floor(slot / 3), g)
  }
  /** The next sharp edge of the same rim: turn round the end vertex through smooth faces. */
  const nextRimEdge = (slot: number): number => {
    let f = Math.floor(slot / 3)
    let k = ((slot % 3) + 1) % 3
    for (let guard = 0; guard < 1000; guard++) {
      const g = neighbor[f * 3 + k]
      if (g < 0) return -1
      if (!smooth(f, g)) return f * 3 + k
      const v = corner[f * 3 + k]
      let e = 0
      while (e < 3 && !(corner[g * 3 + ((e + 1) % 3)] === v && neighbor[g * 3 + e] === f)) e++
      if (e === 3) return -1
      f = g
      k = (e + 1) % 3
    }
    return -1
  }

  for (let start = 0; start < faceCount * 3; start++) {
    if (seen[start] || !sharp(start)) continue
    const loop: number[] = []
    let slot = start
    while (slot >= 0 && !seen[slot]) {
      seen[slot] = 1
      loop.push(slot)
      slot = nextRimEdge(slot)
    }
    // Three edges or fewer is a crease in the mesh, not a hole.
    if (slot !== start || loop.length < 4) continue

    // Convex all the way round: the face past each edge lies below its own face.
    const turnsDown = loop.every((s) => {
      const f = Math.floor(s / 3)
      const g = neighbor[s]
      m.fromArray(normals, f * 3)
      point(f, s % 3, a)
      return [0, 1, 2].some((j) => point(g, j, p).sub(a).dot(m) < -EPS_MM)
    })
    if (!turnsDown) continue

    const pts = loop.map((s) => point(Math.floor(s / 3), s % 3))
    const center = pts.reduce((sum, q) => sum.add(q), new THREE.Vector3()).divideScalar(pts.length)
    // The outline's area vector against the surface's normal round it: a hole
    // runs the other way round from the outline of a face, and the ends of a
    // tube (normals all round the compass) face neither way.
    const area = new THREE.Vector3()
    const around = new THREE.Vector3()
    for (let i = 0; i < pts.length; i++) {
      area.add(c.crossVectors(a.subVectors(pts[i], center), b.subVectors(pts[(i + 1) % pts.length], center)))
      around.add(m.fromArray(normals, Math.floor(loop[i] / 3) * 3))
    }
    around.divideScalar(pts.length)
    if (area.lengthSq() < 1e-12 || around.length() < 0.5) continue
    const n = area.normalize().negate()
    if (n.dot(around.normalize()) < FACING_DOT) continue

    const u = new THREE.Vector3().subVectors(pts[0], center).addScaledVector(n, -a.subVectors(pts[0], center).dot(n)).normalize()
    const w = new THREE.Vector3().crossVectors(n, u)
    const flat = pts.map((q) => new THREE.Vector2(a.subVectors(q, center).dot(u), a.dot(w)))
    const tris = THREE.ShapeUtils.triangulateShape(flat, [])
    if (!tris.length) continue
    for (const t of tris) {
      const [i, j, k] = t
      const turn = (flat[j].x - flat[i].x) * (flat[k].y - flat[i].y) - (flat[j].y - flat[i].y) * (flat[k].x - flat[i].x)
      if (turn < 0) t.reverse()
    }
    // Air deep enough below? A floor close by is a pocket; a face seen from
    // behind means this is solid (the rim of a boss or a cone's top).
    const [i, j, k] = tris[0]
    const below = new THREE.Vector3().add(pts[i]).add(pts[j]).add(pts[k]).divideScalar(3).addScaledVector(n, -2 * EPS_MM)
    const down = n.clone().negate()
    const hit = bvh.raycastFirst(new THREE.Ray(below, down), THREE.DoubleSide)
    if (hit && (hit.distance < minDepth || (hit.face && hit.face.normal.dot(down) > 0))) continue

    const first = faceCount + lidFaces
    const vertex = loop.map((s) => corner[s])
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
        const rim = (y + 1) % loop.length === x ? y : -1
        lid.neighbor.push(across ?? (rim >= 0 ? Math.floor(loop[rim] / 3) : -1))
      })
    })
    loop.forEach((s, x) => {
      const face = edges.get(`${(x + 1) % loop.length},${x}`)
      if (face !== undefined) redirect.push({ slot: s, face })
    })
    lids.push(lid)
    for (let t = 0; t < tris.length; t++) rims.push(pts)
    lidFaces += tris.length
  }
  if (!lidFaces) return { ...graph, rims }

  const total = faceCount + lidFaces
  const next: LiddedGraph = {
    ...graph,
    rims,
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
