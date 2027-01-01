import assert from 'node:assert/strict'
import { areaKey, areaTest, withDab } from './paintArea'
import type { PaintDab } from '../types'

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

console.log('paintArea tests passed')
