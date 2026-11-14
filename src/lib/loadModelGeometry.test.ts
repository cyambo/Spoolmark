import assert from 'node:assert/strict'
import { detectModelKind, isSupportedModelFile } from './loadModelGeometry.js'

assert.equal(detectModelKind('part.STL'), 'stl')
assert.equal(detectModelKind('part.obj'), 'obj')
assert.equal(detectModelKind('part.3mf'), null)
assert.equal(detectModelKind(null), null)

assert.equal(isSupportedModelFile(new File([], 'a.stl')), true)
assert.equal(isSupportedModelFile(new File([], 'b.OBJ')), true)
assert.equal(isSupportedModelFile(new File([], 'c.3mf')), false)

console.log('loadModelGeometry.test.ts: ok')
