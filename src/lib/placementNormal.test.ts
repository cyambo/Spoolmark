/** The normal a placement takes: averaged over bumps, exact on flat faces. */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { placementNormal } from './placementNormal'
import { ensureBoundsTree } from './stickerProjection'

const up = new THREE.Vector3(0, 0, 1)

// A click 0.5 mm from a box's edge keeps the face's own normal.
const box = new THREE.BoxGeometry(20, 20, 20).toNonIndexed()
const onEdge = placementNormal(ensureBoundsTree(box), new THREE.Vector3(9.5, 0, 10), up, 6)
assert.ok(onEdge.distanceTo(up) < 1e-9, `box face normal tilted: ${onEdge.toArray()}`)

// On a bumpy sheet a steep facet's normal gives way to the sheet's.
const plane = new THREE.PlaneGeometry(40, 40, 160, 160)
const pos = plane.getAttribute('position')
for (let i = 0; i < pos.count; i++) {
  pos.setZ(i, 0.6 * Math.sin(pos.getX(i) * 2.4) * Math.sin(pos.getY(i) * 2.4))
}
const sheet = plane.toNonIndexed()
sheet.computeVertexNormals()
const bvh = ensureBoundsTree(sheet)
const ray = new THREE.Ray(new THREE.Vector3(0.05, 1.3, 10), new THREE.Vector3(0, 0, -1))
const hit = bvh.raycastFirst(ray, THREE.FrontSide)!
const facet = hit.face!.normal
assert.ok(facet.angleTo(up) > 0.4, `the facet should be steep: ${facet.angleTo(up)}`)
const averaged = placementNormal(bvh, hit.point, facet, 6)
assert.ok(averaged.angleTo(up) < 0.15, `still tilted by ${averaged.angleTo(up)}`)


// On a small flat spot among steep sides (a deck beside raised detail), the
// face under the click still wins.
const deck = new THREE.PlaneGeometry(40, 40, 160, 160)
const deckPos = deck.getAttribute('position')
for (let i = 0; i < deckPos.count; i++) {
  const r = Math.hypot(deckPos.getX(i), deckPos.getY(i))
  deckPos.setZ(i, r > 2.5 ? (r - 2.5) * 0.4 : 0)
}
const cup = deck.toNonIndexed()
cup.computeVertexNormals()
const onDeck = placementNormal(ensureBoundsTree(cup), new THREE.Vector3(0.1, 0.1, 0), up, 6)
assert.ok(onDeck.distanceTo(up) < 1e-9, `flat spot tilted: ${onDeck.toArray()}`)

console.log('placementNormal tests passed')
