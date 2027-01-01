import assert from 'node:assert/strict'
import * as THREE from 'three'
import { resized, scaleFactor, stickerHandleShape, turnAngle, turned } from './stickerHandles.ts'
import { SIZE_MAX, SIZE_MIN } from './stickerSize.ts'

const base = { rotation: 0, mode: 'raise' as const, raiseMm: 0.4 }

// On a cylinder (radius 20, axis Z) the outline of a wrap follows the surface.
{
  const geo = new THREE.CylinderGeometry(20, 20, 60, 256, 1).rotateX(Math.PI / 2).toNonIndexed()
  const shape = stickerHandleShape(geo, {
    ...base,
    position: [20, 0, 0],
    normal: [1, 0, 0],
    // Width round the cylinder, the image's top toward +Z.
    rotation: Math.PI / 2,
    width: 30,
    height: 20,
    mapping: 'wrap',
  })
  for (const p of [...shape.outline, ...shape.corners]) {
    assert.ok(p)
    assert.ok(Math.abs(Math.hypot(p.point.x, p.point.y) - 20.45) < 0.1, 'on the surface, above the top')
  }
  // 30 mm round a 20 mm radius: each side is 15 mm of arc from the center.
  const [topLeft, topRight, bottomRight] = shape.corners
  assert.ok(Math.abs(Math.abs(Math.atan2(topLeft!.point.y, topLeft!.point.x)) - 0.75) < 0.02)
  assert.ok(topLeft!.point.z > 9 && bottomRight!.point.z < -9)
  assert.ok(topLeft!.point.distanceTo(topRight!.point) > 20)
  assert.ok(shape.top && shape.top.at.point.z > shape.top.below.point.z)
}

// A sticker bigger than the face it is on: the corners come in onto the model.
{
  const geo = new THREE.BoxGeometry(20, 20, 20).toNonIndexed()
  const shape = stickerHandleShape(geo, {
    ...base,
    position: [0, 0, 10],
    normal: [0, 0, 1],
    width: 40,
    height: 40,
    mapping: 'project',
  })
  assert.ok(shape.outline.some((p) => !p))
  for (const corner of shape.corners) {
    assert.ok(corner)
    assert.ok(Math.abs(corner.point.x) <= 10.01 && Math.abs(corner.point.y) <= 10.01)
  }
}

// Scaling: twice as far from the center is twice the size.
{
  const c = { x: 100, y: 100 }
  assert.equal(scaleFactor(c, { x: 150, y: 100 }, { x: 200, y: 100 }), 2)
  assert.equal(scaleFactor(c, { x: 150, y: 100 }, { x: 100, y: 125 }), 0.5)
  // Grabbed on the center: a small move doesn't blow the sticker up.
  assert.ok(scaleFactor(c, c, { x: 112, y: 100 }) <= 1.5)
  assert.deepEqual(resized(20, 10, 1.5), { width: 30, height: 15 })
  assert.equal(resized(20, 10, 0).height, SIZE_MIN)
  assert.equal(resized(20, 10, 1000).width, SIZE_MAX)
}

// Turning: the angle on the touching plane, however it is looked at.
{
  const center = new THREE.Vector3(0, 0, 5)
  const normal = new THREE.Vector3(0, 0, 1)
  const eye = new THREE.Vector3(40, -30, 60)
  const ray = (x: number, y: number) =>
    new THREE.Ray(eye, new THREE.Vector3(x, y, 5).sub(eye).normalize())
  const by = turnAngle(center, normal, ray(10, 0), ray(0, 10))
  assert.ok(by !== null && Math.abs(by - Math.PI / 2) < 1e-9)
  const edgeOn = new THREE.Ray(new THREE.Vector3(50, 0, 5), new THREE.Vector3(-1, 0, 0))
  assert.equal(turnAngle(center, normal, edgeOn, ray(0, 10)), null)

  const deg = (r: number) => Math.round((r * 180) / Math.PI)
  assert.equal(deg(turned(0, (22 * Math.PI) / 180, false)), 22)
  assert.equal(deg(turned(0, (22 * Math.PI) / 180, true)), 15)
  assert.equal(deg(turned(Math.PI, Math.PI / 2, false)), -90)
}

console.log('stickerHandles tests passed')
