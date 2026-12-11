import assert from 'node:assert/strict'
import { detectModelKind, isSupportedModelFile, modelBaseName } from './loadModelGeometry.js'

assert.equal(detectModelKind('part.STL'), 'stl')
assert.equal(detectModelKind('part.obj'), 'obj')
assert.equal(detectModelKind('part.3mf'), '3mf')
assert.equal(detectModelKind('part.3MF'), '3mf')
assert.equal(detectModelKind('part.step'), null)
assert.equal(detectModelKind(null), null)

assert.equal(isSupportedModelFile(new File([], 'a.stl')), true)
assert.equal(isSupportedModelFile(new File([], 'b.OBJ')), true)
assert.equal(isSupportedModelFile(new File([], 'c.3mf')), true)
assert.equal(isSupportedModelFile(new File([], 'd.amf')), false)

assert.equal(modelBaseName('benchy.3mf'), 'benchy')
assert.equal(modelBaseName('Part.STL'), 'Part')
assert.equal(modelBaseName(null), 'model')
assert.equal(modelBaseName(null, 'project'), 'project')

console.log('loadModelGeometry.test.ts: ok')
