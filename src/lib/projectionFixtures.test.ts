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
import { ensureBoundsTree, projectStickerField } from './stickerProjection'
import type { Sticker } from '../types'

/** Deepest sample below the placement point, along the placement normal (mm). */
function fieldDepth(
  field: { hits: ({ point: THREE.Vector3 } | null)[] },
  position: readonly number[],
  normal: readonly number[],
): number {
  const o = new THREE.Vector3(...position)
  const n = new THREE.Vector3(...normal).normalize()
  let deepest = 0
  for (const hit of field.hits) {
    if (hit) deepest = Math.max(deepest, o.clone().sub(hit.point).dot(n))
  }
  return deepest
}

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
  const field = projectStickerField(geometry, sticker, 18, 14)
  // Cabin roof/wall next to windows must not reach into the hollow interior.
  const deepest = fieldDepth(field, sticker.position, sticker.normal)
  assert.ok(deepest < 8, `cabin field punched through to ${deepest}`)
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

async function testBrainUndersideDepthClamped() {
  const geometry = loadAppScaledStl('public/fixtures/brain_cut.stl')
  // Small underside placement — necessary but NOT sufficient. A 28×16 sticker
  // never opens the long-tail depth band the way a 96×96 TOP first-try does;
  // see testFirstTry96mmBrainTop for that repro.
  const underside = {
    position: [0, -35.95, 0.28],
    normal: [-0.481, -0.841, 0.248],
    w: 28,
    h: 16,
    wrapDeg: 110,
  }
  const sticker = asSticker(underside)
  const field = projectStickerField(geometry, sticker, 20, 12)
  // Follows the curved underside down (the footprint reaches about 10 mm
  // round it), but never blows up through the model.
  const deepest = fieldDepth(field, sticker.position, sticker.normal)
  assert.ok(deepest < 12, `underside field reached ${deepest} deep`)
  assert.ok(field.coverage > 0.55, `underside coverage ${field.coverage}`)
  const preview = await buildProjectedPreviewPatch(geometry, sticker)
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

/**
 * Count null samples that are fully enclosed by hits (true pinholes), not
 * empty UV outside the silhouette / overhang.
 */
function enclosedPinholeFrac(field: {
  hits: (unknown | null)[]
  gridW: number
  gridH: number
}): number {
  const cols = field.gridW + 1
  let enclosed = 0
  let interior = 0
  for (let j = 1; j < field.gridH; j++) {
    for (let i = 1; i < field.gridW; i++) {
      const idx = j * cols + i
      const neighbors = [
        field.hits[j * cols + (i - 1)],
        field.hits[j * cols + (i + 1)],
        field.hits[(j - 1) * cols + i],
        field.hits[(j + 1) * cols + i],
      ]
      if (neighbors.filter(Boolean).length < 4) continue
      interior++
      if (!field.hits[idx]) enclosed++
    }
  }
  return interior === 0 ? 0 : enclosed / interior
}

/**
 * THE first-try user repro that previously slipped past CI:
 * one 96×96 sticker on the brain TOP. UI label "bottom" is stack order, not
 * the face. A too-deep plane slab painted flat colored bars through the mesh.
 */
async function testFirstTry96mmBrainTop() {
  const geometry = loadAppScaledStl('public/fixtures/brain_cut.stl')
  const bvh = ensureBoundsTree(geometry)
  const ray = new THREE.Ray(new THREE.Vector3(0, 50, 0), new THREE.Vector3(0, -1, 0))
  const hit = bvh.raycastFirst(ray, THREE.FrontSide, 0, 120)
  assert.ok(hit?.point, 'brain top miss')
  let n = hit!.face?.normal?.clone() ?? new THREE.Vector3(0, 1, 0)
  if (n.y < 0) n.negate()

  const sticker = asSticker({
    position: hit!.point.toArray(),
    normal: n.toArray(),
    w: 96,
    h: 96,
    rot: 0.75 * Math.PI,
    wrapDeg: 110,
  })
  // Match the shell / mix knobs from the broken screenshot path.
  sticker.shellMm = 0.8
  sticker.raiseMm = 0.8
  sticker.maxColors = 12
  sticker.name = 'Sticker 1 - bottom'

  const field = projectStickerField(geometry, sticker, 48, 48)
  assert.ok(
    enclosedPinholeFrac(field) < 0.08,
    `enclosed pinholes ${enclosedPinholeFrac(field)}`,
  )
  assert.ok(field.hits.some(Boolean), 'expected some top hits')
  // A sticker bigger than the model covers the side of it that faces the
  // sticker, as a projector would: every sample faces the sticker and sits on
  // the near half of the model, never through on the far side.
  const along = new THREE.Vector3(...sticker.normal).normalize()
  const centre = new THREE.Vector3()
  geometry.boundingBox!.getCenter(centre)
  const halfExtent = 40
  for (const h of field.hits) {
    if (!h) continue
    assert.ok(h.normal.dot(along) > 0, 'sample faces away from the sticker')
    const out = h.point.clone().sub(centre).dot(along)
    assert.ok(out > -0.4 * halfExtent, `field punched through to the far side (${out})`)
  }

  const preview = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(preview, 'preview missing for first-try 96mm top')
  const pos = preview!.getAttribute('position')!
  for (let i = 0; i < pos.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(pos, i)
    const out = p.sub(centre).dot(along)
    assert.ok(out > -0.4 * halfExtent, `preview painted through to the far side (${out})`)
  }
  assert.ok(pos.count > 200, `top preview too sparse ${pos.count}`)

  const index = preview!.getIndex()
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  let longEdges = 0
  let edges = 0
  const triCount = index ? index.count / 3 : pos.count / 3
  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
    a.fromBufferAttribute(pos, i0)
    b.fromBufferAttribute(pos, i1)
    c.fromBufferAttribute(pos, i2)
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      edges++
      if (p.distanceTo(q) > 5) longEdges++
    }
  }
  assert.ok(
    longEdges / Math.max(1, edges) < 0.06,
    `shreddy long edges ${longEdges}/${edges}`,
  )

  geometry.dispose()
  preview!.dispose()
}

