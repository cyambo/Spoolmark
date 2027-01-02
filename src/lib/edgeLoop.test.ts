import assert from 'node:assert/strict'
import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { findLoop, loopFillFaces, nearestEdge, outlinePositions, sideOfLoop } from './edgeLoop'
import { areaKey, scaleDabs } from './paintArea'
import { paintMesh } from './modelPaint'

const bvhOf = (g: THREE.BufferGeometry) => new MeshBVH(g, { indirect: true } as ConstructorParameters<typeof MeshBVH>[1])
const count = (faces: Uint8Array) => faces.reduce((n, f) => n + f, 0)
const faceAt = (bvh: MeshBVH, x: number, y: number, z: number) => bvh.closestPointToPoint(new THREE.Vector3(x, y, z))!.faceIndex

// A box cut finely: only the squares' facet edges that crease are drawn.
const box = bvhOf(new THREE.BoxGeometry(20, 20, 20, 4, 4, 4).toNonIndexed())
assert.equal(outlinePositions(box).length / 6, 12 * 4, 'the box edges, in their four pieces')

// Near the top face's +x edge, that edge is picked.
const point = new THREE.Vector3(9.5, 1, 10)
const picked = nearestEdge(box, faceAt(box, point.x, point.y, point.z), point)!
assert.ok(Math.abs(picked.distance - 0.5) < 1e-6)
assert.ok(picked.edge.every(([x, , z]) => x === 10 && z === 10))

// Its loop is the top face's outline; either side of it can be taken.
const loop = findLoop(box, picked.edge)!
assert.equal(loop.positions.length / 6, 16)
assert.equal(count(sideOfLoop(box, loop, faceAt(box, 0, 0, 10))), 32, 'the top face')
assert.equal(count(sideOfLoop(box, loop, faceAt(box, 10, 0, 0))), 5 * 32, 'the other five')

// A cylinder's rim: one loop, not both ends.
const tube = bvhOf(new THREE.CylinderGeometry(10, 10, 20, 48).toNonIndexed())
const rimPoint = new THREE.Vector3(0, 10, 9.9)
for (const face of [faceAt(tube, 0, 10, 9), faceAt(tube, 0, 9, 9.9)]) {
  const rim = findLoop(tube, nearestEdge(tube, face, rimPoint)!.edge)!
  assert.equal(rim.positions.length / 6, 48)
  assert.equal(count(sideOfLoop(tube, rim, faceAt(tube, 0, 10, 0))), 48, 'the top cap alone')
}

// A soft ridge among square edges: a roof whose two slopes meet at a few degrees.
const roof = new THREE.BoxGeometry(20, 20, 20, 2, 1, 1).toNonIndexed()
const pos = roof.getAttribute('position')
for (let i = 0; i < pos.count; i++) {
  if (pos.getX(i) === 0 && pos.getY(i) === 10) pos.setY(i, 11)
}
const ridged = bvhOf(roof)
const ridgePoint = new THREE.Vector3(0.3, 10.97, 0)
const ridge = findLoop(ridged, nearestEdge(ridged, faceAt(ridged, 3, 10.7, 0), ridgePoint)!.edge)!
assert.equal(count(sideOfLoop(ridged, ridge, faceAt(ridged, 5, 10.5, 0))), 2, 'one slope alone')

// A saved fill picks the same side again, also after the model is scaled.
const center: [number, number, number] = [2, 3, 10]
const dab = { center, loopEdge: picked.edge, filamentId: 'red' }
assert.equal(count(loopFillFaces(box, new THREE.Vector3(...center), picked.edge)), 32)
const [bigger] = scaleDabs([dab], 2)
const doubled = bvhOf(new THREE.BoxGeometry(40, 40, 40, 4, 4, 4).toNonIndexed())
assert.equal(count(loopFillFaces(doubled, new THREE.Vector3(...bigger!.center), bigger!.loopEdge!)), 32)
assert.notEqual(areaKey([dab]), areaKey([{ ...dab, loopEdge: [picked.edge[1], picked.edge[0]] }]))
const painted = paintMesh(new THREE.BoxGeometry(20, 20, 20, 4, 4, 4).toNonIndexed(), [dab])
assert.equal(painted.colors.filter((c) => c === 'red').length, 32)

// An edge the mesh doesn't have closes nothing.
assert.equal(findLoop(box, [[1, 2, 3], [4, 5, 6]]), null)

console.log('edgeLoop: ok')
