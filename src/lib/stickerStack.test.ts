import assert from 'node:assert/strict'
import * as THREE from 'three'
import { apparentOverBaseWithAlpha, hexToRgb } from './color'
import { buildRiserShell, RISER_FLOOR_MM, shellsByMix } from './projectedStickers'
import { stickerMatchThicknessMm } from './stickerFrame'
import {
  STACK_GAP_MM,
  applyFlushStackDown,
  stackResolveEnd,
  cellLiftsFor,
  riserCells,
  stickerLifts,
  cellWallThicknessMm,
  objectCellsToLeaveOut,
  sampleResolvedLayerAt,
  stackLiftAtPoint,
  undercolorAtPoint,
  type ResolvedStackLayer,
  type StackLayerCell,
} from './stickerStack'
import { projectStickerField, shellOffsets } from './stickerProjection'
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
    mode: 'raise',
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

/** Inset is sunk into the model: nothing lifts over it, and it never lifts itself. */
function testInsetNeverLifts() {
  const inset = slabLayer(sampleSticker({ id: 'inset', mode: 'inset', insetMm: 0.8 }), 4, () => true)
  const point = new THREE.Vector3(0, 0, 0)
  assert.equal(stackLiftAtPoint([inset], point), 0)

  // Even over a raised sticker, an inset sticker stays in its pocket.
  const raised = slabLayer(sampleSticker({ id: 'raised', mode: 'raise' }), 4, () => true)
  const upper = sampleSticker({ id: 'upper', mode: 'inset', insetMm: 0.8 })
  const lifts = cellLiftsFor(raised.field, upper, [raised])
  assert.ok(lifts.every((l) => l === 0))
}

/** Inset shell runs from the inset depth below the surface to just above it. */
function testInsetShellIsSunk() {
  const sticker = sampleSticker({ id: 'inset', mode: 'inset', insetMm: 0.8 })
  assert.equal(stickerMatchThicknessMm(sticker), 0.8)
  assert.equal(stickerMatchThicknessMm({ ...sticker, insetMm: undefined }), 0.6)
  const { inner, outer } = shellOffsets(sticker)
  const layer = slabLayer(sticker, 4, () => true)
  const mixOfCell = new Int16Array(16).fill(0)
  const shell = shellsByMix(layer.field, mixOfCell, cellLiftsFor(layer.field, sticker, []), inner, outer).get(0)!
  shell.computeBoundingBox()
  const box = shell.boundingBox!
  assert.ok(Math.abs(box.min.z + 0.8) < 1e-3, `bottom ${box.min.z}`)
  assert.ok(box.max.z > 0 && box.max.z < 0.05, `top ${box.max.z}`)
}

/**
 * Level top: a sticker half over a lower one rides the lower one's height
 * everywhere, on a riser from inside the model up to its floor where nothing
 * is under it. Off, it steps up over the lower half only.
 */
function testLevelTopRiser() {
  const lower = slabLayer(sampleSticker({ id: 'bottom' }), 4, (_, gy) => gy < 2)
  const upper = sampleSticker({ id: 'upper' })
  const field = lower.field
  const all = () => true

  const stepped = stickerLifts(field, upper, [lower], all)
  assert.equal(stepped.riser, null)
  const high = Math.max(...stepped.lifts)
  assert.ok(high > 0.4, `high ${high}`)
  assert.ok(stepped.lifts.some((l) => l === 0))

  const levelled = stickerLifts(field, { ...upper, levelTop: true }, [lower], all)
  assert.ok(levelled.lifts.every((l) => Math.abs(l - high) < 1e-6), `lifts ${[...levelled.lifts]}`)
  const riser = levelled.riser!
  assert.ok(Math.abs(riser.level - high) < 1e-6)
  const cells = riserCells(riser, all)
  for (let i = 0; i < cells.length; i++) {
    assert.equal(cells[i], stepped.lifts[i] === 0 ? 1 : 0, `cell ${i}`)
  }

  const { inner } = shellOffsets(upper)
  const geo = buildRiserShell(field, upper, levelled.lifts, riser, all)!
  geo.computeBoundingBox()
  const box = geo.boundingBox!
  assert.ok(Math.abs(box.min.z - RISER_FLOOR_MM) < 1e-3, `bottom ${box.min.z}`)
  assert.ok(Math.abs(box.max.z - (inner + high)) < 1e-3, `top ${box.max.z}`)
  // Only under the cells with nothing below them (the bottom half: −y).
  assert.ok(box.max.y <= 0.01, `riser reaches y ${box.max.y}`)

  // Only printed cells set the level: over the lower half nothing prints.
  const bottomOnly = (i: number) => Math.floor(i / 4) >= 2
  assert.equal(stickerLifts(field, { ...upper, levelTop: true }, [lower], bottomOnly).riser, null)

  // Nothing below, or a flush sticker: no riser.
  assert.equal(stickerLifts(field, { ...upper, levelTop: true }, [], all).riser, null)
  const flush = stickerLifts(field, { ...upper, mode: 'inset', levelTop: true }, [lower], all)
  assert.equal(flush.riser, null)
  assert.ok(flush.lifts.every((l) => l === 0))
}

