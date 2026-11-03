import assert from 'node:assert/strict'
import * as THREE from 'three'
import {
  buildProjectedPreviewPatch,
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

function testPreviewAndExportShareField() {
  const geometry = cube()
  const sticker = sampleSticker({ projectRes: 20 })
  const exportField = projectFieldForSticker(geometry, sticker)
  const previewField = projectFieldForSticker(geometry, sticker, {
    projectRes: previewProjectRes(sticker, false),
  })

  // Non-ghost preview bumps res to ≥24; export keeps sticker.projectRes (20).
  assert.equal(exportField.gridW, 20)
  assert.equal(previewField.gridW, 24)
  assert.ok(exportField.coverage > 0.95, `export coverage ${exportField.coverage}`)
  assert.ok(previewField.coverage > 0.95, `preview coverage ${previewField.coverage}`)

  const patch = buildProjectedPreviewPatch(geometry, sticker)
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
  assert.equal(previewProjectRes(sticker, false), 24)
}

const tests: [string, () => void][] = [
  ['previewAndExportShareField', testPreviewAndExportShareField],
  ['ghostUsesCoarserGrid', testGhostUsesCoarserGrid],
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
