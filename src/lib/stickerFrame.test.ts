import assert from 'node:assert/strict'
import * as THREE from 'three'
import {
  alignedRotation,
  copyStickerName,
  modelUpAxis,
  nextStickerName,
  rotationAfterMove,
  sizeForAspect,
  uprightRotation,
  stickerUpVector,
} from './stickerFrame'
import { projectionFrame } from './stickerProjection'

type V3 = [number, number, number]

function frameFor(normal: V3, rotation: number) {
  return projectionFrame({ position: [0, 0, 0], normal, rotation, width: 1, height: 1 })
}

/** On every wall of a Z-up STL, the image's top points up (+Z), not sideways. */
function testUprightOnStlWalls() {
  const up = modelUpAxis('stl')
  const walls: V3[] = [
    [0, -1, 0],
    [1, 0, 0],
    [0, 1, 0],
    [-1, 0, 0],
    [0.6, -0.6, 0.3],
  ]
  for (const n of walls) {
    const f = frameFor(n, uprightRotation(n, up))
    const projectedUp = new THREE.Vector3(...up).addScaledVector(f.z, -f.z.z).normalize()
    assert.ok(f.y.dot(projectedUp) > 0.999, `wall ${n}: y ${f.y.toArray()} should point up`)
    // Right-handed on the surface: x × y = outward normal (image not mirrored).
    assert.ok(new THREE.Vector3().crossVectors(f.x, f.y).dot(f.z) > 0.999)
  }
}

/** Faces pointing along up keep the default basis (no surface "up" to follow). */
function testTopAndBottomKeepDefault() {
  assert.equal(uprightRotation([0, 0, 1], [0, 0, 1]), 0)
  assert.equal(uprightRotation([0, 0, -1], [0, 0, 1]), 0)
  assert.equal(uprightRotation([0, 1, 0], [0, 1, 0]), 0)
}

/** OBJ is Y-up: a +Z wall is already upright at rotation 0. */
function testObjWallUpright() {
  assert.ok(Math.abs(uprightRotation([0, 0, 1], modelUpAxis('obj'))) < 1e-9)
}

function testMoveKeepsSpinRelativeToUpright() {
  const up = modelUpAxis('stl')
  const from: V3 = [0, -1, 0]
  const spin = 0.4
  const sticker = { normal: from, rotation: uprightRotation(from, up) + spin }
  const to: V3 = [1, 0, 0]
  const r = rotationAfterMove(sticker, to, up)
  assert.ok(Math.abs(r - (uprightRotation(to, up) + spin)) < 1e-9)
}

// Auto align used to point a tilted top's image uphill, so it swung right
// round as the sticker crossed a dome. Tops now keep one direction.
function testRoundedTopDoesNotSpin() {
  const up = modelUpAxis('stl')
  for (const tilt of [4, 7, 20, 44]) {
    for (const az of [0, 90, 180, 270]) {
      const t = (tilt * Math.PI) / 180
      const a = (az * Math.PI) / 180
      const n: V3 = [Math.sin(t) * Math.cos(a), Math.sin(t) * Math.sin(a), Math.cos(t)]
      const top = stickerUpVector(n, alignedRotation(n, up))
      assert.ok(top[1] > 0.6, `tilt ${tilt} facing ${az}: top ${top} should head toward the back`)
    }
  }
  // Walls still stand upright.
  assert.ok(Math.abs(stickerUpVector([1, 0, 0], alignedRotation([1, 0, 0], up))[2] - 1) < 1e-9)
}

// Auto align off: the image only turns as the surface does.
function testMoveWithoutAutoAlign() {
  const up = modelUpAxis('stl')
  const top: V3 = [0, 0, 1]
  const flat = { normal: top, rotation: 0 }
  const headsAfter = (to: V3) => stickerUpVector(to, rotationAfterMove(flat, to, up, false))
  const close = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]!) < 1e-9)
  assert.ok(close(headsAfter([0, -1, 0]), [0, 0, 1]), 'front wall: upright')
  assert.ok(close(headsAfter([0, 1, 0]), [0, 0, -1]), 'back wall: upside down')
  assert.ok(close(headsAfter([1, 0, 0]), [0, 1, 0]), 'side wall: sideways')
}

testRoundedTopDoesNotSpin()
testMoveWithoutAutoAlign()

function testSizeForAspect() {
  assert.deepEqual(sizeForAspect(20, 2), { width: 20, height: 10 })
  assert.deepEqual(sizeForAspect(20, 0.5), { width: 10, height: 20 })
  assert.deepEqual(sizeForAspect(20, undefined), { width: 20, height: 20 })
  assert.deepEqual(sizeForAspect(20, 0), { width: 20, height: 20 })
}

const tests: [string, () => void][] = [
  ['uprightOnStlWalls', testUprightOnStlWalls],
  ['topAndBottomKeepDefault', testTopAndBottomKeepDefault],
  ['objWallUpright', testObjWallUpright],
  ['moveKeepsSpinRelativeToUpright', testMoveKeepsSpinRelativeToUpright],
  ['sizeForAspect', testSizeForAspect],
]

let failed = 0
for (const [name, fn] of tests) {
  try {
    fn()
    console.log(`ok - ${name}`)
  } catch (err) {
    failed++
    console.error(`fail - ${name}`)
    console.error(err)
  }
}
if (failed) {
  console.error(`${failed} failed`)
  process.exit(1)
}
console.log(`All ${tests.length} passed`)

// A move never leaves the rotation outside (−π, π], even when the spin plus
// the new face's upright angle passes ±180°.
{
  const up = modelUpAxis('stl')
  const faces: V3[] = [[0, -1, 0], [1, 0, 0], [0, 1, 0], [-1, 0, 0], [0.6, -0.6, 0.3]]
  let wrapped = 0
  for (const from of faces) {
    for (const to of faces) {
      const sticker = { normal: from, rotation: uprightRotation(from, up) + 3 }
      const raw = uprightRotation(to, up) + 3
      const r = rotationAfterMove(sticker, to, up)
      assert.ok(r > -Math.PI && r <= Math.PI, `rotation ${r} out of range`)
      if (Math.abs(raw) > Math.PI) wrapped++
    }
  }
  assert.ok(wrapped > 0, 'test should include a case past ±180°')
  console.log('rotation wrap: ok')
}

// New sticker names never repeat one in use, even after a delete.
{
  assert.equal(nextStickerName([]), 'Sticker 1')
  assert.equal(nextStickerName(['Sticker 1', 'Sticker 3']), 'Sticker 4', 'after deleting Sticker 2')
  assert.equal(nextStickerName(['Logo', 'Sticker 2']), 'Sticker 3')
  assert.equal(nextStickerName(['Logo', 'Text']), 'Sticker 3')
  assert.equal(copyStickerName('Logo', ['Logo']), 'Logo copy')
  assert.equal(copyStickerName('Logo', ['Logo', 'Logo copy']), 'Logo copy 2')
  assert.equal(copyStickerName('Logo copy', ['Logo', 'Logo copy']), 'Logo copy 2', 'copy of a copy')
  assert.equal(copyStickerName('Logo copy 2', ['Logo', 'Logo copy', 'Logo copy 2']), 'Logo copy 3')
  console.log('sticker names: ok')
}
