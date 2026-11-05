import assert from 'node:assert/strict'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  createProjectiveStickerMaterial,
  projectivePreviewParams,
} from './projectiveStickerPreview'

function testParamsReachGrooveFloors() {
  const width = 48
  const depth = 28
  const segW = 56
  const segD = 32
  const positions: number[] = []
  const indices: number[] = []
  for (let j = 0; j <= segD; j++) {
    for (let i = 0; i <= segW; i++) {
      const u = i / segW
      const v = j / segD
      const x = (u - 0.5) * width
      const z = (v - 0.5) * depth
      const y = 4 * Math.cos(u * Math.PI * 5)
      positions.push(x, y, z)
    }
  }
  for (let j = 0; j < segD; j++) {
    for (let i = 0; i < segW; i++) {
      const a = j * (segW + 1) + i
      const b = a + 1
      const c = a + (segW + 1)
      const d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()

  const params = projectivePreviewParams(geometry, {
    position: [0, 4, 0],
    normal: [0, 1, 0],
    rotation: 0,
    width: 28,
    height: 14,
    wrapDeg: 120,
  })
  assert.ok(params.maxSurfaceDepth > 5, `maxSurfaceDepth ${params.maxSurfaceDepth}`)
  assert.ok(params.ridgeAllowance > 2)

  const map = new THREE.Texture()
  const mat = createProjectiveStickerMaterial(params, map)
  assert.equal(mat.uniforms.maxSurfaceDepth.value, params.maxSurfaceDepth)
  assert.ok(mat.transparent)
  assert.equal(mat.depthFunc, THREE.AlwaysDepth)
  mat.dispose()
  map.dispose()
  geometry.dispose()
}

function testHollowTubeKeepsShallowBand() {
  const outer = 20
  const inner = 16
  const height = 36
  const outerShell = new THREE.CylinderGeometry(outer, outer, height, 48, 20, true)
  const innerShell = new THREE.CylinderGeometry(inner, inner, height, 48, 20, true)
  outerShell.computeVertexNormals()
  innerShell.scale(-1, 1, 1)
  innerShell.computeVertexNormals()
  const merged = mergeGeometries([outerShell, innerShell], false)
  outerShell.dispose()
  innerShell.dispose()
  assert.ok(merged)
  merged!.computeVertexNormals()

  const params = projectivePreviewParams(merged!, {
    position: [0, 0, outer],
    normal: [0, 0, 1],
    rotation: 0,
    width: 14,
    height: 14,
    wrapDeg: 80,
  })
  // Must stay shallower than the wall thickness so the shader won't paint the inner wall.
  assert.ok(
    params.maxSurfaceDepth < outer - inner,
    `maxSurfaceDepth ${params.maxSurfaceDepth} vs wall ${outer - inner}`,
  )
  merged!.dispose()
}

const tests: [string, () => void][] = [
  ['paramsReachGrooveFloors', testParamsReachGrooveFloors],
  ['hollowTubeKeepsShallowBand', testHollowTubeKeepsShallowBand],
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
