import * as THREE from 'three'

/**
 * Broken files can hold coordinates that aren't numbers. One of them makes the
 * model's box NaN, so the view comes up blank and repair can't weld anything:
 * those triangles are dropped before anything else reads the mesh.
 * Returns the geometry itself when every triangle is fine.
 */
export function finiteTriangles(geometry: THREE.BufferGeometry): {
  geometry: THREE.BufferGeometry
  /** Triangles left. */
  kept: number
  dropped: number
} {
  const pos = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const count = Math.floor((index ? index.count : (pos?.count ?? 0)) / 3)
  const vertex = (i: number) => (index ? index.getX(i) : i)
  const finite = (v: number) =>
    Number.isFinite(pos!.getX(v)) && Number.isFinite(pos!.getY(v)) && Number.isFinite(pos!.getZ(v))
  const good: number[] = []
  for (let f = 0; f < count; f++) {
    const a = vertex(f * 3)
    const b = vertex(f * 3 + 1)
    const c = vertex(f * 3 + 2)
    if (finite(a) && finite(b) && finite(c)) good.push(a, b, c)
  }
  const kept = good.length / 3
  if (kept === count) return { geometry, kept, dropped: 0 }
  const positions = new Float32Array(good.length * 3)
  good.forEach((v, i) => positions.set([pos!.getX(v), pos!.getY(v), pos!.getZ(v)], i * 3))
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  return { geometry: out, kept, dropped: count - kept }
}
