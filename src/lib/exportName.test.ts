import assert from 'node:assert/strict'
import { exportBaseName } from './exportName'

assert.equal(exportBaseName('  My boat ', 'x'), 'My boat')
assert.equal(exportBaseName('boat.3mf', 'x'), 'boat')
assert.equal(exportBaseName('boat.GLB ', 'x'), 'boat')
assert.equal(exportBaseName('boat.stl', 'x'), 'boat.stl')
assert.equal(exportBaseName('a/b:c?', 'x'), 'a-b-c-')
assert.equal(exportBaseName('', 'cube-stickers'), 'cube-stickers')
assert.equal(exportBaseName(' .3mf ', 'cube-stickers'), 'cube-stickers')

console.log('exportName tests passed')
