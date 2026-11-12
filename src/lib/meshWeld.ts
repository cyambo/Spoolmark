import * as THREE from 'three'

export type WeldedMesh = {
  /** Unique welded positions, length nVerts*3. */
  positions: Float64Array
  /** Triangle indices into welded verts, length nFaces*3. */
  faces: Int32Array
  nVerts: number
  nFaces: number
  /** Original vertex → welded representative. */
  rep: Int32Array
  /** Faces incident to each welded vertex. */
  vertFaces: number[][]
  /** Edge-adjacent faces with shared-edge length (manifold edges only). */
  faceNeighbors: { f: number; len: number }[][]
}

/**
 * Weld duplicate STL vertices by position and build face adjacency.
 * STLs store 3 unique verts per triangle — without welding, geodesic walks
 * and geometry-central manifold builds cannot cross triangle edges.
 */
export function weldTriangleMesh(
  geometry: THREE.BufferGeometry,
  weldEps = 1e-4,
): WeldedMesh {
  const posAttr = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const nOrig = posAttr.count
  const inv = 1 / Math.max(weldEps, 1e-8)
  const cellKey = (x: number, y: number, z: number) =>
    `${Math.round(x * inv)}:${Math.round(y * inv)}:${Math.round(z * inv)}`

  const buckets = new Map<string, number[]>()
  const unique: number[] = []
  const rep = new Int32Array(nOrig)

  for (let i = 0; i < nOrig; i++) {
    const x = posAttr.getX(i)
    const y = posAttr.getY(i)
    const z = posAttr.getZ(i)
    const key = cellKey(x, y, z)
    let list = buckets.get(key)
    if (!list) {
      list = []
      buckets.set(key, list)
    }
    let found = -1
    for (const j of list) {
      const ox = unique[j * 3]
      const oy = unique[j * 3 + 1]
      const oz = unique[j * 3 + 2]
      const dx = ox - x
      const dy = oy - y
      const dz = oz - z
      if (dx * dx + dy * dy + dz * dz <= weldEps * weldEps) {
        found = j
        break
      }
    }
    if (found < 0) {
      found = unique.length / 3
      unique.push(x, y, z)
      list.push(found)
    }
    rep[i] = found
  }

  const nVerts = unique.length / 3
  const faces: number[] = []
  const vertFaces: number[][] = Array.from({ length: nVerts }, () => [])
  const edgeFaces = new Map<string, number[]>()
  const edgeKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`)

  const triCount = index ? index.count / 3 : Math.floor(nOrig / 3)
  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
    const a = rep[i0]
    const b = rep[i1]
    const c = rep[i2]
    if (a === b || b === c || a === c) continue
    const fi = faces.length / 3
    faces.push(a, b, c)
    vertFaces[a].push(fi)
    vertFaces[b].push(fi)
    vertFaces[c].push(fi)
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const k = edgeKey(u, v)
      let arr = edgeFaces.get(k)
      if (!arr) {
        arr = []
        edgeFaces.set(k, arr)
      }
      arr.push(fi)
    }
  }

  const nFaces = faces.length / 3
  const faceNeighbors: { f: number; len: number }[][] = Array.from(
    { length: nFaces },
    () => [],
  )
  for (const [k, arr] of edgeFaces) {
    if (arr.length !== 2) continue
    const [a, b] = k.split(':').map(Number)
    const len = Math.hypot(
      unique[a * 3] - unique[b * 3],
      unique[a * 3 + 1] - unique[b * 3 + 1],
      unique[a * 3 + 2] - unique[b * 3 + 2],
    )
    if (!(len > 1e-12)) continue
    faceNeighbors[arr[0]].push({ f: arr[1], len })
    faceNeighbors[arr[1]].push({ f: arr[0], len })
  }

  return {
    positions: new Float64Array(unique),
    faces: new Int32Array(faces),
    nVerts,
    nFaces,
    rep,
    vertFaces,
    faceNeighbors,
  }
}

export function closestWeldedVertex(
  welded: WeldedMesh,
  point: THREE.Vector3,
): number {
  let best = 0
  let bestD = Number.POSITIVE_INFINITY
  const { positions, nVerts } = welded
  for (let i = 0; i < nVerts; i++) {
    const dx = positions[i * 3] - point.x
    const dy = positions[i * 3 + 1] - point.y
    const dz = positions[i * 3 + 2] - point.z
    const d = dx * dx + dy * dy + dz * dz
    if (d < bestD) {
      bestD = d
      best = i
    }
  }
  return best
}