/**
 * Flush stack-down: overlapping Flush stickers keep the top one level with the
 * surface and sink each one below under the floors above it. On top stickers
 * in between neither sink nor are sunk.
 */
function testFlushStackDown() {
  const bottom = slabLayer(sampleSticker({ id: 'bottom', mode: 'inset', insetMm: 0.6 }), 4, () => true)
  const raised = slabLayer(sampleSticker({ id: 'raised', mode: 'raise' }), 4, () => true)
  // The middle one covers only the image's top half (+y), the top one all of it.
  const middle = slabLayer(
    sampleSticker({ id: 'middle', mode: 'inset', insetMm: 0.4 }),
    4,
    (_, gy) => gy < 2,
  )
  const top = slabLayer(sampleSticker({ id: 'top', mode: 'inset', insetMm: 0.5 }), 4, () => true)
  const out = applyFlushStackDown([bottom, raised, middle, top])

  assert.ok(out[3]!.lifts.every((l) => l === 0), 'top stays flush')
  assert.ok(out[1]!.lifts.every((l) => l === 0), 'On top untouched')
  for (let i = 0; i < 16; i++) {
    const gy = Math.floor(i / 4)
    assert.ok(Math.abs(out[2]!.lifts[i]! + (gy < 2 ? 0.5 : 0)) < 1e-6, `middle ${i}: ${out[2]!.lifts[i]}`)
    // Under both: below the middle's floor (0.5 + 0.4); under the top alone: 0.5.
    const want = gy < 2 ? 0.9 : 0.5
    assert.ok(Math.abs(out[0]!.lifts[i]! + want) < 1e-6, `bottom ${i}: ${out[0]!.lifts[i]}`)
  }
  // The input layers are left as they were.
  assert.ok(bottom.lifts.every((l) => l === 0))

  // Its shell: from the stack's floor up to a hair into the floor above.
  const { inner, outer } = shellOffsets(bottom.sticker)
  const shell = shellsByMix(bottom.field, new Int16Array(16).fill(0), out[0]!.lifts, inner, outer).get(0)!
  shell.computeBoundingBox()
  const box = shell.boundingBox!
  assert.ok(Math.abs(box.min.z + 0.9 + 0.6) < 1e-3, `bottom floor ${box.min.z}`)
  assert.ok(box.max.z < -0.5 + 0.05, `bottom top ${box.max.z}`)

  // Not overlapping: nothing sinks.
  const apart = slabLayer(
    sampleSticker({ id: 'apart', mode: 'inset', position: [40, 40, 0] }),
    4,
    () => true,
  )
  assert.ok(applyFlushStackDown([apart, top])[0]!.lifts.every((l) => l === 0))
}

/** A Flush sticker resolves with the Flush stickers above it; others don't. */
function testStackResolveEnd() {
  const s = (mode: 'inset' | 'raise') => ({ mode })
  const stack = [s('inset'), s('raise'), s('inset'), s('raise')]
  assert.equal(stackResolveEnd(stack, 0), 2)
  assert.equal(stackResolveEnd(stack, 1), 1)
  assert.equal(stackResolveEnd(stack, 2), 2)
  assert.equal(stackResolveEnd(stack, 3), 3)
}

/**
 * Object-filament cells: left out where they reach the sticker's outside,
 * printed where the picture encloses them, so the top has no pits.
 */
