import assert from 'node:assert/strict'
import {
  createLinePump,
  acquireTd1sPort,
  getGrantedTd1sPorts,
  isTd1sUsbPort,
  parseTd1sCsv,
  parseTd1sFlexible,
  parseTd1sMeasurement,
  readTd1sOnce,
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
  // TD-0 has no colour sensor: flagged, not reported as black filament.
  assert.equal(m!.hasColor, false)
  assert.equal(parseTd1sMeasurement('5856212600,,,,3.7,7A2938')!.hasColor, true)
}

/** A reader whose chunks arrive later than the pump's short read deadlines. */
function slowReader(chunks: string[], delayMs: number) {
  const enc = new TextEncoder()
  let i = 0
  let cancelled = false
  let reads = 0
  const reader = {
    read: () => {
      reads++
      return new Promise<{ value?: Uint8Array; done: boolean }>((resolve) => {
        setTimeout(() => {
          if (cancelled || i >= chunks.length) resolve({ done: true })
          else resolve({ value: enc.encode(chunks[i++]), done: false })
        }, delayMs)
      })
    },
    cancel: async () => {
      cancelled = true
    },
    releaseLock: () => {},
  }
  return { reader: reader as unknown as ReadableStreamDefaultReader<Uint8Array>, reads: () => reads }
}

async function testPumpKeepsChunksAcrossTimeouts() {
  // Chunks take 30 ms; every nextLine gives up after 5 ms. The old pump started
  // a fresh read each time and the abandoned reads swallowed the data.
  const { reader, reads } = slowReader(['clearSc', 'reen\r\n58562', '12600,,,,3.7,7A2938\n'], 30)
  const pump = createLinePump(reader)
  const lines: string[] = []
  const start = Date.now()
  while (lines.length < 2 && Date.now() - start < 2000) {
    const line = await pump.nextLine(Date.now() + 5)
    if (line) lines.push(line)
  }
  assert.deepEqual(lines, ['clearScreen', '5856212600,,,,3.7,7A2938'])
  assert.ok(reads() <= 4, `one read in flight at a time, got ${reads()} reads`)
  assert.equal(parseTd1sMeasurement(lines[1])!.td, 3.7)
  await pump.release()
}

