/**
 * Fixture-backed regressions from the projection audit:
 * Benchy cabin/windows, brain underside depth blow-up, rot90 parity.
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
    mode: 'color',
    raiseMm: 0.4,
    shellMm: 0.2,
    maxColors: 8,
    wrapDeg: p.wrapDeg ?? 95,
    projectRes: 20,
  }
}

function testBenchyCabinStaysExterior() {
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

  const preview = buildProjectedPreviewPatch(geometry, sticker)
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

function testBrainUndersideDepthClamped() {
  const geometry = loadAppScaledStl('public/fixtures/brain_cut.stl')
  // Historical bad placement: underside of the cut cavity used to measure ~18–26
  // and drip/punch through the hollow tray.
  const underside = {
    position: [0, -35.95, 0.28],
    normal: [-0.481, -0.841, 0.248],
    w: 28,
    h: 16,
    wrapDeg: 110,
  }
  const sticker = asSticker(underside)
  const depth = measureProjectorHalfDepth(
    ensureBoundsTree(geometry),
    projectionFrame(sticker),
    stickerWrapDeg(sticker),
  )
  assert.ok(
    depth.maxSurfaceDepth < 10,
    `underside depth still inflated ${depth.maxSurfaceDepth}`,
  )

  const field = projectStickerField(geometry, sticker, 20, 12)
  assert.ok(field.coverage > 0.55, `underside coverage ${field.coverage}`)
  const preview = buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(preview)
  const pos = preview!.getAttribute('position')!
  assert.ok(pos.count > 40, `preview verts ${pos.count}`)
  geometry.dispose()
  preview!.dispose()
}

function testBrainTopRot90StillCovers() {
  const geometry = loadAppScaledStl('public/fixtures/brain_cut.stl')
  const bvh = ensureBoundsTree(geometry)
  const ray = new THREE.Ray(new THREE.Vector3(0, 50, 0), new THREE.Vector3(0, -1, 0))
  const hit = bvh.raycastFirst(ray, THREE.FrontSide, 0, 120)
  assert.ok(hit?.point, 'brain top miss')
  let n = hit!.face?.normal?.clone() ?? new THREE.Vector3(0, 1, 0)
  if (n.y < 0) n.negate()
  const base = {
    position: hit!.point.toArray() as [number, number, number],
    normal: n.toArray() as [number, number, number],
    wrapDeg: 120,
  }
  const a = projectStickerField(geometry, { ...base, rotation: 0, width: 18, height: 14 }, 22, 16)
  const b = projectStickerField(
    geometry,
    { ...base, rotation: Math.PI / 2, width: 14, height: 18 },
    16,
    22,
  )
  assert.ok(a.coverage > 0.7, `brain0 ${a.coverage}`)
  assert.ok(b.coverage > 0.7, `brain90 ${b.coverage}`)
  geometry.dispose()
}

/** User repro: 96×96 sticker on brain underside must not paint through the top. */
function testBrainOversizedUndersideStaysLocal() {
  const geometry = loadAppScaledStl('public/fixtures/brain_cut.stl')
  const underside = {
    position: [0, -35.95, 0.28],
    normal: [-0.481, -0.841, 0.248],
    w: 96,
    h: 96,
    rot: 0.75 * Math.PI,
    wrapDeg: 110,
  }
  const sticker = asSticker(underside)
  const depth = measureProjectorHalfDepth(
    ensureBoundsTree(geometry),
    projectionFrame(sticker),
    stickerWrapDeg(sticker),
  )
  assert.ok(
    depth.maxSurfaceDepth < 14,
    `96mm underside depth ${depth.maxSurfaceDepth}`,
  )
  assert.ok(depth.oversized, '96mm footprint should flag oversized')
  const preview = buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(preview)
  const pos = preview!.getAttribute('position')!
  let maxY = -Infinity
  let aboveMid = 0
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    maxY = Math.max(maxY, y)
    if (y > 0) aboveMid++
  }
  assert.ok(maxY < 5, `painted through top maxY=${maxY}`)
  assert.ok(aboveMid / pos.count < 0.05, `too many verts above mid ${aboveMid}/${pos.count}`)
  // Oversized path uses the span-checked field mesh — expect a real contact
  // patch, not empty / crumb geometry.
  assert.ok(pos.count > 200, `underside preview too sparse ${pos.count}`)
  geometry.dispose()
  preview!.dispose()
}

const tests: [string, () => void][] = [
  ['benchyCabinStaysExterior', testBenchyCabinStaysExterior],
  ['benchyHullRot90Parity', testBenchyHullRot90Parity],
  ['brainUndersideDepthClamped', testBrainUndersideDepthClamped],
  ['brainTopRot90StillCovers', testBrainTopRot90StillCovers],
  ['brainOversizedUndersideStaysLocal', testBrainOversizedUndersideStaysLocal],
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
