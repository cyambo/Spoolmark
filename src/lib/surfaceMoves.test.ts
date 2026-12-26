/** Nudge, center, duplicate offset and mirror on a box and a cylinder. */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { stickerUpVector, uprightRotation } from './stickerFrame'
import { centerSticker, duplicateSpot, mirrorSpot, slideSticker, surfaceAt } from './surfaceMoves'

const near = (a: readonly number[], b: readonly number[], tol = 1e-4) =>
  assert.ok(
    a.every((v, i) => Math.abs(v - b[i]!) <= tol),
    `${a.join(', ')} is not ${b.join(', ')}`,
  )

// 40 × 30 × 20 mm, centered on the origin.
const box = new THREE.BoxGeometry(40, 30, 20)
// On the top face, image top toward +Y.
const onTop = {
  position: [-5, 0, 10] as [number, number, number],
  normal: [0, 0, 1] as [number, number, number],
  rotation: uprightRotation([0, 0, 1], [0, 1, 0]),
  width: 8,
  height: 8,
}

// Nudge: right is +X and up is +Y as the image reads.
near(slideSticker(box, onTop, 2, 0)!.position, [-3, 0, 10])
near(slideSticker(box, onTop, 0, 3)!.position, [-5, 3, 10])
// Off the face it stays on it or doesn't move; at the edge it can't go further.
const past = slideSticker(box, onTop, 0, 16)
assert.ok(!past || (past.position[1] <= 15 && past.position[2] === 10))
assert.equal(slideSticker(box, { ...onTop, position: [-5, 15, 10] }, 0, 1), null)

// Duplicate goes one sticker to the right, or left when the right is full.
near(duplicateSpot(box, onTop)!.position, [3.4, 0, 10])
near(duplicateSpot(box, { ...onTop, position: [20, 0, 10] })!.position, [11.6, 0, 10])

// Center: middle of the face it is on, spin kept.
const centered = centerSticker(box, { ...onTop, position: [-12, 9, 10] })!
near(centered.position, [0, 0, 10])
near(stickerUpVector(centered.normal, centered.rotation), [0, 1, 0])

// Mirror across X on the top face, and across X from one side to the other.
const across = mirrorSpot(box, onTop, 0)
assert.ok(across && across !== 'same')
near(across.position, [5, 0, 10])
const side = { ...onTop, position: [20, 4, 2] as [number, number, number], normal: [1, 0, 0] as [number, number, number], rotation: uprightRotation([1, 0, 0], [0, 0, 1]) }
const mirrored = mirrorSpot(box, side, 0)
assert.ok(mirrored && mirrored !== 'same')
near(mirrored.position, [-20, 4, 2])
near(mirrored.normal, [-1, 0, 0])
near(stickerUpVector(mirrored.normal, mirrored.rotation), [0, 0, 1])
// Already on the mirror plane: nothing to make.
assert.equal(mirrorSpot(box, { ...onTop, position: [0, 0, 10] }, 0), 'same')

// Round a cylinder (axis Z), a nudge stays on the wall.
const cylinder = new THREE.CylinderGeometry(20, 20, 40, 180).rotateX(Math.PI / 2)
const wall = {
  position: [20, 0, 0] as [number, number, number],
  normal: [1, 0, 0] as [number, number, number],
  rotation: uprightRotation([1, 0, 0], [0, 0, 1]),
  width: 10,
  height: 10,
}
const round = slideSticker(cylinder, wall, 5, 0)!
assert.ok(Math.abs(Math.hypot(round.position[0], round.position[1]) - 20) < 0.05)
assert.ok(round.position[1] > 4.5)

// Nothing within reach.
assert.equal(surfaceAt(box, [100, 100, 100], [0, 0, 1], 3), null)

console.log('surfaceMoves: ok')
