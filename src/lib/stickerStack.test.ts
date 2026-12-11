import assert from 'node:assert/strict'
import * as THREE from 'three'
import { apparentOverBaseWithAlpha, hexToRgb } from './color'
import {
  STACK_GAP_MM,
  sampleResolvedLayerAt,
  stackLiftAtPoint,
  undercolorAtPoint,
  worldPointToStickerUv,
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

function testWorldPointToStickerUvCenter() {
  const sticker = sampleSticker()
  const uv = worldPointToStickerUv(sticker, new THREE.Vector3(0, 0, 0))
  assert.ok(uv)
  assert.ok(Math.abs(uv!.u - 0.5) < 1e-6)
  assert.ok(Math.abs(uv!.v - 0.5) < 1e-6)
}

function testWorldPointToStickerUvOutside() {
  const sticker = sampleSticker()
  assert.equal(worldPointToStickerUv(sticker, new THREE.Vector3(20, 0, 0)), null)
  assert.equal(worldPointToStickerUv(sticker, new THREE.Vector3(0, 0, 10)), null)
}

function testWorldPointCorner() {
  const sticker = sampleSticker()
  // Bottom-right of the sticker: field v runs top (0) → bottom (1).
  const uv = worldPointToStickerUv(sticker, new THREE.Vector3(5, -5, 0.1))
  assert.ok(uv)
  assert.ok(Math.abs(uv!.u - 1) < 1e-6)
  assert.ok(Math.abs(uv!.v - 1) < 1e-6)
}

/** Stack lookups must land on the same cell the projection field put there. */
function testWorldPointMatchesProjectionField() {
  const plane = new THREE.BoxGeometry(60, 60, 4, 30, 30, 1)
  for (const rotation of [0, 0.7, Math.PI / 2, 2.5]) {
    const sticker = sampleSticker({ position: [3, -4, 2], rotation, width: 16, height: 9 })
    const field = projectStickerField(plane, sticker, 8, 6)
    let checked = 0
    for (const hit of field.hits) {
      if (!hit) continue
      const uv = worldPointToStickerUv(sticker, hit.point)
      assert.ok(uv, 'hit should map back into the sticker')
      assert.ok(Math.abs(uv!.u - hit.u) < 1e-4, `u ${uv!.u} vs field ${hit.u} (rot ${rotation})`)
      assert.ok(Math.abs(uv!.v - hit.v) < 1e-4, `v ${uv!.v} vs field ${hit.v} (rot ${rotation})`)
      checked++
    }
    assert.ok(checked > 40)
  }
}

/** A lower sticker opaque only in its top half lifts the upper one only there. */
function testLiftFollowsLowerStickerTopHalf() {
  const bottom = sampleSticker({ id: 'bottom', width: 10, height: 10 })
  const cell: StackLayerCell = {
    recipeHex: '#FF0000',
    compositedHex: '#CC0000',
    td: 1.2,
    thicknessMm: 0.4,
    alpha: 255,
    mixIndex: 0,
  }
  const layer = mockLayer(bottom, null, 2)
  // Row 0 (gy = 0) is the image's top row → +y on the model.
  layer.cells = [cell, cell, null, null]
  assert.ok(stackLiftAtPoint([layer], new THREE.Vector3(0, 2.5, 0)) > 0.4)
  assert.equal(stackLiftAtPoint([layer], new THREE.Vector3(0, -2.5, 0)), 0)
}

function mockLayer(
  sticker: Sticker,
  cell: StackLayerCell | null,
  grid = 1,
): ResolvedStackLayer {
  const hits = Array.from({ length: (grid + 1) * (grid + 1) }, () => ({
    point: new THREE.Vector3(...sticker.position),
    normal: new THREE.Vector3(...sticker.normal),
    u: 0.5,
    v: 0.5,
    dist: 0,
  }))
  return {
    sticker,
    field: {
      gridW: grid,
      gridH: grid,
      hits,
      coverage: 1,
      wrapDeg: 90,
      cellW: sticker.width / grid,
      cellH: sticker.height / grid,
      projectorZ: sticker.normal,
    },
    mixes: [],
    cells: [cell],
  }
}

function testUndercolorAndLift() {
  const bottom = sampleSticker({ id: 'bottom', position: [0, 0, 0] })
  const top = sampleSticker({ id: 'top', position: [0, 0, 0] })
  const bottomCell: StackLayerCell = {
    recipeHex: '#FF0000',
    compositedHex: '#CC0000',
    td: 1.2,
    thicknessMm: 0.4,
    alpha: 255,
    mixIndex: 0,
  }
  const layer = mockLayer(bottom, bottomCell)
  const point = new THREE.Vector3(0, 0, 0)

  assert.equal(undercolorAtPoint([layer], point, '#FFFFFF'), '#CC0000')
  assert.equal(undercolorAtPoint([], point, '#FFFFFF'), '#FFFFFF')

  const lift = stackLiftAtPoint([layer], point)
  assert.ok(Math.abs(lift - (0.4 + STACK_GAP_MM)) < 1e-9)

  const sampled = sampleResolvedLayerAt(layer, point)
  assert.ok(sampled)
  assert.equal(sampled!.recipeHex, '#FF0000')

  // Far away — no cover from this layer's UV
  const far = stackLiftAtPoint([layer], new THREE.Vector3(50, 0, 0))
  assert.equal(far, 0)

  void top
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
  ['worldPointToStickerUvCenter', testWorldPointToStickerUvCenter],
  ['worldPointToStickerUvOutside', testWorldPointToStickerUvOutside],
  ['worldPointCorner', testWorldPointCorner],
  ['worldPointMatchesProjectionField', testWorldPointMatchesProjectionField],
  ['liftFollowsLowerStickerTopHalf', testLiftFollowsLowerStickerTopHalf],
  ['undercolorAndLift', testUndercolorAndLift],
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
