import assert from 'node:assert/strict'
import * as THREE from 'three'
import { cubeRegion, orientationFacing, viewDirection } from './viewOrientation'

const close = (a: THREE.Vector3, b: THREE.Vector3, msg: string) =>
  assert.ok(a.distanceTo(b) < 1e-6, `${msg}: got ${a.toArray()} want ${b.toArray()}`)

function screenUp() {
  const v = viewDirection()
  return new THREE.Vector3(0, 1, 0).addScaledVector(v, -v.y).normalize()
}

function testEveryRegionFacesCamera() {
  const v = viewDirection()
  for (const x of [-1, 0, 1])
    for (const y of [-1, 0, 1])
      for (const z of [-1, 0, 1]) {
        if (!x && !y && !z) continue
        const d = new THREE.Vector3(x, y, z)
        const q = orientationFacing(d)
        close(d.clone().normalize().applyQuaternion(q), v, `dir ${[x, y, z]} faces camera`)
      }
}

function testFrontKeepsTopUp() {
  const q = orientationFacing(new THREE.Vector3(0, 0, 1))
  close(new THREE.Vector3(0, 1, 0).applyQuaternion(q), screenUp(), 'front view: top is screen-up')
}

function testTopViewPutsBackUp() {
  const q = orientationFacing(new THREE.Vector3(0, 1, 0))
  close(new THREE.Vector3(0, 0, -1).applyQuaternion(q), screenUp(), 'top view: back is screen-up')
}

function testCubeRegion() {
  const n = new THREE.Vector3(0, 0, 1)
  close(cubeRegion(new THREE.Vector3(0, 0, 0.5), n), new THREE.Vector3(0, 0, 1), 'face centre')
  close(cubeRegion(new THREE.Vector3(0.45, 0, 0.5), n), new THREE.Vector3(1, 0, 1), 'edge')
  close(cubeRegion(new THREE.Vector3(-0.45, 0.45, 0.5), n), new THREE.Vector3(-1, 1, 1), 'corner')
}

testEveryRegionFacesCamera()
testFrontKeepsTopUp()
testTopViewPutsBackUp()
testCubeRegion()
console.log('viewOrientation tests passed')
