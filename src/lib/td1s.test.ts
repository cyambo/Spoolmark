import assert from 'node:assert/strict'
import {
  isTd1sUsbPort,
  parseTd1sCsv,
  parseTd1sFlexible,
  parseTd1sMeasurement,
  TD0_USB_PRODUCT_ID,
  TD1S_USB_PRODUCT_ID,
  TD1S_USB_VENDOR_ID,
} from './td1s'

function testParsesOfficialSample() {
  const m = parseTd1sMeasurement('5856212600,,,,3.7,7A2938')
  assert.ok(m)
  assert.equal(m!.td, 3.7)
  assert.equal(m!.color, '#7A2938')
  assert.equal(m!.red, 0x7a)
  assert.equal(m!.green, 0x29)
  assert.equal(m!.blue, 0x38)
}

function testParsesLabeledSample() {
  const m = parseTd1sMeasurement('TD1S,1,2,3,1.40,C0392B')
  assert.ok(m)
  assert.equal(m!.td, 1.4)
  assert.equal(m!.color, '#C0392B')
}

function testAcceptsHashPrefix() {
  const m = parseTd1sMeasurement('1,,,,2.5,#aabbcc')
  assert.ok(m)
  assert.equal(m!.color, '#AABBCC')
}

function testDigicratTrailingFields() {
  // Extra columns before TD,HEX — Digicrat uses last two fields.
  const m = parseTd1sCsv('a,b,c,d,e,f,4.2,ABCDEF')
  assert.ok(m)
  assert.equal(m!.td, 4.2)
  assert.equal(m!.color, '#ABCDEF')
}

function testFlexibleTdLabel() {
  const m = parseTd1sFlexible('status,TD:,3.2,noise,7A2938')
  assert.ok(m)
  assert.equal(m!.td, 3.2)
  assert.equal(m!.color, '#7A2938')
}

function testTd0TrailingComma() {
  const m = parseTd1sFlexible('1,2,3,4,2.5,')
  assert.ok(m)
  assert.equal(m!.td, 2.5)
  assert.equal(m!.color, '#000000')
}

function testIgnoresControlAndShortLines() {
  assert.equal(parseTd1sMeasurement('clearScreen'), null)
  assert.equal(parseTd1sMeasurement('ready'), null)
  assert.equal(parseTd1sMeasurement('licensed'), null)
  assert.equal(parseTd1sMeasurement('display,Hello'), null)
  assert.equal(parseTd1sMeasurement('1,2,3'), null)
  assert.equal(parseTd1sMeasurement('1,2,3,4,nope,FFFFFF'), null)
}

function testUsbIdMatch() {
  const port = {
    getInfo: () => ({ usbVendorId: TD1S_USB_VENDOR_ID, usbProductId: TD1S_USB_PRODUCT_ID }),
  } as SerialPort
  assert.equal(isTd1sUsbPort(port), true)
  const td0 = {
    getInfo: () => ({ usbVendorId: TD1S_USB_VENDOR_ID, usbProductId: TD0_USB_PRODUCT_ID }),
  } as SerialPort
  assert.equal(isTd1sUsbPort(td0), true)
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
  ['parsesLabeledSample', testParsesLabeledSample],
  ['acceptsHashPrefix', testAcceptsHashPrefix],
  ['digicratTrailingFields', testDigicratTrailingFields],
  ['flexibleTdLabel', testFlexibleTdLabel],
  ['td0TrailingComma', testTd0TrailingComma],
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
