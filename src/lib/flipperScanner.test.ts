/**
 * Scanning with a Flipper Zero, and its .nfc files, against the simulated
 * Flipper in testTags.ts. Run: npx tsx src/lib/flipperScanner.test.ts
 */
import assert from 'node:assert/strict'
import { readFilamentFile } from './filamentLibrary'
import { parseFlipperNfc } from './flipperNfc'
import { FLIPPER_USB, NotFlipperError, SCAN_FILE, isFlipperPort, keyCachePath, readFlipperTag } from './flipperScanner'
import { filamentToOpenPrintTag } from './openPrintTag'
import { spoolFromDump } from './spoolTags'
import { scanTagOnPort } from './tagScanner'
import {
  SimulatedFlipper,
  bambuTagBlocks,
  flipperClassicFile,
  flipperNfcFile,
  flipperNtagFile,
  flipperSlixFile,
  ndefRecord,
  ntagWithNdef,
} from './testTags'

const json = new TextEncoder().encode(
  JSON.stringify({ protocol: 'openspool', version: '1.0', type: 'PETG', color_hex: '2266AA', brand: 'Generic' }),
)
const openSpool = flipperNtagFile(ntagWithNdef(ndefRecord(2, 'application/json', json)))

// An OpenPrintTag file is the tag's memory, so it stands in for a SLIX2 tag.
const prusaMemory = new Uint8Array(320)
prusaMemory.set(
  filamentToOpenPrintTag({ id: 'x', name: 'Prusament PETG Orange', color: '#FF6600', source: 'manual', material: 'PETG', td: 4.2 }),
)
const prusa = flipperSlixFile(prusaMemory)

// Scanning: the tag is dumped to the card, read back and removed.
{
  const flipper = new SimulatedFlipper({ nfcFile: openSpool, emptyDumps: 2 })
  const statuses: string[] = []
  const dump = await readFlipperTag(flipper, { onStatus: (m) => statuses.push(m) })
  assert.equal(spoolFromDump(dump).filament.name, 'Generic PETG #2266AA')
  assert.equal(flipper.commands.filter((c) => c.startsWith('dump')).length, 3)
  assert.equal(flipper.files.size, 0, 'the scan file is removed')
  assert.equal(flipper.commands.at(-1), `storage remove ${SCAN_FILE}`)
  assert.match(statuses[0]!, /back of the Flipper/)
}

// A Prusa OpenPrintTag tag (ISO 15693), which a PN532 can't read.
{
  const spool = spoolFromDump(await readFlipperTag(new SimulatedFlipper({ nfcFile: prusa })))
  assert.equal(spool.format, 'OpenPrintTag')
  assert.equal(spool.filament.name, 'Prusament PETG Orange')
  assert.equal(spool.filament.color, '#FF6600')
  // The tag stores TD as a small float.
  assert.ok(Math.abs(spool.filament.td! - 4.2) < 0.002)
}

// A Bambu Lab tag: its keys go on the card for the read, and come off again.
{
  const uid = Uint8Array.from([0x7a, 0x11, 0x22, 0x33])
  const blocks = await bambuTagBlocks(uid, { rgba: 0x00ae42ff })
  const cache = keyCachePath(uid)
  assert.equal(cache, '/ext/nfc/.cache/7A112233.keys')

  const flipper = new SimulatedFlipper({ locked: { uid, blocks } })
  const statuses: string[] = []
  const dump = await readFlipperTag(flipper, { onStatus: (m) => statuses.push(m) })
  assert.equal(spoolFromDump(dump).filament.name, 'Bambu Lab PLA Basic #00AE42')
  assert.equal(flipper.files.size, 0, 'no keys or scan file left behind')
  assert.ok(statuses.some((s) => s.startsWith('Unlocking')))

  // Keys the Flipper had saved for this tag are put back as they were.
  const had = new SimulatedFlipper({ locked: { uid, blocks } })
  had.files.set(cache, 'the Flipper’s own file')
  await readFlipperTag(had)
  assert.deepEqual([...had.files], [[cache, 'the Flipper’s own file']])

  // Saved keys that open none of it: the dump succeeds, but with nothing read.
  const partial = new SimulatedFlipper({ locked: { uid, blocks } })
  const noKeys = 'Filetype: Flipper NFC keys\nVersion: 1\n'
  partial.files.set(cache, noKeys)
  assert.equal(spoolFromDump(await readFlipperTag(partial)).format, 'Bambu Lab')
  assert.deepEqual([...partial.files], [[cache, noKeys]])

  // Another maker's locked tag doesn't open, and is left as it was too.
  const other = blocks.slice()
  for (let s = 0; s < 16; s++) other.fill(0xff, (s * 4 + 3) * 16, (s * 4 + 3) * 16 + 6)
  const foreign = new SimulatedFlipper({ locked: { uid, blocks: other } })
  await assert.rejects(readFlipperTag(foreign), /isn’t a Bambu Lab tag/)
  assert.equal(foreign.files.size, 0)
}

