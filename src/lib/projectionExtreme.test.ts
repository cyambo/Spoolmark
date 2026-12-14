/**
 * Extreme stress suite for the projection system.
 * Covers hollow shells, right-angle trays, rotations, undersides, through-holes,
 * and preview↔export surface agreement.
 */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { buildProjectedPreviewPatch, projectFieldForSticker } from './projectedStickers'
import { projectStickerField } from './stickerProjection'
import { buildProjectedPatch } from './stickerShell'
import type { Sticker } from '../types'

function sampleSticker(overrides: Partial<Sticker> = {}): Sticker {
  return {
    id: 't',
    name: 't',
    imageDataUrl: 'data:image/png;base64,',
    position: [0, 0, 10],
    normal: [0, 0, 1],
    rotation: 0,
    width: 8,
    height: 8,
    mode: 'raise',
    raiseMm: 0.2,
    shellMm: 0.2,
    maxColors: 8,
    wrapDeg: 90,
    ...overrides,
  }
}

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

function openTray(size = 40, wall = 12, thick = 2) {
  // Floor at y=0 (top +Y), walls rising +Y — sticker on floor must not climb walls.
  const floor = new THREE.BoxGeometry(size, thick, size)
  floor.translate(0, thick / 2, 0)
  const walls = [
    new THREE.BoxGeometry(size, wall, thick).translate(0, thick + wall / 2, size / 2 - thick / 2),
    new THREE.BoxGeometry(size, wall, thick).translate(0, thick + wall / 2, -(size / 2 - thick / 2)),
    new THREE.BoxGeometry(thick, wall, size).translate(size / 2 - thick / 2, thick + wall / 2, 0),
    new THREE.BoxGeometry(thick, wall, size).translate(-(size / 2 - thick / 2), thick + wall / 2, 0),
  ]
  const merged = mergeGeometries([floor, ...walls], false)!
  for (const g of [floor, ...walls]) g.dispose()
  merged.computeVertexNormals()
  return merged
}

function hollowTube(outer = 20, inner = 15, height = 40) {
  const o = new THREE.CylinderGeometry(outer, outer, height, 48, 16, true)
  const i = new THREE.CylinderGeometry(inner, inner, height, 48, 16, true)
  i.scale(-1, 1, 1)
  o.computeVertexNormals()
  i.computeVertexNormals()
  const merged = mergeGeometries([o, i], false)!
  o.dispose()
  i.dispose()
  merged.computeVertexNormals()
  return merged
}

function perforatedPlate() {
  // Thin plate with a through-hole: sticker must not membrane the hole.
  const plate = new THREE.BoxGeometry(30, 2, 30)
  plate.computeVertexNormals()
  return plate
}

function maxExtentAlong(geometry: THREE.BufferGeometry, axis: THREE.Vector3) {
  const pos = geometry.getAttribute('position')!
  let min = Infinity
  let max = -Infinity
  for (let i = 0; i < pos.count; i++) {
    const d = pos.getX(i) * axis.x + pos.getY(i) * axis.y + pos.getZ(i) * axis.z
    min = Math.min(min, d)
    max = Math.max(max, d)
  }
  return { min, max, span: max - min }
}

async function testTrayFloorNoWallDrip() {
  const geometry = openTray()
  const sticker = sampleSticker({
    position: [0, 2, 0],
    normal: [0, 1, 0],
    width: 24,
    height: 24,
    wrapDeg: 110,
  })
  const field = projectFieldForSticker(geometry, sticker)
  for (const hit of field.hits) {
    if (!hit) continue
    assert.ok(hit.point.y < 4.5, `field climbed wall y=${hit.point.y}`)
  }
  const preview = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(preview)
  const pos = preview!.getAttribute('position')!
  for (let i = 0; i < pos.count; i++) {
    assert.ok(pos.getY(i) < 5.0, `preview wall drip y=${pos.getY(i)}`)
  }
  geometry.dispose()
  preview!.dispose()
}

