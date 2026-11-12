import type { WeldedMesh } from './meshWeld'

export type LogmapSubmesh = {
  positions: Float64Array
  faces: Int32Array
  nVerts: number
  nFaces: number
  /** Seed index in the submesh. */
  seed: number
  /** Welded-global → submesh index (-1 if absent). */
  keep: Int32Array
}

function compactFaces(
  welded: WeldedMesh,
  keptFaces: number[],
  seedVert: number,
): LogmapSubmesh | null {
  const { positions, faces, nVerts } = welded
  const used = new Uint8Array(nVerts)
  for (const fi of keptFaces) {
    used[faces[fi * 3]] = 1
    used[faces[fi * 3 + 1]] = 1
    used[faces[fi * 3 + 2]] = 1
  }
  const keep = new Int32Array(nVerts).fill(-1)
  let n = 0
  for (let i = 0; i < nVerts; i++) {
    if (used[i]) keep[i] = n++
  }
  if (keep[seedVert] < 0) return null

  const outPos = new Float64Array(n * 3)
  for (let i = 0; i < nVerts; i++) {
    const k = keep[i]
    if (k < 0) continue
    outPos[k * 3] = positions[i * 3]
    outPos[k * 3 + 1] = positions[i * 3 + 1]
    outPos[k * 3 + 2] = positions[i * 3 + 2]
  }
  const outFaces: number[] = []
  for (const fi of keptFaces) {
    outFaces.push(
      keep[faces[fi * 3]],
      keep[faces[fi * 3 + 1]],
      keep[faces[fi * 3 + 2]],
    )
  }
  return {
    positions: outPos,
    faces: new Int32Array(outFaces),
    nVerts: n,
    nFaces: outFaces.length / 3,
    seed: keep[seedVert],
    keep,
  }
}

/**
 * Face neighborhood by Dijkstra on the dual graph (shared-edge lengths).
 * Correct for hollow models — Euclidean balls punch through cabin openings.
 */
export function geodesicFaceBall(
  welded: WeldedMesh,
  seedVert: number,
  radius: number,
): LogmapSubmesh | null {
  const { faceNeighbors, vertFaces, nFaces } = welded
  const seedFaces = vertFaces[seedVert]
  if (!seedFaces?.length) return null

  const faceDist = new Float64Array(nFaces)
  faceDist.fill(Number.POSITIVE_INFINITY)
  type Node = { d: number; fi: number }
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

  for (const fi of seedFaces) {
    faceDist[fi] = 0
    push({ d: 0, fi })
  }
  while (heap.length) {
    const node = pop()!
    if (node.d !== faceDist[node.fi]) continue
    for (const { f: fj, len } of faceNeighbors[node.fi]) {
      const nd = node.d + len
      if (nd <= radius && nd < faceDist[fj]) {
        faceDist[fj] = nd
        push({ d: nd, fi: fj })
      }
    }
  }

  const kept: number[] = []
  for (let fi = 0; fi < nFaces; fi++) {
    if (faceDist[fi] < Number.POSITIVE_INFINITY) kept.push(fi)
  }
  return compactFaces(welded, kept, seedVert)
}

/**
 * Face neighborhood by edge-BFS, keeping faces whose verts lie in a Euclidean
 * ball. Useful on open/cut solids (brain) where geodesic balls pinch on the cut.
 * Do NOT use alone on hollow shells — it paints through openings.
 */
export function euclideanFaceBall(
  welded: WeldedMesh,
  seedVert: number,
  radius: number,
): LogmapSubmesh | null {
  const { positions, faces, faceNeighbors, vertFaces, nFaces } = welded
  const seedFaces = vertFaces[seedVert]
  if (!seedFaces?.length) return null

  const sx = positions[seedVert * 3]
  const sy = positions[seedVert * 3 + 1]
  const sz = positions[seedVert * 3 + 2]
  const seen = new Uint8Array(nFaces)
  const queue = [...seedFaces]
  for (const fi of seedFaces) seen[fi] = 1

  for (let qi = 0; qi < queue.length; qi++) {
    const fi = queue[qi]
    for (const { f: fj } of faceNeighbors[fi]) {
      if (seen[fj]) continue
      let ok = true
      for (let k = 0; k < 3; k++) {
        const vi = faces[fj * 3 + k]
        const dx = positions[vi * 3] - sx
        const dy = positions[vi * 3 + 1] - sy
        const dz = positions[vi * 3 + 2] - sz
        if (Math.hypot(dx, dy, dz) > radius) {
          ok = false
          break
        }
      }
      if (!ok) continue
      seen[fj] = 1
      queue.push(fj)
    }
  }

  const kept: number[] = []
  for (let fi = 0; fi < nFaces; fi++) if (seen[fi]) kept.push(fi)
  return compactFaces(welded, kept, seedVert)
}

/**
 * Cheap halfedge check mirroring geometry-central's manifold safety assert:
 * each vertex may appear in at most one unpaired (boundary) halfedge.
 */
export function isManifoldWithBoundary(sub: LogmapSubmesh): boolean {
  const { faces, nVerts, nFaces } = sub
  const edgeKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`)
  const directed = new Map<string, number>()
  for (let fi = 0; fi < nFaces; fi++) {
    const a = faces[fi * 3]
    const b = faces[fi * 3 + 1]
    const c = faces[fi * 3 + 2]
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const k = `${u}>${v}`
      directed.set(k, (directed.get(k) ?? 0) + 1)
      if ((directed.get(k) ?? 0) > 1) return false
    }
  }
  // Undirected edge face count ≤ 2
  const undirected = new Map<string, number>()
  for (let fi = 0; fi < nFaces; fi++) {
    const tri = [faces[fi * 3], faces[fi * 3 + 1], faces[fi * 3 + 2]]
    for (let k = 0; k < 3; k++) {
      const u = tri[k]
      const v = tri[(k + 1) % 3]
      const key = edgeKey(u, v)
      undirected.set(key, (undirected.get(key) ?? 0) + 1)
    }
  }
  for (const c of undirected.values()) {
    if (c > 2) return false
  }

  // Boundary halfedges: directed edge with no opposite.
  const boundaryOut = new Uint8Array(nVerts)
  for (let fi = 0; fi < nFaces; fi++) {
    const tri = [faces[fi * 3], faces[fi * 3 + 1], faces[fi * 3 + 2]]
    for (let k = 0; k < 3; k++) {
      const u = tri[k]
      const v = tri[(k + 1) % 3]
      if (directed.has(`${v}>${u}`)) continue
      if (boundaryOut[u]) return false
      boundaryOut[u] = 1
    }
  }
  return nFaces >= 1 && nVerts >= 3
}

/** Sticker-scale solve radius — large enough to cover the footprint with wrap. */
export function logmapRadiusForSticker(width: number, height: number): number {
  const halfDiag = Math.hypot(width * 0.5, height * 0.5)
  // Cap keeps AffineLocal + manifold patches in the reliable WASM size band.
  return Math.min(26, Math.max(8, halfDiag * 1.35))
}
