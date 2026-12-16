/**
 * Fixture-backed regressions from the projection audit:
 * Benchy cabin/windows and hull rot90 parity.
 * Loads STLs from public/fixtures so CI matches the app normalize path.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { buildProjectedPreviewPatch } from './projectedStickers'
import {
  ensureBoundsTree,
  measureProjectorHalfDepth,
  projectStickerField,
  projectionFrame,
  stickerWrapDeg,
} from './stickerProjection'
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

function asSticker(p: {
  position: number[]
  normal: number[]
  w?: number
  h?: number
  rot?: number
  wrapDeg?: number
}): Sticker {
  return {
    id: 't',
    name: 't',
    imageDataUrl: 'data:image/png;base64,',
    position: p.position as [number, number, number],
    normal: p.normal as [number, number, number],
    rotation: p.rot ?? 0,
    width: p.w ?? 14,
    height: p.h ?? 12,
    mode: 'raise',
    raiseMm: 0.2,
    shellMm: 0.2,
    maxColors: 8,
    wrapDeg: p.wrapDeg ?? 95,
  }
}

async function testBenchyCabinStaysExterior() {
  const geometry = loadAppScaledStl('public/fixtures/benchy.stl')
  const cabin = {
    position: [12.57101209133633, 15.288387185734692, -21.45020347666621],
    normal: [0.3174926006481014, 0.8012890469426062, -0.5070841269291665],
    w: 14,
    h: 12,
    wrapDeg: 90,
  }
  const sticker = asSticker(cabin)
  const bvh = ensureBoundsTree(geometry)
  const depth = measureProjectorHalfDepth(
    bvh,
    projectionFrame(sticker),
    stickerWrapDeg(sticker),
  )
  // Cabin roof/wall next to windows must not measure into the hollow interior.
  assert.ok(
    depth.maxSurfaceDepth < 8,
    `cabin maxSurfaceDepth punched through ${depth.maxSurfaceDepth}`,
  )

  const field = projectStickerField(geometry, sticker, 18, 14)
  assert.ok(field.coverage > 0.75, `cabin coverage ${field.coverage}`)
  const origin = new THREE.Vector3(...sticker.position)
  for (const hit of field.hits) {
    if (!hit) continue
    // Hits should stay near the exterior placement, not leap into the cabin void.
    assert.ok(
      hit.point.distanceTo(origin) < 18,
      `cabin hit leaped ${hit.point.distanceTo(origin)}`,
    )
  }

  const preview = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(preview)
  assert.ok((preview!.getAttribute('position')?.count ?? 0) > 60)
  geometry.dispose()
  preview!.dispose()
}

function testBenchyHullRot90Parity() {
  const geometry = loadAppScaledStl('public/fixtures/benchy.stl')
  const base: {
    position: [number, number, number]
    normal: [number, number, number]
    wrapDeg: number
  } = {
    position: [-5.499405680554812, 0.5154393985376414, -31.99946784973144],
    normal: [0, 0, -1],
    wrapDeg: 90,
  }
  const a = projectStickerField(
    geometry,
    { ...base, rotation: 0, width: 14, height: 12 },
    16,
    14,
  )
  const b = projectStickerField(
    geometry,
    { ...base, rotation: Math.PI / 2, width: 12, height: 14 },
    14,
    16,
  )
  assert.ok(a.coverage > 0.9, `hull0 ${a.coverage}`)
  assert.ok(b.coverage > 0.9, `hull90 ${b.coverage}`)
  assert.ok(Math.abs(a.coverage - b.coverage) < 0.12, `rot parity ${a.coverage} vs ${b.coverage}`)
  for (const field of [a, b]) {
    for (const hit of field.hits) {
      if (!hit) continue
      assert.ok(hit.point.z < -20, `hull hit z=${hit.point.z}`)
    }
  }
  geometry.dispose()
}

const tests: [string, () => void | Promise<void>][] = [
  ['benchyCabinStaysExterior', testBenchyCabinStaysExterior],
  ['benchyHullRot90Parity', testBenchyHullRot90Parity],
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
