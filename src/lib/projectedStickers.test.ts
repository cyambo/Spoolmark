import assert from 'node:assert/strict'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  buildProjectedPreviewPatch,
  previewDecalDepth,
  previewProjectRes,
  projectFieldForSticker,
} from './projectedStickers'
import type { Sticker } from '../types'

function cube() {
  const geometry = new THREE.BoxGeometry(20, 20, 20)
  geometry.computeVertexNormals()
  return geometry
}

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
    mode: 'color',
    raiseMm: 0.4,
    shellMm: 0.2,
    maxColors: 8,
    wrapDeg: 80,
    projectRes: 20,
    ...overrides,
  }
}

function wavyGroovePlate() {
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
  return geometry
}

async function testPreviewAndExportShareField() {
  const geometry = cube()
  const sticker = sampleSticker({ projectRes: 20 })
  const exportField = projectFieldForSticker(geometry, sticker)
  const previewField = projectFieldForSticker(geometry, sticker, {
    projectRes: previewProjectRes(sticker, false),
  })

  // Non-ghost preview bumps res to ≥28; export keeps sticker.projectRes (20).
  assert.equal(exportField.gridW, 20)
  assert.equal(previewField.gridW, 28)
  assert.ok(exportField.coverage > 0.95, `export coverage ${exportField.coverage}`)
  assert.ok(previewField.coverage > 0.95, `preview coverage ${previewField.coverage}`)

  const patch = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(patch)
  patch!.computeBoundingBox()
  const size = new THREE.Vector3()
  patch!.boundingBox!.getSize(size)
  assert.ok(size.x > 6 && size.y > 6, `patch size ${size.x}x${size.y}`)

  geometry.dispose()
  patch!.dispose()
}

function testGhostUsesCoarserGrid() {
  const sticker = sampleSticker({ projectRes: 24 })
  assert.equal(previewProjectRes(sticker, true), 16)
  // Live preview floors at 28 so field-gated Decals stay dense on folds.
  assert.equal(previewProjectRes(sticker, false), 28)
  assert.equal(previewProjectRes(sampleSticker({ projectRes: 32 }), false), 32)
}

async function testPreviewFollowsDeepGrooves() {
  const geometry = wavyGroovePlate()
  const sticker = sampleSticker({
    position: [0, 4, 0],
    normal: [0, 1, 0],
    width: 28,
    height: 14,
    wrapDeg: 120,
  })
  const patch = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(patch)
  const pos = patch!.getAttribute('position')!
  assert.ok(pos.count > 200, `preview verts ${pos.count}`)
  let minY = Infinity
  let maxY = -Infinity
  for (let i = 0; i < pos.count; i++) {
    minY = Math.min(minY, pos.getY(i))
    maxY = Math.max(maxY, pos.getY(i))
  }
  // DecalGeometry follows relief inside a shallow clip box (not a geodesic flood).
  assert.ok(maxY > 2, `preview max y ${maxY}`)
  assert.ok(maxY - minY > 1.5, `preview ySpan too flat ${maxY - minY}`)
  const decalDepth = previewDecalDepth(8)
  assert.ok(decalDepth >= 16 && decalDepth <= 22, `decalDepth ${decalDepth}`)
  geometry.dispose()
  patch!.dispose()
}

/** Open box: floor sticker must not drip up the vertical right-angle walls. */
async function testPreviewSkipsRightAngleWalls() {
  const geometry = new THREE.BoxGeometry(30, 20, 30)
  geometry.computeVertexNormals()
  // Place on the inner +Y face of a recessed tray: build as a thin floor + 4 walls.
  // Simpler: solid box top face sticker that overlaps the edge — reject wall tris.
  const sticker = sampleSticker({
    position: [0, 10, 0],
    normal: [0, 1, 0],
    width: 28,
    height: 28,
    wrapDeg: 110,
  })
  const patch = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(patch)
  const pos = patch!.getAttribute('position')!
  assert.ok(pos.count >= 9, `preview verts ${pos.count}`)
  for (let i = 0; i < pos.count; i++) {
    // Stay on the top face — do not drip down vertical sides.
    assert.ok(pos.getY(i) > 9.5, `wall drip y=${pos.getY(i)}`)
  }
  geometry.dispose()
  patch!.dispose()
}

async function testPreviewSkipsHollowInnerWall() {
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

  const sticker = sampleSticker({
    position: [0, 0, outer],
    normal: [0, 0, 1],
    width: 14,
    height: 14,
    wrapDeg: 80,
  })
  const patch = await buildProjectedPreviewPatch(merged!, sticker)
  assert.ok(patch)
  const pos = patch!.getAttribute('position')!
  assert.ok(pos.count > 30, `preview verts ${pos.count}`)
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getZ(i))
    assert.ok(r > (outer + inner) / 2, `preview leaked to inner wall r=${r}`)
  }
  merged!.dispose()
  patch!.dispose()
}

const tests: [string, () => void | Promise<void>][] = [
  ['previewAndExportShareField', testPreviewAndExportShareField],
  ['ghostUsesCoarserGrid', testGhostUsesCoarserGrid],
  ['previewFollowsDeepGrooves', testPreviewFollowsDeepGrooves],
  ['previewSkipsRightAngleWalls', testPreviewSkipsRightAngleWalls],
  ['previewSkipsHollowInnerWall', testPreviewSkipsHollowInnerWall],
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
