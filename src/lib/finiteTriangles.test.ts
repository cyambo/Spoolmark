import assert from 'node:assert/strict'
import * as THREE from 'three'
import { finiteTriangles } from './finiteTriangles'
import { prepareModelGeometry } from './loadModelGeometry'

const geometry = (values: number[]) => {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(values), 3))
  return g
}
const good = [0, 0, 0, 1, 0, 0, 0, 1, 0]
const bad = [NaN, 0, 0, 1, 0, 0, 0, 0, Infinity]

const clean = geometry(good)
assert.equal(finiteTriangles(clean).geometry, clean, 'a sound mesh is left as it is')

const mixed = finiteTriangles(geometry([...bad, ...good]))
assert.equal(mixed.kept, 1)
assert.equal(mixed.dropped, 1)
assert.deepEqual([...mixed.geometry.getAttribute('position').array], good)

assert.equal(finiteTriangles(geometry(bad)).kept, 0)

// Loading counts them as removed, and the model's box stays a real one.
const prepared = prepareModelGeometry(geometry([...bad, ...good]))
assert.ok(prepared.repair.removedTriangles >= 1)
assert.ok(Number.isFinite(prepared.geometry.boundingBox!.max.x))

console.log('finiteTriangles.test.ts passed')
