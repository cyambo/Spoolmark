/**
 * Fixture-backed regressions from the projection audit:
 * Benchy cabin/windows and hull rot90 parity; on the brain (BrainV3, a whole
 * brain from MRI): underside depth, top rot90 parity, a 96mm first-try sticker
 * that must not paint through, and a 20mm one that must reach the sulci.
 * Loads STLs from testdata/fixtures so CI matches the app normalize path.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { prepareModelGeometry } from './loadModelGeometry'
import { buildProjectedPreviewPatch, projectFieldForSticker } from './projectedStickers'
import {
  cellSolid,
  projectStickerField,
} from './stickerProjection'
import { ensureBoundsTree } from './boundsTree'
import type { Sticker } from '../types'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

const BRAIN = 'testdata/fixtures/BrainV3.stl'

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

/** How far below the placement point, along the placement normal, a sticker reaches (mm). */
function fieldDepth(field: ReturnType<typeof projectStickerField>, sticker: Sticker): number {
  const origin = new THREE.Vector3(...sticker.position)
  const normal = new THREE.Vector3(...sticker.normal).normalize()
  return Math.max(...field.hits.map((hit) => (hit ? -hit.point.clone().sub(origin).dot(normal) : -Infinity)))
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
    maxColors: 8,
    wrapDeg: p.wrapDeg ?? 95,
  }
}

async function testBenchyCabinStaysExterior() {
  const geometry = loadAppScaledStl('testdata/fixtures/benchy.stl')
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
  const depth = fieldDepth(field, sticker)
  assert.ok(depth < 8, `cabin sticker punched through ${depth}`)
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
  const geometry = loadAppScaledStl('testdata/fixtures/benchy.stl')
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
  const geometry = loadAppScaledStl(BRAIN)
  // A small sticker underneath; testFirstTry96mmBrainTop has one bigger than the brain.
  const hit = ensureBoundsTree(geometry).raycastFirst(
    new THREE.Ray(new THREE.Vector3(0, -60, 0), new THREE.Vector3(0, 1, 0)),
    THREE.FrontSide,
    0,
    120,
  )
  assert.ok(hit?.point, 'brain underside miss')
  const n = hit!.face!.normal.clone()
  if (n.y > 0) n.negate()
  const underside = {
    position: hit!.point.toArray(),
    normal: n.toArray(),
    w: 28,
    h: 16,
    wrapDeg: 110,
  }
  const sticker = asSticker(underside)
  const field = projectStickerField(geometry, sticker, 20, 12)
  const depth = fieldDepth(field, sticker)
  assert.ok(depth < 10, `underside sticker reaches ${depth} deep`)
  assert.ok(field.coverage > 0.55, `underside coverage ${field.coverage}`)
  const preview = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(preview)
  const pos = preview!.getAttribute('position')!
  assert.ok(pos.count > 40, `preview verts ${pos.count}`)
  geometry.dispose()
  preview!.dispose()
}

function testBrainTopRot90StillCovers() {
  const geometry = loadAppScaledStl(BRAIN)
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
  const geometry = loadAppScaledStl(BRAIN)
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
  sticker.raiseMm = 0.8
  sticker.maxColors = 12
  sticker.name = 'Sticker 1 - bottom'

  const field = projectStickerField(geometry, sticker, 48, 48)
  assert.ok(
    enclosedPinholeFrac(field) < 0.08,
    `enclosed pinholes ${enclosedPinholeFrac(field)}`,
  )
  assert.ok(field.hits.some(Boolean), 'expected some top hits')
  // It must lie on what is seen from above, and not come through onto what is
  // under that. (A ledge low on the brain's side is still seen from above.)
  let covered = 0
  let hits = 0
  for (const h of field.hits) {
    if (!h) continue
    hits++
    assert.ok(h.normal.dot(n) > -1e-6, `faces away: n ${h.normal.toArray()}`)
    if (bvh.raycastFirst(new THREE.Ray(h.point.clone().addScaledVector(n, 0.02), n), THREE.DoubleSide)) covered++
  }
  assert.ok(covered / hits < 0.01, `${covered} of ${hits} samples lie under another part of the model`)

  const preview = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(preview, 'preview missing for first-try 96mm top')
  const pos = preview!.getAttribute('position')!
  let maxY = -Infinity
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    maxY = Math.max(maxY, y)
  }
  assert.ok(maxY > 30, `preview not on top maxY=${maxY}`)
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
  const geometry = loadAppScaledStl(BRAIN)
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