/**
 * Normal ~20mm sticker on brain TOP must NOT take the huge-footprint path.
 * That path starved sulcus depth and produced the shredded / peak-only look.
 */
async function testBrain20mmFollowsSulciNotStarved() {
  const geometry = loadAppScaledStl('public/fixtures/brain_cut.stl')
  const bvh = ensureBoundsTree(geometry)
  const ray = new THREE.Ray(new THREE.Vector3(0, 50, 0), new THREE.Vector3(0, -1, 0))
  const hit = bvh.raycastFirst(ray, THREE.FrontSide, 0, 120)
  assert.ok(hit?.point, 'brain top miss')
  let n = hit!.face?.normal?.clone() ?? new THREE.Vector3(0, 1, 0)
  if (n.y < 0) n.negate()

  const sticker = asSticker({
    position: hit!.point.toArray(),
    normal: n.toArray(),
    w: 20,
    h: 20,
    rot: Math.PI,
    wrapDeg: 120,
  })
  const field = projectStickerField(geometry, sticker, 28, 28)
  // Follows the sulci down, rather than only kissing the ridges.
  const deepest = fieldDepth(field, sticker.position, sticker.normal)
  assert.ok(deepest >= 6.5, `20mm top field starved at ${deepest} deep`)
  assert.ok(field.coverage > 0.65, `20mm top coverage ${field.coverage}`)
  assert.ok(enclosedPinholeFrac(field) < 0.06, `enclosed pinholes ${enclosedPinholeFrac(field)}`)

  const preview = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(preview)
  const pos = preview!.getAttribute('position')!
  assert.ok(pos.count > 800, `20mm preview too sparse/shredded ${pos.count}`)
  let minY = Infinity
  let maxY = -Infinity
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  // Must seat into sulci below the placement ridge, not only kiss peaks.
  assert.ok(
    hit!.point.y - minY > 2.5,
    `preview not reaching grooves placeY=${hit!.point.y} minY=${minY}`,
  )
  assert.ok(maxY > 30, `preview left the top maxY=${maxY}`)
  geometry.dispose()
  preview!.dispose()
}

const tests: [string, () => void | Promise<void>][] = [
  ['benchyCabinStaysExterior', testBenchyCabinStaysExterior],
  ['benchyHullRot90Parity', testBenchyHullRot90Parity],
  ['brainUndersideDepthClamped', testBrainUndersideDepthClamped],
  ['brainTopRot90StillCovers', testBrainTopRot90StillCovers],
  ['firstTry96mmBrainTop', testFirstTry96mmBrainTop],
  ['brain20mmFollowsSulciNotStarved', testBrain20mmFollowsSulciNotStarved],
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