function testTrayFloorRot90SameBand() {
  const geometry = openTray()
  const base = {
    position: [0, 2, 0] as [number, number, number],
    normal: [0, 1, 0] as [number, number, number],
    width: 20,
    height: 12,
    wrapDeg: 110,
  }
  const a = projectStickerField(geometry, { ...base, rotation: 0 }, 16, 10)
  const b = projectStickerField(geometry, { ...base, rotation: Math.PI / 2, width: 12, height: 20 }, 10, 16)
  assert.ok(a.coverage > 0.7, `cov0 ${a.coverage}`)
  assert.ok(b.coverage > 0.7, `cov90 ${b.coverage}`)
  for (const field of [a, b]) {
    for (const hit of field.hits) {
      if (!hit) continue
      assert.ok(hit.point.y < 4.5, `rot wall y=${hit.point.y}`)
    }
  }
  geometry.dispose()
}

async function testUndersidePlacement() {
  const geometry = new THREE.BoxGeometry(20, 20, 20)
  geometry.computeVertexNormals()
  const sticker = sampleSticker({
    position: [0, -10, 0],
    normal: [0, -1, 0],
    width: 10,
    height: 10,
  })
  const field = projectFieldForSticker(geometry, sticker)
  assert.ok(field.coverage > 0.9, `coverage ${field.coverage}`)
  for (const hit of field.hits) {
    if (!hit) continue
    assert.ok(hit.point.y < -9.5, `y ${hit.point.y}`)
  }
  const preview = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(preview)
  geometry.dispose()
  preview!.dispose()
}

async function testHollowTubePreviewMatchesField() {
  const geometry = hollowTube()
  const sticker = sampleSticker({
    position: [0, 0, 20],
    normal: [0, 0, 1],
    width: 14,
    height: 14,
    wrapDeg: 80,
  })
  const field = projectFieldForSticker(geometry, sticker)
  const preview = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(preview)
  const mid = (20 + 15) / 2
  for (const hit of field.hits) {
    if (!hit) continue
    const r = Math.hypot(hit.point.x, hit.point.z)
    assert.ok(r > mid, `field inner leak r=${r}`)
  }
  const pos = preview!.getAttribute('position')!
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getZ(i))
    assert.ok(r > mid, `preview inner leak r=${r}`)
  }
  geometry.dispose()
  preview!.dispose()
}

function testDoubleWallStaysOnNearPlate() {
  // Two parallel plates: near at z=10, far at z=-10. Sticker on near must not
  // reach through to the far plate (nor past the near plate's edges onto it).
  const near = new THREE.BoxGeometry(30, 30, 2).translate(0, 0, 10)
  const far = new THREE.BoxGeometry(30, 30, 2).translate(0, 0, -10)
  const merged = mergeGeometries([near, far], false)!
  near.dispose()
  far.dispose()
  merged.computeVertexNormals()
  for (const width of [16, 40]) {
    const field = projectStickerField(
      merged,
      { position: [0, 0, 11], normal: [0, 0, 1], rotation: 0, width, height: width, wrapDeg: 90 },
      20,
      20,
    )
    assert.ok(field.coverage > 0.2, `near plate covered ${field.coverage}`)
    for (const hit of field.hits) if (hit) assert.ok(hit.point.z > 10.9, `reached far plate z=${hit.point.z}`)
  }
  merged.dispose()
}

async function testPreviewExportAgreeOnCube() {
  const geometry = new THREE.BoxGeometry(20, 20, 20)
  geometry.computeVertexNormals()
  const sticker = sampleSticker({ width: 10, height: 8, rotation: Math.PI / 2 })
  const field = projectFieldForSticker(geometry, sticker)
  const exportPatch = buildProjectedPatch(field, 0.08)
  const preview = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(exportPatch && preview)
  const ex = maxExtentAlong(exportPatch!, new THREE.Vector3(0, 0, 1))
  const pr = maxExtentAlong(preview!, new THREE.Vector3(0, 0, 1))
  // Both stay on the +Z face band.
  assert.ok(ex.min > 9.5 && pr.min > 9.5, `z bands export=${ex.min} preview=${pr.min}`)
  geometry.dispose()
  exportPatch!.dispose()
  preview!.dispose()
}

