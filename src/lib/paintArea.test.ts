import assert from 'node:assert/strict'
import * as THREE from 'three'
import { areaKey, areaTest, withDab, extendStroke } from './paintArea'
import { projectStickerFieldCached } from './stickerProjection'
import type { PaintDab, Sticker } from '../types'

const dabs: PaintDab[] = [
  { center: [0, 0, 0], radiusMm: 5 },
  { center: [20, 0, 0], radiusMm: 1 },
  { center: [2, 0, 0], radiusMm: 1, erase: true },
]
const inArea = areaTest(dabs)
assert.ok(inArea(0, 0, 0))
assert.ok(inArea(-5, 0, 0))
assert.ok(inArea(20.5, 0, 0))
assert.ok(!inArea(2, 0, 0), 'erased')
assert.ok(!inArea(10, 0, 0))
assert.ok(!inArea(0, 0, 5.1))
// Painting over an erased spot brings it back.
assert.ok(areaTest([...dabs, { center: [2, 0, 0], radiusMm: 2 }])(2, 0, 0))

assert.equal(withDab(dabs, { center: [2.1, 0, 0], radiusMm: 1, erase: true }), null)
assert.equal(withDab(dabs, { center: [2.1, 0, 0], radiusMm: 1 })!.length, 4)

assert.equal(areaKey(undefined), '')
assert.notEqual(areaKey(dabs), areaKey(dabs.slice(0, 2)))
assert.equal(areaKey(dabs), areaKey(structuredClone(dabs)))

// A fast drag is filled in; a jump across the model isn't joined.
const from = { center: [0, 0, 0] as [number, number, number], radiusMm: 2 }
assert.equal(extendStroke([from], { center: [5, 0, 0], radiusMm: 2 })!.length, 6)
assert.equal(extendStroke([from], { center: [50, 0, 0], radiusMm: 2 })!.length, 2)

// A painted area cuts the projection itself, which the preview, the print
// check and the exports all read.
{
  const plate = new THREE.BoxGeometry(40, 40, 4, 40, 40, 1)
  const sticker = {
    id: 's',
    position: [0, 0, 2],
    normal: [0, 0, 1],
    rotation: 0,
    width: 20,
    height: 20,
    mode: 'inset',
    raiseMm: 0.4,
    cellMm: 1,
  } as unknown as Sticker
  const hits = (s: Sticker) => projectStickerFieldCached(plate, s).hits.flatMap((h) => h ?? [])
  const whole = hits(sticker)
  const area: PaintDab[] = [{ center: [-5, 0, 2], radiusMm: 4 }]
  const limited = hits({ ...sticker, area })
  assert.ok(limited.length > 0 && limited.length < whole.length)
  assert.ok(limited.every((h) => h.point.distanceTo(new THREE.Vector3(-5, 0, 2)) <= 4 + 1e-6))
  // The unpainted field is cached apart and is not cut.
  assert.equal(hits(sticker).length, whole.length)
}

console.log('paintArea tests passed')
