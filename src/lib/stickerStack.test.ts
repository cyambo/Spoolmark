import assert from 'node:assert/strict'
import * as THREE from 'three'
import { apparentOverBaseWithAlpha, hexToRgb } from './color'
import {
  STACK_GAP_MM,
  sampleResolvedLayerAt,
  stackLiftAtPoint,
  undercolorAtPoint,
  type ResolvedStackLayer,
  type StackLayerCell,
} from './stickerStack'
import { projectStickerField } from './stickerProjection'
import type { Sticker } from '../types'

function sampleSticker(overrides: Partial<Sticker> = {}): Sticker {
  return {
    id: 'a',
    name: 'a',
    imageDataUrl: 'data:,',
    position: [0, 0, 0],
    normal: [0, 0, 1],
    rotation: 0,
    width: 10,
    height: 10,
    mode: 'color',
    raiseMm: 0.4,
    shellMm: 0.4,
    maxColors: 4,
    ...overrides,
  }
}

const cellA: StackLayerCell = {
  recipeHex: '#FF0000',
  compositedHex: '#CC0000',
  td: 1.2,
  thicknessMm: 0.4,
  alpha: 255,
  mixIndex: 0,
}

/** A real resolved layer on a flat slab, with chosen cells opaque. */
function slabLayer(
  sticker: Sticker,
  grid: number,
  opaque: (gx: number, gy: number) => boolean,
  lift = 0,
): ResolvedStackLayer {
  const slab = new THREE.BoxGeometry(60, 60, 4, 30, 30, 1)
  slab.translate(0, 0, -2) // top face at z = 0
  const field = projectStickerField(slab, sticker, grid, grid)
  const cells = Array.from({ length: grid * grid }, (_, i) =>
    opaque(i % grid, Math.floor(i / grid)) ? { ...cellA } : null,
  )
  return { sticker, field, mixes: [], cells, lifts: new Float32Array(grid * grid).fill(lift) }
}

function testUndercolorAndLift() {
  const layer = slabLayer(sampleSticker({ id: 'bottom' }), 4, () => true)
  const point = new THREE.Vector3(0, 0, 0)
  assert.equal(undercolorAtPoint([layer], point, '#FFFFFF'), '#CC0000')
  assert.equal(undercolorAtPoint([], point, '#FFFFFF'), '#FFFFFF')
  assert.ok(Math.abs(stackLiftAtPoint([layer], point) - (0.4 + STACK_GAP_MM)) < 1e-9)
  assert.equal(sampleResolvedLayerAt(layer, point)!.cell.recipeHex, '#FF0000')
  // Outside the sticker, and on the far side of a wall (opposite normal).
  assert.equal(stackLiftAtPoint([layer], new THREE.Vector3(50, 0, 0)), 0)
  assert.equal(stackLiftAtPoint([layer], point, new THREE.Vector3(0, 0, -1)), 0)
}

/** A lower sticker opaque only in its top half lifts the upper one only there. */
function testLiftFollowsLowerStickerTopHalf() {
  // Row 0 (gy = 0) is the image's top row → +y on the model.
  const layer = slabLayer(sampleSticker({ id: 'bottom' }), 4, (_, gy) => gy < 2)
  assert.ok(stackLiftAtPoint([layer], new THREE.Vector3(0, 2.5, 0)) > 0.4)
  assert.equal(stackLiftAtPoint([layer], new THREE.Vector3(0, -2.5, 0)), 0)
}

/** Clear the outermost covering layer, not the sum: lifts already include what's below. */
function testLiftClearsOutermostLayer() {
  const lower = slabLayer(sampleSticker({ id: 'a' }), 4, () => true, 0)
  const middle = slabLayer(sampleSticker({ id: 'b' }), 4, () => true, 0.42)
  const lift = stackLiftAtPoint([lower, middle], new THREE.Vector3(0, 0, 0))
  assert.ok(Math.abs(lift - (0.42 + 0.4 + STACK_GAP_MM)) < 1e-6, `lift ${lift}`)
}

function testAlphaCompositeCoverage() {
  const full = apparentOverBaseWithAlpha('#FF0000', '#FFFFFF', 1.2, 0.4, 255)
  const none = apparentOverBaseWithAlpha('#FF0000', '#FFFFFF', 1.2, 0.4, 0)
  const half = apparentOverBaseWithAlpha('#FF0000', '#FFFFFF', 1.2, 0.4, 128)
  assert.equal(none, '#FFFFFF')
  const f = hexToRgb(full)
  const h = hexToRgb(half)
  const w = hexToRgb('#FFFFFF')
  // Half coverage blends full-over toward white (higher G/B than full)
  assert.ok(h.g > f.g && h.g < w.g, `half ${half} should sit between full ${full} and white`)
  assert.ok(h.b > f.b && h.b < w.b)
}

const tests: [string, () => void][] = [
  ['undercolorAndLift', testUndercolorAndLift],
  ['liftFollowsLowerStickerTopHalf', testLiftFollowsLowerStickerTopHalf],
  ['liftClearsOutermostLayer', testLiftClearsOutermostLayer],
  ['alphaCompositeCoverage', testAlphaCompositeCoverage],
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
