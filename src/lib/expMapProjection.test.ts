/**
 * ExpMap (geodesic) projection must cover brain folds that planar projectors shred.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import {
  buildExpMapPatch,
  computeExpMapUVs,
  expMapUvCoverage,
} from './expMapProjection'
import { buildProjectedPreviewPatch } from './projectedStickers'
import { ensureBoundsTree, projectionFrame, stickerWrapDeg } from './stickerProjection'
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

async function testBrainLeftHemiExpMapDense() {
  const geometry = loadAppScaledStl('public/fixtures/brain_cut.stl')
  const sticker = stickerAt(geometry, -12, 0)
  const frame = projectionFrame(sticker)
  const { visited, uvs } = computeExpMapUVs(geometry, frame, stickerWrapDeg(sticker))
  assert.ok(visited > 200, `ExpMap visited too few verts ${visited}`)

  let finite = 0
  for (let i = 0; i < uvs.length; i += 2) {
    if (Number.isFinite(uvs[i]) && Number.isFinite(uvs[i + 1])) finite++
  }
  assert.ok(finite > 150, `finite UVs ${finite}`)

  const coverage = expMapUvCoverage(geometry, sticker, 28)
  assert.ok(
    coverage > 0.85,
    `ExpMap UV coverage too low on left hemi: ${coverage}`,
  )

  const patch = buildExpMapPatch(geometry, sticker, 0.12)
  assert.ok(patch)
  // Full UV grid membrane (default 64 → 65² verts).
  const verts = patch!.getAttribute('position')!.count
  assert.ok(verts >= 56 * 56, `membrane too sparse ${verts}`)
  const idxCount = patch!.getIndex()?.count ?? 0
  assert.ok(idxCount >= 56 * 56 * 2 * 3, `membrane too few tris ${idxCount / 3}`)

  // Must wrap ridges (not a floating card) without cliff tears.
  const pos = patch!.getAttribute('position')!
  let minY = Infinity
  let maxY = -Infinity
  for (let i = 0; i < pos.count; i++) {
    minY = Math.min(minY, pos.getY(i))
    maxY = Math.max(maxY, pos.getY(i))
  }
  const ySpan = maxY - minY
  assert.ok(ySpan > 4, `membrane too flat (card) ySpan=${ySpan}`)
  assert.ok(ySpan < 18, `membrane too crumpled/cube-walled ySpan=${ySpan}`)

  const preview = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(preview)
  // Preview prefers clipped source tris (real ridges), not a floating card.
  assert.ok(
    (preview!.getAttribute('position')?.count ?? 0) >= 24,
    'preview should return a surface patch',
  )

  geometry.dispose()
  patch!.dispose()
  preview!.dispose()
}

function testFlatPlateExpMapSquare() {
  // Sanity: on a flat plate ExpMap should cover nearly the full sticker square.
  const geometry = new THREE.PlaneGeometry(60, 60, 40, 40)
  geometry.rotateX(-Math.PI / 2)
  geometry.computeVertexNormals()
  const sticker: Sticker = {
    id: 't',
    name: 't',
    imageDataUrl: 'data:,',
    position: [0, 0, 0],
    normal: [0, 1, 0],
    width: 20,
    height: 20,
    rotation: 0,
    wrapDeg: 90,
    mode: 'color',
    raiseMm: 0.4,
    shellMm: 0.2,
    maxColors: 8,
    projectRes: 20,
  }
  const coverage = expMapUvCoverage(geometry, sticker, 32)
  assert.ok(coverage > 0.92, `flat ExpMap coverage ${coverage}`)
  geometry.dispose()
}

const tests: [string, () => void | Promise<void>][] = [
  ['brainLeftHemiExpMapDense', testBrainLeftHemiExpMapDense],
  ['flatPlateExpMapSquare', testFlatPlateExpMapSquare],
]

async function main() {
  let failed = 0
  for (const [name, fn] of tests) {
    try {
      await fn()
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
}
main()
