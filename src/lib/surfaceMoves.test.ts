/** Nudge and duplicate offset on a box and a cylinder. */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { uprightRotation } from './stickerFrame'
import { arrangeStickers, duplicateSpot, followMove, moveStickerTo, slideSticker, surfaceAt } from './surfaceMoves'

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

// Typed coordinates: onto the face under them, or the nearest one.
near(moveStickerTo(box, onTop, [7, 2, 10])!.position, [7, 2, 10])
near(moveStickerTo(box, onTop, [7, 2, 500])!.position, [7, 2, 10])
const side = moveStickerTo(box, onTop, [80, 0, 0])!
near(side.position, [20, 0, 0])
near(side.normal, [1, 0, 0])

// Duplicate goes one sticker to the right, or left when the right is full.
near(duplicateSpot(box, onTop)!.position, [3.4, 0, 10])
near(duplicateSpot(box, { ...onTop, position: [20, 0, 10] })!.position, [11.6, 0, 10])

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

// Carried along: the same offset on the same face, and turned with the lead.
{
  const other = { ...onTop, position: [5, 0, 10] as [number, number, number] }
  const slid = followMove(box, other, { from: onTop, to: { ...onTop, position: [-5, 4, 10] } })!
  near(slid.position, [5, 4, 10])
  const spun = followMove(box, other, { from: onTop, to: { ...onTop, rotation: onTop.rotation + Math.PI / 2 } })!
  near(spun.position, [-5, 10, 10])
  assert.ok(Math.abs(Math.cos(spun.rotation - other.rotation - Math.PI / 2) - 1) < 1e-6)
  // Onto the +X side: the offset folds round with the lead's face.
  const folded = followMove(box, onTop, { from: other, to: { ...side, rotation: uprightRotation([1, 0, 0], [0, 1, 0]) } })
  assert.ok(folded === null || folded.normal[0] === 1)
}

// Align and space on the top face: right is +X, up is +Y.
{
  const at = (id: string, x: number, y: number, size = 4) => ({
    ...onTop,
    id,
    position: [x, y, 10] as [number, number, number],
    width: size,
    height: size,
  })
  const a = at('a', -10, 0, 8)
  const b = at('b', 0, 5)
  const c = at('c', 12, -4)
  const place = (how: Parameters<typeof arrangeStickers>[4], id: string) =>
    arrangeStickers(box, [[a], [b], [c]], 0, a, how).places.get(id)?.position
  near(place('left', 'b')!, [-12, 5, 10])
  near(place('right', 'b')!, [-8, 5, 10])
  near(place('center', 'c')!, [-10, -4, 10])
  near(place('top', 'b')!, [0, 2, 10])
  near(place('bottom', 'b')!, [0, -2, 10])
  near(place('middle', 'c')!, [12, 0, 10])
  assert.equal(place('left', 'a'), undefined, 'the anchor stays')
  // a spans -14…-6, b -2…2, c 10…14: gaps of 6 put b's center at 2.
  near(place('spreadAcross', 'b')!, [2, 5, 10])
  assert.equal(place('spreadAcross', 'c'), undefined, 'the ends stay')

  // A group moves as one block, keeping its layout.
  const block = arrangeStickers(box, [[a], [b, c]], 0, a, 'left')
  near(block.places.get('b')!.position, [-12, 5, 10])
  near(block.places.get('c')!.position, [0, -4, 10])

  // One on another side of the model is left there.
  const away = { ...at('d', 0, 0), position: side.position, normal: side.normal }
  const out = arrangeStickers(box, [[a], [away]], 0, a, 'left')
  assert.equal(out.skipped, 1)
  assert.equal(out.places.size, 0)
}

console.log('surfaceMoves: ok')
