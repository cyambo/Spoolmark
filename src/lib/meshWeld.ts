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
  /**
   * Original triangle index → welded face index (-1 if degenerate / dropped).
   * Length = source triangle count.
   */
  origToWeldedFace: Int32Array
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
  const origToWeldedFace = new Int32Array(triCount).fill(-1)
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
    origToWeldedFace[t] = fi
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
    origToWeldedFace,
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

/** Barycentric coords of point in welded face (a,b,c). */
export function barycentricInWeldedFace(
  welded: WeldedMesh,
  faceIndex: number,
  point: THREE.Vector3,
): [number, number, number] {
  const { positions, faces } = welded
  const a = faces[faceIndex * 3]
  const b = faces[faceIndex * 3 + 1]
  const c = faces[faceIndex * 3 + 2]
  const ax = positions[a * 3]
  const ay = positions[a * 3 + 1]
  const az = positions[a * 3 + 2]
  const bx = positions[b * 3]
  const by = positions[b * 3 + 1]
  const bz = positions[b * 3 + 2]
  const cx = positions[c * 3]
  const cy = positions[c * 3 + 1]
  const cz = positions[c * 3 + 2]
  const v0x = bx - ax
  const v0y = by - ay
  const v0z = bz - az
  const v1x = cx - ax
  const v1y = cy - ay
  const v1z = cz - az
  const v2x = point.x - ax
  const v2y = point.y - ay
  const v2z = point.z - az
  const d00 = v0x * v0x + v0y * v0y + v0z * v0z
  const d01 = v0x * v1x + v0y * v1y + v0z * v1z
  const d11 = v1x * v1x + v1y * v1y + v1z * v1z
  const d20 = v2x * v0x + v2y * v0y + v2z * v0z
  const d21 = v2x * v1x + v2y * v1y + v2z * v1z
  const denom = d00 * d11 - d01 * d01
  if (!(Math.abs(denom) > 1e-18)) return [1, 0, 0]
  const v = (d11 * d20 - d01 * d21) / denom
  const w = (d00 * d21 - d01 * d20) / denom
  const u = 1 - v - w
  return [
    Math.max(0, Math.min(1, u)),
    Math.max(0, Math.min(1, v)),
    Math.max(0, Math.min(1, w)),
  ]
}