async function testPumpAbortWakesWaitingRead() {
  const { reader } = slowReader(['x'], 1000)
  const abort = new AbortController()
  const pump = createLinePump(reader, abort.signal)
  setTimeout(() => abort.abort(), 20)
  await assert.rejects(pump.nextLine(Date.now() + 5000), (err: Error) => err.name === 'AbortError')
  await pump.release()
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

const usbPort = (usbVendorId: number, usbProductId: number) =>
  ({ getInfo: () => ({ usbVendorId, usbProductId }) }) as SerialPort
const td1Port = () => usbPort(TD1S_USB_VENDOR_ID, TD1S_USB_PRODUCT_ID)
/** A paired device that is not a TD-1 (e.g. a printer's USB serial). */
const printerPort = () => usbPort(0x2c99, 0x0002)

/** Fake navigator.serial: `getPorts` returns `paired`; `requestPort` runs `pick`. */
function fakeSerial(paired: SerialPort[], pick: () => SerialPort = () => {
  throw new DOMException('No port selected by the user.', 'NotFoundError')
}) {
  const calls = { requestPort: 0 }
  Object.defineProperty(globalThis.navigator, 'serial', {
    configurable: true,
    value: {
      getPorts: async () => paired,
      requestPort: async () => {
        calls.requestPort++
        const port = pick()
        if (!paired.includes(port)) paired.push(port)
        return port
      },
    },
  })
  return calls
}

async function testGrantedPortsAreOnlyTd1() {
  const printer = printerPort()
  const td1 = td1Port()
  const calls = fakeSerial([printer, td1])
  assert.deepEqual(await getGrantedTd1sPorts(), [td1])
  assert.equal(await acquireTd1sPort(), td1)
  assert.equal(calls.requestPort, 0)
}

async function testOtherPairedDeviceIsNeverReused() {
  // Only a printer is paired: ask the user instead of opening the printer.
  const printer = printerPort()
  const td1 = td1Port()
  const calls = fakeSerial([printer], () => td1)
  assert.deepEqual(await getGrantedTd1sPorts(), [])
  assert.equal(await acquireTd1sPort(), td1)
  assert.equal(calls.requestPort, 1)
  // Cancelling the chooser with no TD-1 paired fails rather than falling back.
  fakeSerial([printerPort()])
  await assert.rejects(acquireTd1sPort(), { name: 'NotFoundError' })
}

async function testCancelReusesPairedTd1() {
  const td1 = td1Port()
  const calls = fakeSerial([printerPort(), td1])
  assert.equal(await acquireTd1sPort({ forcePrompt: true }), td1)
  assert.equal(calls.requestPort, 1)
}

async function testPickedPortWithoutIdsIsReused() {
  // A TD-1 whose port reports no USB ids: the user picks it once.
  const bare = { getInfo: () => ({}) } as SerialPort
  const statuses: string[] = []
  const calls = fakeSerial([printerPort()], () => bare)
  assert.equal(await acquireTd1sPort({ onStatus: (m) => statuses.push(m) }), bare)
  assert.ok(statuses.some((m) => /doesn.t report as a TD-1/.test(m)), statuses.join(' | '))
  assert.equal(await acquireTd1sPort(), bare)
  assert.equal(calls.requestPort, 1)
}

/** Fake USB-CDC port: `respond` maps each command line the host writes to device output. */
function fakePort(
  initial: string[],
  respond: (cmd: string) => string[] = () => [],
  firstDelayMs = 20,
) {
  const enc = new TextEncoder()
  const dec = new TextDecoder()
  const writes: string[] = []
  let controller!: ReadableStreamDefaultController<Uint8Array>
  let open = false
  const send = (c: ReadableStreamDefaultController<Uint8Array>, text: string) => {
    try {
      c.enqueue(enc.encode(text))
    } catch {
      /* host closed the port first */
    }
  }
  const port = {
    readable: null as ReadableStream<Uint8Array> | null,
    writable: null as WritableStream<Uint8Array> | null,
    async open() {
      if (open) throw new DOMException('already open', 'InvalidStateError')
      open = true
      port.readable = new ReadableStream<Uint8Array>({
        start(c) {
          controller = c
          initial.forEach((line, i) => setTimeout(() => send(c, line), firstDelayMs + 20 * i))
        },
      })
      port.writable = new WritableStream<Uint8Array>({
        write(chunk) {
          const cmd = dec.decode(chunk).trim()
          writes.push(cmd)
          for (const out of respond(cmd)) setTimeout(() => send(controller, out), 10)
        },
      })
    },
    async close() {
      if (port.readable?.locked || port.writable?.locked) throw new TypeError('locked')
      open = false
      port.readable = null
      port.writable = null
    },
    async setSignals() {},
    getInfo: () => ({}),
  }
  return { port: port as unknown as SerialPort, writes, isOpen: () => open }
}

async function testReadsStreamingDeviceWithoutCommands() {
  const { port, writes, isOpen } = fakePort(['clearScreen\r\n', '5856212600,,,,3.7,7A29', '38\r\n'])
  const m = await readTd1sOnce(port, { timeoutMs: 2000 })
  assert.equal(m.td, 3.7)
  assert.equal(m.color, '#7A2938')
  assert.deepEqual(writes, [], 'a talking device is never sent commands')
  assert.equal(isOpen(), false, 'port closed afterwards')
  // A second scan on the same port works (the old reader kept it locked open).
  assert.equal((await readTd1sOnce(port, { timeoutMs: 2000 })).td, 3.7)
}

async function testReadingAfterQuietSpell() {
  // The TD-1 is silent until filament goes in. The old reader abandoned a read
  // every 400 ms of silence, and those orphans swallowed the reading when it came.
  const { port } = fakePort(['5856212600,,,,3.7,7A2938\r\n'], undefined, 1500)
  const m = await readTd1sOnce(port, { timeoutMs: 5000, skipHandshake: true })
  assert.equal(m.color, '#7A2938')
}

async function testHandshakeWhenSilent() {
  const { port, writes } = fakePort([], (cmd) =>
    cmd === 'connect' ? ['ready\n'] : cmd === 'P' ? ['9,,,,1.2,00FF00\n'] : [],
  )
  const m = await readTd1sOnce(port, { timeoutMs: 6000 })
  assert.equal(m.color, '#00FF00')
  assert.ok(writes.includes('connect') && writes.includes('P'))
}

const tests: [string, () => void | Promise<void>][] = [
  ['parsesOfficialSample', testParsesOfficialSample],
  ['parsesLabeledSample', testParsesLabeledSample],
  ['acceptsHashPrefix', testAcceptsHashPrefix],
  ['digicratTrailingFields', testDigicratTrailingFields],
  ['flexibleTdLabel', testFlexibleTdLabel],
  ['td0TrailingComma', testTd0TrailingComma],
  ['ignoresControlAndShortLines', testIgnoresControlAndShortLines],
  ['usbIdMatch', testUsbIdMatch],
  ['grantedPortsAreOnlyTd1', testGrantedPortsAreOnlyTd1],
  ['otherPairedDeviceIsNeverReused', testOtherPairedDeviceIsNeverReused],
  ['cancelReusesPairedTd1', testCancelReusesPairedTd1],
  ['pickedPortWithoutIdsIsReused', testPickedPortWithoutIdsIsReused],
  ['pumpKeepsChunksAcrossTimeouts', testPumpKeepsChunksAcrossTimeouts],
  ['pumpAbortWakesWaitingRead', testPumpAbortWakesWaitingRead],
  ['readsStreamingDeviceWithoutCommands', testReadsStreamingDeviceWithoutCommands],
  ['readingAfterQuietSpell', testReadingAfterQuietSpell],
  ['handshakeWhenSilent', testHandshakeWhenSilent],
]

let failed = 0
for (const [name, fn] of tests) {
  try {
    await fn()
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
