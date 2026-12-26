import assert from 'node:assert/strict'
import * as THREE from 'three'
import { ensureBoundsTree } from './boundsTree'
import { partSides } from './partSides'
import { surfaceGraph } from './surfaceGraph'

type P3 = [number, number, number]

function ask(geometry: THREE.BufferGeometry, from: P3, to: P3) {
  const bvh = ensureBoundsTree(geometry)
  const graph = surfaceGraph(bvh)
  const sides = partSides(graph, bvh)
  assert.equal(partSides(graph, bvh), sides, 'the answers are kept with the model')
  const o = new THREE.Vector3(...from)
  const hit = bvh.raycastFirst(new THREE.Ray(o, new THREE.Vector3(...to).sub(o).normalize()), THREE.FrontSide)!
  const n = hit.face!.normal
  return { thin: sides.behindPoint(hit.point.toArray(), [n.x, n.y, n.z]) >= 0, plate: sides.isPlateAt(hit.faceIndex!, hit.point.toArray(), [n.x, n.y, n.z]) }
}

const plate = (thick: number, cuts = 1) => new THREE.BoxGeometry(40, 30, thick, cuts, cuts, 1)
for (const cuts of [1, 7, 30]) {
  const top = ask(plate(1.2, cuts), [3, 4, 50], [3, 4, 0])
  assert.deepEqual(top, { thin: true, plate: true }, `the top of a plate in ${cuts} pieces`)
  const edge = ask(plate(1.2, cuts), [50, 4, 0.1], [0, 4, 0.1])
  assert.deepEqual(edge, { thin: false, plate: false }, `the edge of a plate in ${cuts} pieces`)
}
// 3 mm is a common plate: its top is thin, and its edge is not a side of its own.
assert.deepEqual(ask(plate(3), [3, 4, 50], [3, 4, 0]), { thin: true, plate: true })
assert.equal(ask(plate(3), [50, 4, 0.1], [0, 4, 0.1]).plate, false)
assert.equal(ask(plate(4), [3, 4, 50], [3, 4, 0]).thin, false)

// A 1 mm rib 2 mm high on a block: thin, but neither side of it is broad.
const outline = new THREE.Shape()
const xy: [number, number][] = [[-20, 0], [20, 0], [20, 10], [0.5, 10], [0.5, 12], [-0.5, 12], [-0.5, 10], [-20, 10]]
xy.forEach(([x, y], i) => (i ? outline.lineTo(x, y) : outline.moveTo(x, y)))
const ribbed = new THREE.ExtrudeGeometry(outline, { depth: 30, bevelEnabled: false })
assert.deepEqual(ask(ribbed, [30, 11, 15.3], [0, 11, 15.3]), { thin: true, plate: false }, 'the side of a rib')
assert.deepEqual(ask(ribbed, [10, 50, 15.3], [10, 0, 15.3]), { thin: false, plate: false }, 'the block beside it')

// A rail along the top of a hull: thin near its edge, with the solid hull just below.
const profile = new THREE.Shape()
const rail: [number, number][] = [[-20, 0], [0, 0], [0, 18], [2, 18.5], [2, 20], [-20, 20]]
rail.forEach(([x, y], i) => (i ? profile.lineTo(x, y) : profile.moveTo(x, y)))
const hull = new THREE.ExtrudeGeometry(profile, { depth: 30, bevelEnabled: false })
assert.deepEqual(ask(hull, [1, 5, 15.3], [1, 20, 15.3]), { thin: true, plate: false }, 'the lip of a rail')

// One flat face, half of it on a block and half on a fin standing on it.
const fin = new THREE.Shape()
const step: [number, number][] = [[0, 0], [20, 0], [20, 20], [2, 20], [2, 40], [0, 40]]
step.forEach(([x, y], i) => (i ? fin.lineTo(x, y) : fin.moveTo(x, y)))
const finned = new THREE.ExtrudeGeometry(fin, { depth: 30, bevelEnabled: false })
assert.equal(ask(finned, [-50, 30, 15.3], [0, 30, 15.3]).plate, true, 'the fin end of the face')
assert.equal(ask(finned, [-50, 10, 15.3], [0, 10, 15.3]).plate, false, 'the block end of the face')
console.log('ok - plates, ribs and lips')
