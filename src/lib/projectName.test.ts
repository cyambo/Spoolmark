import assert from 'node:assert/strict'
import { cleanProjectName } from './projectName'

assert.equal(cleanProjectName('  My boat  '), 'My boat')
assert.equal(cleanProjectName('boat.spoolmark'), 'boat')
assert.equal(cleanProjectName('boat.SpoolMark '), 'boat')
assert.equal(cleanProjectName('a/b\\c:d*e?f"g<h>i|j'), 'a-b-c-d-e-f-g-h-i-j')
assert.equal(cleanProjectName('.hidden.'), 'hidden')
assert.equal(cleanProjectName('   '), '')
assert.equal(cleanProjectName('.spoolmark'), '')
assert.equal(cleanProjectName('v1.2 boat'), 'v1.2 boat')

console.log('projectName tests passed')
