import assert from 'node:assert/strict'
import * as THREE from 'three'
import { ensureManifoldGeometry, unionManifoldGeometries } from './manifold.ts'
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
  // A part Spoolmark built is our bug; only the user's model gets repair advice.
  await assert.rejects(
    () => ensureManifoldGeometry(geo, 'open-tri'),
    (err: Error) => /Spoolmark bug/.test(err.message) && !/repair/i.test(err.message),
  )
  await assert.rejects(
    () => ensureManifoldGeometry(geo, 'open-tri', 'model'),
    (err: Error) => /repairing the model/.test(err.message) && !/Spoolmark bug/.test(err.message),
  )
  geo.dispose()
}

async function testUnionJoinsSolids() {
  // Two overlapping boxes and one apart: one part, overlap fused.
  const make = (x: number) => {
    const b = new THREE.BoxGeometry(2, 2, 2)
    b.translate(x, 0, 0)
    return b
  }
  const parts = [make(0), make(1), make(10)]
  const solids = []
  for (const p of parts) solids.push((await ensureManifoldGeometry(p, 'box')).geometry)
  const joined = await unionManifoldGeometries(solids, 'group')
  const { geometry: checked } = await ensureManifoldGeometry(joined, 'joined')
  checked.computeBoundingBox()
  assert.ok(Math.abs(checked.boundingBox!.min.x + 1) < 1e-4)
  assert.ok(Math.abs(checked.boundingBox!.max.x - 11) < 1e-4)
  // Volume: the overlapping pair is 3×2×2 = 12, the far box 8.
  const pos = checked.getAttribute('position')
  const idx = checked.index!
  let vol = 0
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  for (let i = 0; i < idx.count; i += 3) {
    a.fromBufferAttribute(pos, idx.getX(i))
    b.fromBufferAttribute(pos, idx.getX(i + 1))
    c.fromBufferAttribute(pos, idx.getX(i + 2))
    vol += a.dot(b.clone().cross(c)) / 6
  }
  assert.ok(Math.abs(vol - 20) < 1e-3, `union volume ${vol}`)
  for (const g of [...parts, ...solids, joined, checked]) g.dispose()
}

function testNormalizeModes() {
  // Old colour stickers open as On top (raise).
  assert.equal(normalizeStickerMode('color'), 'raise')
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
  await testUnionJoinsSolids()
  console.log('manifold.test.ts: ok')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