function testObjectCellsLeftOutOnlyOutside() {
  // 7 × 5 grid, from a picture with a white background and a white highlight:
  //   . . . . . . .    . clear (prints nothing)
  //   . W W W W W .    W object filament (white)
  //   . W B B B W .    B blue
  //   . W B W B W .
  //   . . B B B . .
  const rows = ['.......', '.WWWWW.', '.WBBBW.', '.WBWBW.', '..BBB..']
  const W = 7
  const H = rows.length
  const at = (ch: string) => Uint8Array.from(rows.join(''), (c) => (c === ch ? 1 : 0))
  const object = at('W')
  const printing = Uint8Array.from(rows.join(''), (c) => (c === '.' ? 0 : 1))
  const out = objectCellsToLeaveOut(object, printing, W, H)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      // The highlight in the middle of the blue is enclosed: it prints.
      const expected = rows[y]![x] === 'W' && !(x === 3 && y === 3) ? 1 : 0
      assert.equal(out[i], expected, `cell ${x},${y}`)
    }
  }
  // A white cell on the grid's edge counts as outside, with no clear cell next to it.
  const edge = objectCellsToLeaveOut(Uint8Array.from([1, 0, 0]), Uint8Array.from([1, 1, 1]), 3, 1)
  assert.deepEqual([...edge], [1, 0, 0])
  // A wholly white sticker is all background: none of it prints.
  const all = objectCellsToLeaveOut(new Uint8Array(9).fill(1), new Uint8Array(9).fill(1), 3, 3)
  assert.ok(all.every((v) => v === 1))
}

const tests: [string, () => void][] = [
  ['objectCellsLeftOutOnlyOutside', testObjectCellsLeftOutOnlyOutside],
  ['levelTopRiser', testLevelTopRiser],
  ['insetNeverLifts', testInsetNeverLifts],
  ['insetShellIsSunk', testInsetShellIsSunk],
  ['flushStackDown', testFlushStackDown],
  ['stackResolveEnd', testStackResolveEnd],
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

// Flush wall check: on a 4 mm slab every cell sees 4 mm of model behind it.
{
  const slab = new THREE.BoxGeometry(60, 60, 4, 30, 30, 1)
  slab.translate(0, 0, -2)
  const field = projectStickerField(slab, sampleSticker({ mode: 'inset' }), 8, 8)
  const walls = cellWallThicknessMm(slab, field)
  assert.equal(walls.length, 64)
  for (const w of walls) assert.ok(Math.abs(w - 4) < 1e-3, `wall ${w}`)
  console.log('flush wall thickness ok')
}

// Flush wall check on a concave valley (10 mm thick at the bottom): cell
// centres sit just outside the model there, and must still see the far side.
{
  const R = 15
  const shape = new THREE.Shape()
  shape.moveTo(-20, 0)
  shape.lineTo(20, 0)
  for (let i = 0; i <= 200; i++) {
    const x = 20 - i * 0.2
    shape.lineTo(x, 10 + Math.min((x * x) / (2 * R), 8))
  }
  shape.lineTo(-20, 0)
  const valley = new THREE.ExtrudeGeometry(shape, { depth: 40, bevelEnabled: false })
  valley.rotateX(Math.PI / 2)
  valley.translate(0, 20, 0)
  const sticker = sampleSticker({ mode: 'inset', position: [0, 0, 12], width: 16, height: 16 })
  const field = projectStickerField(valley, sticker, 40, 40)
  const walls = Array.from(cellWallThicknessMm(valley, field)).filter(Number.isFinite)
  assert.ok(walls.length > 1000, `cells ${walls.length}`)
  for (const w of walls) assert.ok(w > 9.99, `concave wall ${w}`)
  console.log('flush wall thickness on a concave surface ok')
}

// A genuinely thin part still reads thin.
{
  const plate = new THREE.BoxGeometry(60, 60, 0.8, 30, 30, 1)
  plate.translate(0, 0, -0.4)
  const field = projectStickerField(plate, sampleSticker({ mode: 'inset' }), 8, 8)
  for (const w of cellWallThicknessMm(plate, field)) assert.ok(Math.abs(w - 0.8) < 1e-3, `wall ${w}`)
  console.log('thin flush wall ok')
}
