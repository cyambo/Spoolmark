import assert from 'node:assert/strict'
import * as THREE from 'three'
import { patchOutline } from './patchOutline'

const length = (points: [number, number, number][]) => {
  let sum = 0
  for (let i = 0; i < points.length; i += 2) sum += new THREE.Vector3(...points[i]!).distanceTo(new THREE.Vector3(...points[i + 1]!))
  return sum
}
const plane = new THREE.PlaneGeometry(4, 2, 8, 4)
assert.ok(Math.abs(length(patchOutline(plane)) - 12) < 1e-6, 'only the way round, not the grid inside')
assert.ok(Math.abs(length(patchOutline(plane.toNonIndexed())) - 12) < 1e-6, 'with vertices of their own too')
assert.equal(patchOutline(new THREE.BoxGeometry(1, 1, 1)).length, 0, 'a closed solid has none')
console.log('ok - outline of a sticker')
