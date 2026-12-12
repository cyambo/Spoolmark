import assert from 'node:assert/strict'
import * as THREE from 'three'
import { ensureManifoldGeometry } from './manifold.ts'
import { normalizeStickerMode } from './stickerFrame.ts'

async function testBoxIsManifold() {
  const box = new THREE.BoxGeometry(10, 4, 2)
  const { geometry, merged } = await ensureManifoldGeometry(box, 'box')
  box.dispose()
  assert.ok(geometry.getAttribute('position').count >= 3)
  assert.equal(typeof merged, 'boolean')
  geometry.dispose()
}

async function testOpenMeshFails() {
  // Single triangle — open surface, not a solid.
  const geo = new THREE.BufferGeometry()
  geo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
  )
  await assert.rejects(() => ensureManifoldGeometry(geo, 'open-tri'), /manifold|watertight/i)
  geo.dispose()
}

function testNormalizeModes() {
  assert.equal(normalizeStickerMode('color'), 'color')
  assert.equal(normalizeStickerMode('raise'), 'raise')
  assert.equal(normalizeStickerMode('inset'), 'inset')
  // The old recess mode was a shell sunk into the surface: that is inset now.
  assert.equal(normalizeStickerMode('recess'), 'inset')
  assert.equal(normalizeStickerMode('combined'), 'raise')
}

async function main() {
  testNormalizeModes()
  await testBoxIsManifold()
  await testOpenMeshFails()
  console.log('manifold.test.ts: ok')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