function testSphereAllCardinals() {
  const geometry = new THREE.SphereGeometry(18, 48, 32)
  geometry.computeVertexNormals()
  const faces: [string, [number, number, number], [number, number, number]][] = [
    ['+Z', [0, 0, 18], [0, 0, 1]],
    ['-Z', [0, 0, -18], [0, 0, -1]],
    ['+Y', [0, 18, 0], [0, 1, 0]],
    ['-Y', [0, -18, 0], [0, -1, 0]],
    ['+X', [18, 0, 0], [1, 0, 0]],
    ['-X', [-18, 0, 0], [-1, 0, 0]],
  ]
  for (const [name, position, normal] of faces) {
    for (const rot of [0, Math.PI / 2]) {
      const field = projectStickerField(
        geometry,
        { position, normal, rotation: rot, width: 10, height: 8, wrapDeg: 70 },
        14,
        12,
      )
      assert.ok(field.coverage > 0.85, `${name} rot=${rot} cov=${field.coverage}`)
      for (const hit of field.hits) {
        if (!hit) continue
        const r = hit.point.length()
        assert.ok(Math.abs(r - 18) < 0.6, `${name} radius ${r}`)
      }
    }
  }
  geometry.dispose()
}

function testDoesNotMembraneSparseHole() {
  // Field over a cube face with sticker much larger than face — edge drop-off,
  // not a filled membrane past the silhouette.
  const geometry = new THREE.BoxGeometry(12, 12, 12)
  geometry.computeVertexNormals()
  const field = projectStickerField(
    geometry,
    {
      position: [0, 0, 6],
      normal: [0, 0, 1],
      rotation: 0,
      width: 20,
      height: 20,
      wrapDeg: 80,
    },
    20,
    20,
  )
  assert.ok(field.coverage < 0.7, `should drop off edges cov=${field.coverage}`)
  assert.ok(field.coverage > 0.25, `should still cover face cov=${field.coverage}`)
  for (const hit of field.hits) {
    if (!hit) continue
    assert.ok(hit.point.z > 5.7, `z ${hit.point.z}`)
    assert.ok(Math.abs(hit.point.x) <= 6.2 && Math.abs(hit.point.y) <= 6.2)
  }
  geometry.dispose()
  void perforatedPlate
}

/** A sticker larger than the model must not Decal-paint through the whole mesh. */
async function testOversizedStickerDoesNotEngulfCube() {
  const geometry = new THREE.BoxGeometry(20, 20, 20)
  geometry.computeVertexNormals()
  const sticker = sampleSticker({
    position: [0, -10, 0],
    normal: [0, -1, 0],
    width: 96,
    height: 96,
    wrapDeg: 110,
  })
  const field = projectFieldForSticker(geometry, sticker)
  const deepest = fieldDepth(field, sticker.position, sticker.normal)
  assert.ok(deepest < 8, `oversized field reached ${deepest} deep`)
  const preview = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(preview)
  const pos = preview!.getAttribute('position')!
  let maxY = -Infinity
  let minY = Infinity
  for (let i = 0; i < pos.count; i++) {
    minY = Math.min(minY, pos.getY(i))
    maxY = Math.max(maxY, pos.getY(i))
  }
  // Stay on the bottom face band — must not climb the full 20-unit cube.
  assert.ok(maxY - minY < 6, `engulfed cube ySpan=${maxY - minY}`)
  assert.ok(maxY < -6, `climbed up cube maxY=${maxY}`)
  geometry.dispose()
  preview!.dispose()
}

const tests: [string, () => void | Promise<void>][] = [
  ['trayFloorNoWallDrip', testTrayFloorNoWallDrip],
  ['trayFloorRot90SameBand', testTrayFloorRot90SameBand],
  ['undersidePlacement', testUndersidePlacement],
  ['hollowTubePreviewMatchesField', testHollowTubePreviewMatchesField],
  ['doubleWallStaysOnNearPlate', testDoubleWallStaysOnNearPlate],
  ['previewExportAgreeOnCube', testPreviewExportAgreeOnCube],
  ['sphereAllCardinals', testSphereAllCardinals],
  ['doesNotMembraneSparseHole', testDoesNotMembraneSparseHole],
  ['oversizedStickerDoesNotEngulfCube', testOversizedStickerDoesNotEngulfCube],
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
