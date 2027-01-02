import assert from 'node:assert/strict'
import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { paintCode, paintMesh, type PaintedMesh } from './modelPaint'
import { areaBrushAfterWheel } from './paintArea'
import { fillAngleAfterWheel, fillFaces } from './surfaceFill'

const box = () => new THREE.BoxGeometry(20, 20, 20).toNonIndexed()

/** Every edge is shared by exactly two triangles, opposite ways round. */
function watertight(m: PaintedMesh): boolean {
  const edges = new Map<string, number>()
  for (let t = 0; t < m.indices.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = m.indices[t + k]!
      const b = m.indices[t + ((k + 1) % 3)]!
      edges.set(`${a},${b}`, (edges.get(`${a},${b}`) ?? 0) + 1)
    }
  }
  return [...edges].every(([e, n]) => n === 1 && edges.get(e.split(',').reverse().join(',')) === 1)
}

const area = (m: PaintedMesh, id: string) => {
  let sum = 0
  const p = (i: number) => new THREE.Vector3().fromArray(m.positions, m.indices[i]! * 3)
  for (let t = 0; t < m.indices.length; t += 3) {
    if (m.colors[t / 3] === id) sum += new THREE.Triangle(p(t), p(t + 1), p(t + 2)).getArea()
  }
  return sum
}

// A brush dab on the top face: a clean disk, and the box stays closed.
const dab = paintMesh(box(), [{ center: [0, 0, 10], radiusMm: 5, filamentId: 'red' }])
assert.ok(watertight(dab), 'split mesh stays watertight')
assert.ok(Math.abs(area(dab, 'red') - Math.PI * 25) < 1.5, `disk area ${area(dab, 'red')}`)

// A fill takes the whole face and stops at the box's square edges.
const filled = paintMesh(box(), [{ center: [1, 2, 10], fillDeg: 30, filamentId: 'red' }])
assert.equal(area(filled, 'red'), 400)
assert.equal(filled.indices.length / 3, 12, 'a fill splits nothing')
// A wide enough angle goes round every edge.
assert.equal(area(paintMesh(box(), [{ center: [0, 0, 10], fillDeg: 90, filamentId: 'red' }]), 'red'), 2400)

// Later steps win, and erase takes paint away.
const erased = paintMesh(box(), [
  { center: [0, 0, 10], fillDeg: 30, filamentId: 'red' },
  { center: [0, 0, 10], radiusMm: 3, erase: true },
])
assert.ok(watertight(erased))
assert.ok(Math.abs(area(erased, 'red') - (400 - Math.PI * 9)) < 3)

// A finer box, big enough for the search tree to sort its triangles: a fill still takes that face only.
const fine = paintMesh(new THREE.BoxGeometry(20, 20, 20, 8, 8, 8), [{ center: [1, 2, 10], fillDeg: 30, filamentId: 'red' }])
assert.equal(area(fine, 'red'), 400)
for (let t = 0; t < fine.indices.length; t += 3) {
  if (fine.colors[t / 3]) for (let k = 0; k < 3; k++) assert.equal(fine.positions[fine.indices[t + k]! * 3 + 2], 10)
}

const geometry = box()
assert.equal(
  fillFaces(new MeshBVH(geometry), new THREE.Vector3(0, 0, 10), 30).reduce((a, b) => a + b, 0),
  2,
)

assert.deepEqual([1, 2, 3, 4, 16].map(paintCode), ['4', '8', '0C', '1C', 'DC'])

// Alt+scroll: up takes in more, within the limits.
assert.ok(fillAngleAfterWheel(30, -100) > 30 && fillAngleAfterWheel(30, 100) < 30)
assert.equal(fillAngleAfterWheel(89, -1000), 90)
assert.ok(areaBrushAfterWheel(4, -100) > 4)
assert.equal(areaBrushAfterWheel(0.6, 10000), 0.5)

console.log('modelPaint tests passed')
