import assert from 'node:assert/strict'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { ensureBoundsTree } from './boundsTree'
import { scaleGeometry } from './modelScale'
import { prepareStickerSurface, stickerSurface } from './outerSurface'
import { cellSolid, projectStickerField, type ProjectionTarget } from './stickerProjection'

const box = (w: number, d: number, h: number, x = 0, y = 0, z = 0) =>
  new THREE.BoxGeometry(w, d, h).translate(x, y, z).toNonIndexed()

function insideOut(g: THREE.BufferGeometry) {
  const pos = g.getAttribute('position')
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i)
    b.fromBufferAttribute(pos, i + 1)
    pos.setXYZ(i, b.x, b.y, b.z)
    pos.setXYZ(i + 1, a.x, a.y, a.z)
  }
  g.computeVertexNormals()
  return g
}

function volume(g: THREE.BufferGeometry) {
  const pos = g.getAttribute('position')
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  let v = 0
  for (let i = 0; i < pos.count; i += 3) {
    v += a.fromBufferAttribute(pos, i).dot(b.fromBufferAttribute(pos, i + 1).cross(c.fromBufferAttribute(pos, i + 2)))
  }
  return v / 6
}

const sticker = (mapping: 'project' | 'wrap', over: Partial<ProjectionTarget> = {}): ProjectionTarget => ({
  position: [0, 0, 2],
  normal: [0, 0, 1],
  rotation: 0,
  width: 24,
  height: 16,
  mapping,
  ...over,
})

/** Model: a 40 × 40 × 4 plate with a 6 mm block sunk 3 mm into it, standing 3 mm proud. */
const plateAndBlock = () => mergeGeometries([box(40, 40, 4), box(6, 6, 6, 8, 0, 2)], false)!

async function testCoversWhereBodiesMeet() {
  for (const mapping of ['project', 'wrap'] as const) {
    const model = plateAndBlock()
    await prepareStickerSurface(model)
    const field = projectStickerField(model, sticker(mapping), 120, 80)
    let onTop = 0
    for (const hit of field.hits) {
      if (!hit) continue
      const { x, y, z } = hit.point
      const inBlock = x > 5.01 && x < 10.99 && Math.abs(y) < 2.99
      assert.ok(!inBlock || z > 4.99, `${mapping}: inside the block at ${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`)
      assert.ok(z > 1.99, `${mapping}: below the plate's top at z ${z.toFixed(2)}`)
      if (z > 4.99) onTop++
    }
    assert.ok(onTop > 200, `${mapping}: only ${onTop} samples on top of the block`)
    let solid = 0
    for (let y = 0; y < 80; y++) for (let x = 0; x < 120; x++) if (cellSolid(field, x, y)) solid++
    assert.ok(solid / 9600 > 0.8, `${mapping}: only ${((solid / 9600) * 100).toFixed(0)}% prints`)
  }
}

/** The same as one body: joining changes nothing about where a sticker lies. */
async function testOneBodyIsLeftAlone() {
  const model = box(40, 40, 4)
  await prepareStickerSurface(model)
  assert.equal(stickerSurface(model), model)
}

/** A sealed hollow goes under; a part whose faces all point inwards is still a part. */
async function testInsideOutBodies() {
  const hollow = mergeGeometries([box(20, 20, 20), insideOut(box(5, 5, 5))], false)!
  await prepareStickerSurface(hollow)
  assert.ok(Math.abs(volume(stickerSurface(hollow)) - 8000) < 1)
  const flipped = mergeGeometries([box(20, 20, 20), insideOut(box(10, 10, 10, 12, 0, 0))], false)!
  await prepareStickerSurface(flipped)
  assert.ok(Math.abs(volume(stickerSurface(flipped)) - (8000 + 700)) < 1, `volume ${volume(stickerSurface(flipped))}`)
}

/** An open sheet can't be joined, but still takes a sticker. */
async function testOpenBodyStays() {
  const sheet = new THREE.PlaneGeometry(20, 20).translate(60, 0, 5).toNonIndexed()
  const model = mergeGeometries([plateAndBlock(), sheet], false)!
  await prepareStickerSurface(model)
  const field = projectStickerField(model, sticker('wrap', { position: [60, 0, 5], width: 10, height: 10 }), 40, 40)
  assert.equal(field.coverage, 1)
}

async function testFollowsModelScale() {
  const model = plateAndBlock()
  await prepareStickerSurface(model)
  const twice = scaleGeometry(model, 2)
  assert.notEqual(stickerSurface(twice), twice)
  assert.ok(Math.abs(volume(stickerSurface(twice)) - 8 * volume(stickerSurface(model))) < 1)
}

/**
 * A model far finer than any sticker: the needless detail is left out of the
 * surface, and what is laid on it still lies on the model itself.
 */
async function testFineModelIsSimplified() {
  const flat = new THREE.BoxGeometry(40, 40, 4, 120, 120, 2).toNonIndexed()
  const round = new THREE.SphereGeometry(20, 300, 150).toNonIndexed()
  for (const [name, model, target, most] of [
    ['box', flat, sticker('wrap'), 100],
    ['ball', round, sticker('wrap', { position: [0, 0, 20] }), 45_000],
  ] as const) {
    await prepareStickerSurface(model)
    const faces = stickerSurface(model).getAttribute('position').count / 3
    assert.ok(faces <= most, `${name}: ${faces} faces left of ${model.getAttribute('position').count / 3}`)
    const field = projectStickerField(model, target, 96, 64)
    assert.ok(field.coverage > 0.99, `${name}: coverage ${field.coverage}`)
    const bvh = ensureBoundsTree(model)
    for (const hit of field.hits) {
      if (hit) assert.ok(bvh.closestPointToPoint(hit.point)!.distance < 1e-4, `${name}: off the model`)
    }
  }
  // Scaled up, the slack in finding the model again grows with it.
  const big = scaleGeometry(round, 25)
  const field = projectStickerField(big, sticker('wrap', { position: [0, 0, 500], width: 600, height: 400 }), 48, 32)
  const bvh = ensureBoundsTree(big)
  for (const hit of field.hits) if (hit) assert.ok(bvh.closestPointToPoint(hit.point)!.distance < 1e-2)
}

for (const test of [
  testCoversWhereBodiesMeet,
  testOneBodyIsLeftAlone,
  testInsideOutBodies,
  testOpenBodyStays,
  testFollowsModelScale,
  testFineModelIsSimplified,
]) {
  await test()
  console.log(`ok - ${test.name}`)
}
