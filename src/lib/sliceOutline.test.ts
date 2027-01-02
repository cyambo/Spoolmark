import assert from 'node:assert/strict'
import * as THREE from 'three'
import { sliceOutline } from './sliceOutline'

// A 10 mm cube cut halfway: its outline is the 40 mm square there.
const cube = new THREE.BoxGeometry(10, 10, 10).toNonIndexed().getAttribute('position').array
const segments = sliceOutline(cube, [0, 0, 1], 1)
let length = 0
for (let i = 0; i < segments.length; i += 6) {
  assert.ok(Math.abs(segments[i + 2]! - 1) < 1e-9 && Math.abs(segments[i + 5]! - 1) < 1e-9)
  length += Math.hypot(segments[i + 3]! - segments[i]!, segments[i + 4]! - segments[i + 1]!)
}
assert.ok(Math.abs(length - 40) < 1e-6, `${length}`)
assert.deepEqual(sliceOutline(cube, [0, 0, 1], 6), [])

console.log('sliceOutline: ok')
