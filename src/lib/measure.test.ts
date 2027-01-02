import assert from 'node:assert/strict'
import { distanceLabel, layerCount, measureClick } from './measure'

assert.equal(distanceLabel([0, 0, 0], [3, 4, 0]), '5.0 mm (X 3.0, Y 4.0, Z 0.0)')
assert.deepEqual(measureClick([], [1, 1, 1]), [[1, 1, 1]])
assert.deepEqual(measureClick([[1, 1, 1]], [2, 2, 2]), [[1, 1, 1], [2, 2, 2]])
assert.deepEqual(measureClick([[1, 1, 1], [2, 2, 2]], [3, 3, 3]), [[3, 3, 3]])
assert.equal(layerCount(8, 0.2), 40)
assert.equal(layerCount(8.1, 0.2), 41)
assert.equal(layerCount(0, 0.2), 1)

console.log('measure: ok')
