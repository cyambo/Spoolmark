import assert from 'node:assert/strict'
import { isTd1sUsbPort, parseTd1sMeasurement, TD1S_USB_PRODUCT_ID, TD1S_USB_VENDOR_ID } from './td1s'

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

function testUsbIdMatch() {
  const port = {
    getInfo: () => ({ usbVendorId: TD1S_USB_VENDOR_ID, usbProductId: TD1S_USB_PRODUCT_ID }),
  } as SerialPort
  assert.equal(isTd1sUsbPort(port), true)
  const other = {
    getInfo: () => ({ usbVendorId: 0x1234, usbProductId: 0x5678 }),
  } as SerialPort
  assert.equal(isTd1sUsbPort(other), false)
  const incomplete = {
    getInfo: () => ({}),
  } as SerialPort
  assert.equal(isTd1sUsbPort(incomplete), false)
}

const tests: [string, () => void][] = [
  ['parsesOfficialSample', testParsesOfficialSample],
  ['acceptsHashPrefix', testAcceptsHashPrefix],
  ['ignoresControlAndShortLines', testIgnoresControlAndShortLines],
  ['usbIdMatch', testUsbIdMatch],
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
