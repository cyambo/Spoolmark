import assert from 'node:assert/strict'
import {
  movedSticker,
  brushSizeAfterWheel,
  clampBrushSize,
  moveScaleAfterWheel,
  scaledSize,
  stampPlacement,
  wrapSpinDeg,
  BRUSH_MAX_MM,
  BRUSH_MIN_MM,
} from './stickerBrush'
import { uprightRotation } from './stickerFrame'

// Automatic size uses the model default; aspect keeps the long edge.
{
  const p = stampPlacement({ size: null, spinDeg: 0, wrapBack: false }, { normal: [0, 0, 1], size: 12 }, 2)
  assert.equal(p.width, 12)
  assert.equal(p.height, 6)
  assert.equal(p.rotation, 0)
}

// A set brush size wins over the model default; tall images keep height.
{
  const p = stampPlacement({ size: 30, spinDeg: 0, wrapBack: false }, { normal: [0, 0, 1], size: 12 }, 0.5)
  assert.equal(p.width, 15)
  assert.equal(p.height, 30)
}

// Spin is added to upright on the face it lands on.
{
  const normal: [number, number, number] = [1, 0, 0]
  const up: [number, number, number] = [0, 0, 1]
  const p = stampPlacement({ size: 10, spinDeg: 90, wrapBack: false }, { normal, up }, 1)
  assert.ok(Math.abs(p.rotation - (uprightRotation(normal, up) + Math.PI / 2)) < 1e-9)
}

// Stamps stop at the back unless the brush wraps round.
{
  const hit = { normal: [0, 0, 1] as [number, number, number], size: 10 }
  assert.equal(stampPlacement({ size: null, spinDeg: 0, wrapBack: false }, hit, 1).noWrapBack, true)
  assert.equal(stampPlacement({ size: null, spinDeg: 0, wrapBack: true }, hit, 1).noWrapBack, undefined)
}

assert.equal(clampBrushSize(0), BRUSH_MIN_MM)
assert.equal(clampBrushSize(1e6), BRUSH_MAX_MM)
assert.equal(clampBrushSize(NaN), BRUSH_MIN_MM)
assert.equal(wrapSpinDeg(190), -170)
assert.equal(wrapSpinDeg(-180), 180)
assert.equal(wrapSpinDeg(360), 0)
assert.ok(brushSizeAfterWheel(20, 100) < 20)
assert.ok(brushSizeAfterWheel(20, -100) > 20)

console.log('stickerBrush tests passed')

// Moving: scroll scales the sticker from its size, keeping the aspect.
{
  const s = { width: 20, height: 10 }
  const up = moveScaleAfterWheel(s, 1, -100)
  assert.ok(up > 1)
  assert.ok(moveScaleAfterWheel(s, 1, 100) < 1)
  const sized = scaledSize(s, up)
  assert.ok(Math.abs(sized.width / sized.height - 2) < 1e-9)
  assert.deepEqual(scaledSize(s, 1), s)
}

// Moving: the long edge stays within the brush limits.
{
  const s = { width: 20, height: 10 }
  let scale = 1
  for (let i = 0; i < 200; i++) scale = moveScaleAfterWheel(s, scale, -500)
  assert.ok(Math.abs(scaledSize(s, scale).width - BRUSH_MAX_MM) < 1e-6)
  for (let i = 0; i < 200; i++) scale = moveScaleAfterWheel(s, scale, 500)
  assert.ok(Math.abs(scaledSize(s, scale).width - BRUSH_MIN_MM) < 1e-6)
}

// Moving (Move or a drag): the new spot keeps the spin relative to upright.
{
  const s = { position: [0, 0, 5] as [number, number, number], normal: [0, 0, 1] as [number, number, number], rotation: 0.3, width: 20, height: 10, name: 'keep' }
  const up: [number, number, number] = [0, 0, 1]
  const moved = movedSticker(s, { position: [5, 0, 0], normal: [1, 0, 0] }, up)
  assert.deepEqual(moved.position, [5, 0, 0])
  assert.deepEqual(moved.normal, [1, 0, 0])
  assert.equal(moved.name, 'keep', 'other fields are kept')
  assert.equal(moved.width, 20)
  const spinBefore = s.rotation - uprightRotation(s.normal, up)
  const spinAfter = moved.rotation - uprightRotation(moved.normal, up)
  assert.ok(Math.abs(Math.atan2(Math.sin(spinAfter - spinBefore), Math.cos(spinAfter - spinBefore))) < 1e-9)
  assert.equal(movedSticker(s, { position: [1, 1, 1], normal: [0, 1, 0] }, undefined).rotation, 0.3)
  assert.equal(movedSticker(s, { position: [1, 1, 1], normal: [0, 0, 1] }, up, 2).height, 20)
}
