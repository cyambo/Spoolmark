import assert from 'node:assert'
import { mixPercents } from './mixPercent.ts'

// The reported case: both halves rounded up and the label read 101%.
assert.deepStrictEqual(mixPercents([0.625, 0.375]), [63, 37])
assert.deepStrictEqual(mixPercents([0.3333, 0.3333, 0.3334]), [33, 33, 34])
assert.deepStrictEqual(mixPercents([0.5, 0.5]), [50, 50])
assert.deepStrictEqual(mixPercents([1]), [100])
assert.deepStrictEqual(mixPercents([0.125, 0.375, 0.5]), [13, 37, 50])
console.log('mixPercent tests passed')
