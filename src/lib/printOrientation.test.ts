import assert from 'node:assert/strict'
import * as THREE from 'three'
import {
  autoOrient,
  upFrom,
  bedContactMm2,
  describeUp,
  effectivePrintUp,
  printRotation,
  scoreStickers,
  type StickerFaceSample,
  type Vec3,
} from './printOrientation.js'

const close = (a: Vec3, b: Vec3) => a.every((v, i) => Math.abs(v - b[i]!) < 1e-6)

/** A patch of sticker cells all facing `normal`. */
function patch(normal: Vec3, mixed: boolean, cells = 100): StickerFaceSample[] {
  return Array.from({ length: cells }, () => ({ normal, area: 0.16, mixed }))
}

// Rotation turns the chosen direction to +Z; none leaves the file alone.
{
  const v = new THREE.Vector3(1, 0, 0).applyQuaternion(printRotation([1, 0, 0]))
  assert.ok(close([v.x, v.y, v.z], [0, 0, 1]))
  assert.ok(printRotation(null).equals(new THREE.Quaternion()))
  assert.deepEqual(effectivePrintUp(null), [0, 0, 1])
}

// Scoring: mixes want to face up; pure filaments are fine on walls; nothing wants to face down.
{
  assert.equal(scoreStickers(patch([0, 0, 1], true), [0, 0, 1]).stickerCost, 0)
  assert.equal(scoreStickers(patch([1, 0, 0], true), [0, 0, 1]).stickerCost, 1)
  assert.equal(scoreStickers(patch([1, 0, 0], false), [0, 0, 1]).stickerCost, 0)
  const down = scoreStickers(patch([0, 0, -1], false), [0, 0, 1])
  assert.ok(down.stickerCost > 0)
  assert.equal(down.downShare, 1)
  assert.equal(scoreStickers([], [0, 0, 1]).mixedUpShare, 1)
}

// Bed contact: a 10 × 20 × 30 box standing on its 10 × 20 end.
{
  const box = new THREE.BoxGeometry(10, 20, 30)
  assert.ok(Math.abs(bedContactMm2(box, [0, 0, 1]) - 200) < 1e-3)
  assert.ok(Math.abs(bedContactMm2(box, [1, 0, 0]) - 600) < 1e-3)
  box.dispose()
}

// A mixed sticker on the box's +X side: auto orient lays the box down so it faces up.
{
  const box = new THREE.BoxGeometry(10, 20, 30)
  const result = autoOrient({
    geometry: box,
    samples: patch([1, 0, 0], true),
    stickerNormals: [[1, 0, 0]],
    current: null,
  })
  assert.ok(close(result.up, [1, 0, 0]), `got ${result.up}`)
  assert.equal(result.unchanged, false)
  assert.equal(result.mixedUpShare, 1)
  assert.equal(result.smallBedContact, false)
  assert.equal(describeUp(result.up), '+X')
  box.dispose()
}

// Pure-filament sticker on a wall: nothing to gain, so it keeps the file's way up.
{
  const box = new THREE.BoxGeometry(10, 20, 30)
  const result = autoOrient({
    geometry: box,
    samples: patch([1, 0, 0], false),
    stickerNormals: [[1, 0, 0]],
    current: null,
  })
  assert.ok(close(result.up, [0, 0, 1]), `got ${result.up}`)
  assert.equal(result.unchanged, true)
  assert.equal(result.downShare, 0)
  box.dispose()
}

// A tilted sticker on a sphere: it may pick the sticker's own normal, and flags the tiny bed contact.
{
  const sphere = new THREE.SphereGeometry(20, 32, 16)
  const n = new THREE.Vector3(1, 1, 0).normalize()
  const normal: Vec3 = [n.x, n.y, n.z]
  const result = autoOrient({ geometry: sphere, samples: patch(normal, true), stickerNormals: [normal], current: null })
  assert.equal(result.mixedUpShare, 1)
  assert.equal(result.smallBedContact, true)
  sphere.dispose()
}

// A chosen direction: the file's own up is stored as null.
assert.equal(upFrom([0, 0, 3]), null)
assert.deepEqual(upFrom([2, 0, 0]), [1, 0, 0])

console.log('printOrientation.test.ts: ok')
