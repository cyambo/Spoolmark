import assert from 'node:assert/strict'
import * as THREE from 'three'
import {
  buildProjectedPatch,
  buildProjectedShell,
  projectStickerField,
} from './stickerProjection'
import { twistedSpiralCylinder } from './sampleSpiral'

function cube() {
  const geometry = new THREE.BoxGeometry(20, 20, 20)
  geometry.computeVertexNormals()
  return geometry
}

function testFrontFaceCoverage() {
  const geometry = cube()
  const field = projectStickerField(
    geometry,
    {
      position: [0, 0, 10],
      normal: [0, 0, 1],
      rotation: 0,
      width: 8,
      height: 8,
      wrapDeg: 80,
    },
    8,
    8,
  )
  assert.ok(field.coverage > 0.95, `coverage ${field.coverage}`)
  const patch = buildProjectedPatch(field, 0.05)
  assert.ok(patch)
  patch!.computeBoundingBox()
  const size = new THREE.Vector3()
  patch!.boundingBox!.getSize(size)
  assert.ok(size.x > 6, `size.x ${size.x}`)
  assert.ok(size.y > 6, `size.y ${size.y}`)
  assert.ok(size.z < 1.2, `size.z ${size.z}`)
  geometry.dispose()
  patch!.dispose()
}

function testWrapsOntoNeighborFace() {
  const geometry = cube()
  const field = projectStickerField(
    geometry,
    {
      position: [9, 0, 10],
      normal: [0, 0, 1],
      rotation: 0,
      width: 8,
      height: 8,
      wrapDeg: 80,
    },
    10,
    10,
  )
  assert.ok(field.coverage > 0.95, `coverage ${field.coverage}`)
  const zs = field.hits.filter((h): h is NonNullable<typeof h> => !!h).map((h) => h.point.z)
  assert.ok(Math.min(...zs) < 9.4, `min z ${Math.min(...zs)}`)
  geometry.dispose()
}

function testShellHasVolume() {
  const geometry = cube()
  const field = projectStickerField(
    geometry,
    {
      position: [0, 0, 10],
      normal: [0, 0, 1],
      rotation: 0,
      width: 8,
      height: 6,
      wrapDeg: 80,
    },
    8,
    6,
  )
  const shell = buildProjectedShell(field, 0.02, 0.4)
  assert.ok(shell)
  assert.ok((shell!.getAttribute('position')?.count ?? 0) > 24)
  geometry.dispose()
  shell!.dispose()
}

function testSpiralStaysOnSurface() {
  const geometry = twistedSpiralCylinder()
  // Place on the +Z flank of the fluted cylinder (axis = Y).
  const field = projectStickerField(
    geometry,
    {
      position: [0, 0, 10],
      normal: [0, 0, 1],
      rotation: 0,
      width: 10,
      height: 10,
      wrapDeg: 80,
    },
    12,
    12,
  )
  assert.ok(field.coverage > 0.7, `spiral coverage ${field.coverage}`)
  for (const hit of field.hits) {
    if (!hit) continue
    // Tube lives in XZ around Y; radial distance from Y axis should stay near the flutes.
    const r = Math.hypot(hit.point.x, hit.point.z)
    assert.ok(r > 4 && r < 14, `radius ${r}`)
  }
  geometry.dispose()
}

function testDoesNotCapTorusHole() {
  const geometry = new THREE.TorusGeometry(10, 3.2, 24, 48)
  geometry.computeVertexNormals()
  const field = projectStickerField(
    geometry,
    {
      position: [13.2, 0, 0],
      normal: [1, 0, 0],
      rotation: 0,
      width: 28,
      height: 18,
      wrapDeg: 140,
    },
    24,
    16,
  )
  const hits = field.hits.filter((h): h is NonNullable<typeof h> => !!h)
  assert.ok(hits.length > 20, `hits ${hits.length}`)
  assert.ok(Math.min(...hits.map((h) => h.point.x)) > 0, 'should stay on outer tube')

  const patch = buildProjectedPatch(field, 0.04)
  assert.ok(patch)
  const pos = patch!.getAttribute('position')!
  let holeVerts = 0
  for (let i = 0; i < pos.count; i++) {
    const radial = Math.hypot(pos.getX(i), pos.getY(i))
    if (radial < 6.5 && Math.abs(pos.getZ(i)) < 1.5) holeVerts += 1
  }
  assert.equal(holeVerts, 0, `membraned torus hole with ${holeVerts} verts`)
  geometry.dispose()
  patch!.dispose()
}

const tests: [string, () => void][] = [
  ['frontFaceCoverage', testFrontFaceCoverage],
  ['wrapsOntoNeighborFace', testWrapsOntoNeighborFace],
  ['shellHasVolume', testShellHasVolume],
  ['spiralStaysOnSurface', testSpiralStaysOnSurface],
  ['doesNotCapTorusHole', testDoesNotCapTorusHole],
]

let failed = 0
for (const [name, fn] of tests) {
  try {
    fn()
    console.log(`ok - ${name}`)
  } catch (err) {
    failed++
    console.error(`fail - ${name}`)
    console.error(err)
  }
}
if (failed) {
  console.error(`${failed} failed`)
  process.exit(1)
}
console.log(`All ${tests.length} passed`)