/**
 * Sealed pinholes sit on the model. A ray that slips through a crack is filled
 * from its neighbors; their average, between a ridge and a groove, used to lie
 * up to ~2 mm off the surface here (the sticker is 0.4 mm thick), so the
 * printed sticker floated or sank at those spots. Found by the placement sweep.
 */
function testFilledPinholesSitOnSurface() {
  const file = path.join(root, BRAIN)
  const buf = fs.readFileSync(file)
  const { geometry } = prepareModelGeometry(
    new STLLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)),
  )
  const bvh = ensureBoundsTree(geometry)
  const sticker = asSticker({
    position: [121.018, 112.659, 29.131],
    normal: [0.3087, -0.2843, -0.9077],
    w: 80,
    h: 60,
    rot: 0.785,
    wrapDeg: 110,
  })
  sticker.mapping = 'project'
  const field = projectFieldForSticker(geometry, sticker)
  const closest = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 }
  let worst = 0
  let hits = 0
  for (const hit of field.hits) {
    if (!hit) continue
    hits++
    bvh.closestPointToPoint(hit.point, closest)
    worst = Math.max(worst, closest.distance)
  }
  assert.ok(hits > 500, `expected a real field, got ${hits} hits`)
  assert.ok(worst < 0.05, `a sample sits ${worst.toFixed(2)} mm off the surface`)
  geometry.dispose()
}

/**
 * Big stickers over the brain's folds: where the sheet came down two sides of
 * a groove it often didn't close at the bottom, and left up to a third of the
 * image out. Clicks spread over the top and sides.
 */
function testBrainFoldsAreFilled() {
  const geometry = loadAppScaledStl(BRAIN)
  const bvh = ensureBoundsTree(geometry)
  let solid = 0
  let cells = 0
  for (let i = 0; i < 12; i++) {
    const [turn, up] = [i * 2.4, 0.15 + (i / 12) * 0.8]
    const flat = Math.sqrt(1 - up * up)
    const from = new THREE.Vector3(flat * Math.cos(turn), flat * Math.sin(turn), up)
    const hit = bvh.raycastFirst(new THREE.Ray(from.clone().multiplyScalar(200), from.clone().negate()), THREE.FrontSide)!
    const field = projectStickerField(
      geometry,
      { position: hit.point.toArray(), normal: hit.face!.normal.toArray(), rotation: 0, width: 30, height: 30, mapping: 'wrap' },
      48,
      48,
    )
    for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) if (cellSolid(field, x, y)) solid++
    cells += 48 * 48
  }
  // The rest is seams, where the folds have more surface than the image.
  assert.ok(solid / cells > 0.87, `filled ${solid / cells}`)
}

const tests: [string, () => void | Promise<void>][] = [
  ['benchyCabinStaysExterior', testBenchyCabinStaysExterior],
  ['benchyHullRot90Parity', testBenchyHullRot90Parity],
  ['brainUndersideDepthClamped', testBrainUndersideDepthClamped],
  ['brainTopRot90StillCovers', testBrainTopRot90StillCovers],
  ['firstTry96mmBrainTop', testFirstTry96mmBrainTop],
  ['brain20mmFollowsSulciNotStarved', testBrain20mmFollowsSulciNotStarved],
  ['filledPinholesSitOnSurface', testFilledPinholesSitOnSurface],
  ['brainFoldsAreFilled', testBrainFoldsAreFilled],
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
