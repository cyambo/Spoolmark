import assert from 'node:assert/strict'
import * as THREE from 'three'
import { gltfExportMatrix } from './exportGlb'

const near = (a: THREE.Vector3, b: [number, number, number]) =>
  a.toArray().every((v, i) => Math.abs(v - b[i]!) < 1e-12)

// STL (Z-up, mm): a point 48 mm up ends up 0.048 m up glTF's +Y.
{
  const m = gltfExportMatrix('z')
  assert.ok(near(new THREE.Vector3(0, 0, 48).applyMatrix4(m), [0, 0.048, 0]), 'Z-up → +Y')
  assert.ok(near(new THREE.Vector3(60, 0, 0).applyMatrix4(m), [0.06, 0, 0]), 'X stays X')
  // Right-handed both ways: +Y (file) becomes −Z (glTF), not a mirror image.
  assert.ok(near(new THREE.Vector3(0, 10, 0).applyMatrix4(m), [0, 0, -0.01]))
  assert.ok(m.determinant() > 0, 'no mirroring (faces keep their winding)')
}

// OBJ (already Y-up): units only.
{
  const m = gltfExportMatrix('y')
  assert.ok(near(new THREE.Vector3(1, 2, 3).applyMatrix4(m), [0.001, 0.002, 0.003]))
}

console.log('exportGlb.test.ts: ok')
