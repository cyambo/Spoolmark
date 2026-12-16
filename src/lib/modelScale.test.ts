import assert from 'node:assert/strict'
import * as THREE from 'three'
import type { Sticker } from '../types'
import {
  bedPlacement,
  clampModelScale,
  MODEL_SCALE_MAX,
  MODEL_SCALE_MIN,
  scaleGeometry,
  scalePercent,
  scaleStickers,
} from './modelScale'

const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps

// Clamp: bad input means 100 %, limits hold.
{
  assert.equal(clampModelScale(Number.NaN), 1)
  assert.equal(clampModelScale(0), 1)
  assert.equal(clampModelScale(-2), 1)
  assert.equal(clampModelScale(1e-6), MODEL_SCALE_MIN)
  assert.equal(clampModelScale(1e6), MODEL_SCALE_MAX)
  assert.equal(clampModelScale(1.5), 1.5)
  assert.equal(scalePercent(1.23456), 123.5)
}

// Stickers move and resize with the model; physical settings stay.
{
  const s = {
    id: 'a',
    name: 'A',
    imageDataUrl: '',
    position: [10, -4, 2],
    normal: [0, 0, 1],
    rotation: 0.3,
    width: 20,
    height: 10,
    mode: 'raise',
    raiseMm: 0.4,
    shellMm: 0.4,
    maxColors: 8,
    cellMm: 0.4,
  } as Sticker
  const [out] = scaleStickers([s], 2)
  assert.deepEqual(out.position, [20, -8, 4])
  assert.equal(out.width, 40)
  assert.equal(out.height, 20)
  assert.equal(out.raiseMm, 0.4)
  assert.equal(out.cellMm, 0.4)
  assert.deepEqual(out.normal, [0, 0, 1])
  assert.deepEqual(s.position, [10, -4, 2], 'input untouched')
  // Scaling back restores the sticker.
  const [back] = scaleStickers([out], 0.5)
  assert.deepEqual(back.position, s.position)
  assert.equal(back.width, s.width)
}

// Geometry scales about the origin; 1 keeps the same geometry.
{
  const g = new THREE.BoxGeometry(10, 20, 30)
  g.translate(5, 10, 15)
  assert.equal(scaleGeometry(g, 1), g)
  const big = scaleGeometry(g, 2)
  assert.notEqual(big, g)
  const box = big.boundingBox!
  assert.ok(near(box.min.x, 0) && near(box.max.x, 20))
  assert.ok(near(box.max.y, 40) && near(box.max.z, 60))
  g.computeBoundingBox()
  assert.ok(near(g.boundingBox!.max.z, 30), 'source geometry untouched')
}

// Bed placement: file +Z up = the model's own box.
{
  const g = new THREE.BoxGeometry(10, 20, 30)
  g.translate(100, 0, 5)
  const p = bedPlacement(g, null)
  assert.ok(near(p.center[0], 100) && near(p.center[1], 0))
  assert.ok(near(p.floorZ, -10))
  assert.deepEqual(p.size.map((n) => Math.round(n)), [10, 20, 30])
  assert.ok(near(p.rotation.w, 1), 'no turn')
}

// Printed on its side (file +X up): the bed lies under the file's -X face.
{
  const g = new THREE.BoxGeometry(10, 20, 30)
  const p = bedPlacement(g, [1, 0, 0])
  assert.ok(near(p.size[2], 10), 'height is the file X extent')
  assert.ok(near(p.floorZ, -5))
  // The print frame's +Z, turned back, is the file's +X.
  const up = new THREE.Vector3(0, 0, 1).applyQuaternion(p.rotation)
  assert.ok(near(up.x, 1) && near(up.y, 0) && near(up.z, 0))
}

console.log('modelScale tests passed')
