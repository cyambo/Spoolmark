import type * as THREE from 'three'

/**
 * The outline of an open mesh, as pairs of points: the edges only one of its
 * triangles has. Points in the same place count as one, however many vertices
 * (with their own texture coordinates) the mesh has there.
 */
export function patchOutline(geometry: THREE.BufferGeometry): [number, number, number][] {
  const pos = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const ids = new Map<string, number>()
  const place = new Int32Array(pos.count)
  for (let v = 0; v < pos.count; v++) {
    const key = `${Math.round(pos.getX(v) * 1e4)},${Math.round(pos.getY(v) * 1e4)},${Math.round(pos.getZ(v) * 1e4)}`
    let id = ids.get(key)
    if (id === undefined) ids.set(key, (id = v))
    place[v] = id
  }
  const open = new Map<number, [number, number]>()
  const count = index ? index.count : pos.count
  for (let t = 0; t + 2 < count; t += 3) {
    const tri = [0, 1, 2].map((k) => place[index ? index.getX(t + k) : t + k]!)
    for (let k = 0; k < 3; k++) {
      const a = tri[k]!
      const b = tri[(k + 1) % 3]!
      if (a === b) continue
      const key = Math.min(a, b) * pos.count + Math.max(a, b)
      if (!open.delete(key)) open.set(key, [a, b])
    }
  }
  const at = (v: number): [number, number, number] => [pos.getX(v), pos.getY(v), pos.getZ(v)]
  return [...open.values()].flatMap(([a, b]) => [at(a), at(b)])
}