// What can go wrong says what to do.
{
  const fail = (options: ConstructorParameters<typeof SimulatedFlipper>[0], message: RegExp, timeoutMs?: number) =>
    assert.rejects(readFlipperTag(new SimulatedFlipper(options), { timeoutMs }), message)
  await fail({ noSdCard: true }, /SD card/)
  await fail({ nfcAppRunning: true }, /Close the NFC app/)
  await fail({ noNfcCommand: true }, /Update it/)
  await fail({}, /No tag read/, 30)
  await assert.rejects(readFlipperTag(new SimulatedFlipper({ silent: true })), NotFlipperError)
  const abort = new AbortController()
  abort.abort()
  await assert.rejects(readFlipperTag(new SimulatedFlipper(), { signal: abort.signal }), { name: 'AbortError' })
}

// Import… reads the same files.
{
  const bytes = (s: string) => new TextEncoder().encode(s)
  const read = readFilamentFile(bytes(prusa))
  assert.equal(read.kind, 'flipper')
  assert.equal(read.filaments[0]!.name, 'Prusament PETG Orange')
  // Windows line endings, as a file passed through an editor might have.
  assert.equal(readFilamentFile(bytes(openSpool.replace(/\n/g, '\r\n'))).filaments[0]!.color, '#2266AA')

  const uid = Uint8Array.from([0x7a, 0x11, 0x22, 0x33])
  const blocks = await bambuTagBlocks(uid, { rgba: 0x00ae42ff })
  const bambu = readFilamentFile(bytes(flipperClassicFile(blocks, uid)))
  assert.equal(bambu.filaments[0]!.name, 'Bambu Lab PLA Basic #00AE42')

  const locked = flipperClassicFile(blocks, uid).replace(/^Block 2: .*$/m, `Block 2: ${'?? '.repeat(16).trim()}`)
  assert.throws(() => parseFlipperNfc(locked), /couldn’t unlock/)
  assert.throws(() => parseFlipperNfc(flipperNfcFile('ISO14443-3A', uid, [])), /holds no filament data/)
  assert.throws(() => parseFlipperNfc(flipperNfcFile('SLIX', uid, [])), /no tag memory/)
}

// A port with the Flipper's USB ids is driven as a Flipper, with DTR on.
{
  const flipper = new SimulatedFlipper({ nfcFile: openSpool })
  let dtr = false
  let closed = false
  const port = {
    getInfo: () => FLIPPER_USB,
    async open() {},
    async setSignals(s: { dataTerminalReady?: boolean }) {
      dtr = !!s.dataTerminalReady
    },
    readable: new ReadableStream<Uint8Array>({
      async pull(controller) {
        const bytes = await flipper.read(Date.now() + 50)
        if (bytes) controller.enqueue(bytes)
      },
    }),
    writable: new WritableStream<Uint8Array>({ write: (b) => flipper.write(b) }),
    async close() {
      closed = true
    },
  }
  const dump = await scanTagOnPort(port as unknown as SerialPort)
  assert.equal(spoolFromDump(dump).format, 'OpenSpool')
  assert.ok(dtr && closed)
}

assert.ok(isFlipperPort({ getInfo: () => FLIPPER_USB }))
assert.ok(!isFlipperPort({ getInfo: () => ({ usbVendorId: 0x1a86, usbProductId: 0x7523 }) }))

console.log('flipperScanner.test.ts: passed')
