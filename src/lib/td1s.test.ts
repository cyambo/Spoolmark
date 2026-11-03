import assert from 'node:assert/strict'
import { parseTd1sMeasurement } from './td1s'

function testParsesOfficialSample() {
  const m = parseTd1sMeasurement('5856212600,,,,3.7,7A2938')
  assert.ok(m)
  assert.equal(m!.td, 3.7)
  assert.equal(m!.color, '#7A2938')
}

function testAcceptsHashPrefix() {
  const m = parseTd1sMeasurement('1,,,,2.5,#aabbcc')
  assert.ok(m)
  assert.equal(m!.color, '#AABBCC')
}

function testIgnoresControlAndShortLines() {
  assert.equal(parseTd1sMeasurement('clearScreen'), null)
  assert.equal(parseTd1sMeasurement('1,2,3'), null)
  assert.equal(parseTd1sMeasurement('1,2,3,4,nope,FFFFFF'), null)
}

const tests: [string, () => void][] = [
  ['parsesOfficialSample', testParsesOfficialSample],
  ['acceptsHashPrefix', testAcceptsHashPrefix],
  ['ignoresControlAndShortLines', testIgnoresControlAndShortLines],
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
