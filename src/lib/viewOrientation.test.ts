import assert from 'node:assert/strict'
import * as THREE from 'three'
import { cubeRegion, fitZoom, homeOrientation, numpadTurn, oppositeView, orientationFacing, startViewTween, stepViewTween, viewDirection } from './viewOrientation'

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
  close(cubeRegion(new THREE.Vector3(0, 0, 0.5), n), new THREE.Vector3(0, 0, 1), 'face center')
  close(cubeRegion(new THREE.Vector3(0.45, 0, 0.5), n), new THREE.Vector3(1, 0, 1), 'edge')
  close(cubeRegion(new THREE.Vector3(-0.45, 0.45, 0.5), n), new THREE.Vector3(-1, 1, 1), 'corner')
}

testEveryRegionFacesCamera()
testFrontKeepsTopUp()
testTopViewPutsBackUp()
testCubeRegion()
// A turn reports every step that moved, so the on-demand view draws each one.
{
  const group = new THREE.Object3D()
  assert.equal(stepViewTween(group), false, 'nothing turning')
  startViewTween(group, orientationFacing(new THREE.Vector3(1, 0, 0)), 100)
  const now = performance.now()
  assert.equal(stepViewTween(group, now + 50), true, 'part way')
  assert.equal(stepViewTween(group, now + 200), true, 'the last step')
  assert.equal(stepViewTween(group, now + 300), false, 'done')
}

console.log('viewOrientation tests passed')

// Numpad orbits: six 15° steps make a quarter turn, moving the camera the named way.
{
  const step = Math.PI / 12
  const facing = (q: THREE.Quaternion, local: THREE.Vector3, msg: string) =>
    close(local.clone().applyQuaternion(q), viewDirection(), msg)
  const front = orientationFacing(new THREE.Vector3(0, 0, 1))
  let q = front
  for (let i = 0; i < 6; i++) q = numpadTurn(q, { orbitX: 1 }, step)
  facing(q, new THREE.Vector3(1, 0, 0), 'orbit right from front shows the right side')
  q = front
  for (let i = 0; i < 6; i++) q = numpadTurn(q, { orbitX: -1 }, step)
  facing(q, new THREE.Vector3(-1, 0, 0), 'orbit left from front shows the left side')
  q = front
  for (let i = 0; i < 6; i++) q = numpadTurn(q, { orbitY: 1 }, step)
  facing(q, new THREE.Vector3(0, 1, 0), 'orbit up from front shows the top')
  facing(oppositeView(front), new THREE.Vector3(0, 0, -1), 'opposite of front is the back')
  const top = orientationFacing(new THREE.Vector3(0, 1, 0))
  facing(oppositeView(top), new THREE.Vector3(0, -1, 0), 'opposite of top is the bottom')
  // Roll keeps the same side toward the camera
  facing(numpadTurn(front, { roll: 1 }, step), new THREE.Vector3(0, 0, 1), 'roll keeps the view side')
}

// A model opens turned so that three of its sides show, and zoomed to fit.
{
  const q = homeOrientation()
  const toward = (v: THREE.Vector3) => v.applyQuaternion(q).dot(viewDirection())
  assert.ok(toward(new THREE.Vector3(0, 1, 0)) > 0.5, 'top shows')
  assert.ok(toward(new THREE.Vector3(0, 0, 1)) > 0.5, 'front shows')
  assert.ok(Math.abs(toward(new THREE.Vector3(1, 0, 0))) > 0.2, 'a side shows')
  const cube = (half: number) =>
    [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => new THREE.Vector3(x, y, z).multiplyScalar(half))))
  const zoom = fitZoom(cube(40), q, 1.4)
  assert.ok(zoom < 1, 'a cube the size of the view is shrunk')
  assert.ok(Math.abs(fitZoom(cube(20), q, 1.4) - zoom * 2) < 0.05, 'half the model, twice the zoom')
  assert.ok(fitZoom(cube(40), q, 0.5) < zoom, 'a narrow view zooms out further')
  assert.equal(fitZoom([], q, 1), 1)
}
console.log('viewOrientation fit: ok')
