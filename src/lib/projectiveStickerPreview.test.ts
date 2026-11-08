/**
 * Projective preview must keep sulcus walls that mesh-clip nearCorner starved.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import {
  projectivePreviewParams,
  projectiveUvCoverage,
} from './projectiveStickerPreview'
import { ensureBoundsTree } from './stickerProjection'
import type { Sticker } from '../types'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function loadAppScaledStl(rel: string) {
  const file = path.join(root, rel)
  assert.ok(fs.existsSync(file), `missing fixture ${file}`)
  const buf = fs.readFileSync(file)
  const geometry = new STLLoader().parse(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  )
  geometry.computeVertexNormals()
  geometry.center()
  const size = new THREE.Vector3()
  geometry.computeBoundingBox()
  geometry.boundingBox!.getSize(size)
  const scale = 80 / Math.max(size.x, size.y, size.z)
  geometry.scale(scale, scale, scale)
  geometry.computeBoundingBox()
  return geometry
}

function stickerAt(geometry: THREE.BufferGeometry, x: number, z: number): Sticker {
  const bvh = ensureBoundsTree(geometry)
  const ray = new THREE.Ray(new THREE.Vector3(x, 50, z), new THREE.Vector3(0, -1, 0))
  const hit = bvh.raycastFirst(ray, THREE.FrontSide, 0, 120)
  assert.ok(hit?.point, 'placement miss')
  let n = hit!.face?.normal?.clone() ?? new THREE.Vector3(0, 1, 0)
  if (n.y < 0) n.negate()
  return {
    id: 't',
    name: 't',
    imageDataUrl: 'data:,',
    position: hit!.point.toArray() as [number, number, number],
    normal: n.toArray() as [number, number, number],
    width: 20,
    height: 20,
    rotation: Math.PI,
    wrapDeg: 120,
    mode: 'color',
    raiseMm: 0.4,
    shellMm: 0.2,
    maxColors: 8,
    projectRes: 20,
  }
}

function testBrainLeftHemiProjectiveKeepsSulci() {
  const geometry = loadAppScaledStl('public/fixtures/brain_cut.stl')
  const sticker = stickerAt(geometry, -12, 0)
  const params = projectivePreviewParams(geometry, sticker)
  assert.equal(params.oversized, false)
  assert.equal(params.rejectCorners, false, 'brain must not use tray corner gate')
  const coverage = projectiveUvCoverage(geometry, sticker, 28)
  assert.ok(
    coverage > 0.92,
    `projective UV coverage too low on left hemi: ${coverage}`,
  )
  geometry.dispose()
}

function testBrainFissureStillHighCoverage() {
  const geometry = loadAppScaledStl('public/fixtures/brain_cut.stl')
  const sticker = stickerAt(geometry, 0, 0)
  const params = projectivePreviewParams(geometry, sticker)
  assert.equal(params.rejectCorners, false)
  const coverage = projectiveUvCoverage(geometry, sticker, 28)
  // Fissure UV cells often ray into the gap / far medial wall past the band.
  // Require solid coverage of the near surface that does get hit.
  assert.ok(
    coverage > 0.65,
    `projective UV coverage too low on fissure surface: ${coverage}`,
  )
  geometry.dispose()
}

const tests: [string, () => void][] = [
  ['brainLeftHemiProjectiveKeepsSulci', testBrainLeftHemiProjectiveKeepsSulci],
  ['brainFissureStillHighCoverage', testBrainFissureStillHighCoverage],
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
