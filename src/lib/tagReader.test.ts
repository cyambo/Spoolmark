import assert from 'node:assert/strict'
import { NotPn532Error, Pn532 } from './pn532'
import { spoolFromDump } from './spoolTags'
import { UnsupportedTagError, readSpoolTag, tagKind } from './tagReader'
import { pickGrantedPort, serialLink } from './tagScanner'
import { SimulatedPn532, bambuTagBlocks, ndefRecord, ntagUid, ntagWithNdef, ntagWithRecord, tigerTagRecord } from './testTags'

const fromHex = (s: string) => new Uint8Array(Buffer.from(s, 'hex'))
const utf8 = (s: string) => new TextEncoder().encode(s)
const openSpool = (color: string) =>
  ndefRecord(2, 'application/json', utf8(JSON.stringify({ protocol: 'openspool', version: '1.0', type: 'PETG', color_hex: color, brand: 'Generic' })))

assert.equal(tagKind({ sak: 0x00 }), 'ntag')
assert.equal(tagKind({ sak: 0x08 }), 'mifare-classic')
assert.equal(tagKind({ sak: 0x88 }), 'mifare-classic', 'bit 7 (another tag in the field) is ignored')
assert.equal(tagKind({ sak: 0x20 }), 'other')

// An OpenSpool NTAG215: found after two empty polls, read in 3-byte pieces.
{
  const memory = ntagWithNdef(openSpool('2266AA'))
  const sim = new SimulatedPn532({ kind: 'ntag', uid: ntagUid(), memory }, { emptyPolls: 2, chunk: 3 })
  const statuses: string[] = []
  const dump = await readSpoolTag(new Pn532(sim), { onStatus: (s) => statuses.push(s), timeoutMs: 5000 })
  assert.equal(dump.kind, 'ntag')
  // Pages 0–3 and the 504-byte data area the capability container gives, not the config pages after it.
  assert.equal(dump.kind === 'ntag' && dump.memory.length, 16 + 504)
  assert.deepEqual(dump.kind === 'ntag' && Array.from(dump.memory), Array.from(memory.subarray(0, 520)))
  assert.equal(Buffer.from(dump.uid).toString('hex'), '04a1b2c3d4e5f6')
  assert.equal(spoolFromDump(dump).filament.name, 'Generic PETG #2266AA')
  assert.match(statuses[0]!, /Hold the spool/)
}

// A TigerTag NTAG213: at least the record's pages are read.
{
  const memory = ntagWithRecord(tigerTagRecord({ materialId: 38219, brandId: 19961, rgba: 0x00ff00ff, td10: 31 }))
  const dump = await readSpoolTag(new Pn532(new SimulatedPn532({ kind: 'ntag', uid: ntagUid(), memory })))
  assert.ok(dump.kind === 'ntag' && dump.memory.length >= 0x28 * 4)
  const spool = spoolFromDump(dump)
  assert.equal(spool.format, 'TigerTag')
  assert.equal(spool.filament.color, '#00FF00')
  assert.equal(spool.filament.td, 3.1)
}

// A small tag (MIFARE Ultralight, 16 pages): the dump stops where the tag ends.
{
  const memory = new Uint8Array(64)
  memory.set([0xe1, 0x10, 0x06, 0x00], 12)
  memory.set([0x03, 0x00, 0xfe], 16)
  const sim = new SimulatedPn532({ kind: 'ntag', uid: ntagUid(), memory })
  const dump = await readSpoolTag(new Pn532(sim))
  assert.equal(dump.kind === 'ntag' && dump.memory.length, 64)
}

// A Bambu Lab tag: each sector opens with the key its UID derives.
{
  const uid = fromHex('02a8ff31')
  const blocks = await bambuTagBlocks(uid, { detailedType: 'PETG HF', filamentType: 'PETG', rgba: 0x303030ff })
  const dump = await readSpoolTag(new Pn532(new SimulatedPn532({ kind: 'mifare-classic', uid, blocks })))
  assert.equal(dump.kind, 'mifare-classic')
  const spool = spoolFromDump(dump)
  assert.equal(spool.filament.name, 'Bambu Lab PETG HF #303030')
  assert.equal(spool.filament.material, 'PETG HF')
}

// Another MIFARE Classic tag: its keys don't match, so it isn't read.
{
  const blocks = await bambuTagBlocks(fromHex('01020304'), { rgba: 0xffffffff })
  const sim = new SimulatedPn532({ kind: 'mifare-classic', uid: fromHex('0a0b0c0d'), blocks })
  await assert.rejects(readSpoolTag(new Pn532(sim)), (err: unknown) => {
    assert.ok(err instanceof UnsupportedTagError)
    assert.match(err.message, /isn’t a Bambu Lab/)
    return true
  })
}

// No tag before the time runs out, a cancel, and a port with no PN532.
{
  await assert.rejects(readSpoolTag(new Pn532(new SimulatedPn532(null)), { timeoutMs: 50 }), /No tag found/)
  const abort = new AbortController()
  setTimeout(() => abort.abort(), 30)
  await assert.rejects(
    readSpoolTag(new Pn532(new SimulatedPn532(null), abort.signal), { signal: abort.signal, timeoutMs: 10000 }),
    { name: 'AbortError' },
  )
  await assert.rejects(readSpoolTag(new Pn532(new SimulatedPn532(null, { silent: true }))), NotPn532Error)
}

// ---------------------------------------------------------------------------
// Web Serial glue

{
  const port = (vid: number, pid: number) => ({ getInfo: () => ({ usbVendorId: vid, usbProductId: pid }) }) as SerialPort
  const ch340 = port(0x1a86, 0x7523)
  const cp2102 = port(0x10c4, 0xea60)
  const td1 = port(0xe4b2, 0x0045)
  const remembered = { usbVendorId: 0x1a86, usbProductId: 0x7523 }
  assert.equal(pickGrantedPort([ch340, cp2102], null, remembered), ch340)
  assert.equal(pickGrantedPort([ch340, cp2102], cp2102, remembered), cp2102, 'the port picked this session comes first')
  assert.equal(pickGrantedPort([ch340, port(0x1a86, 0x7523)], null, remembered), null, 'two matching ports: ask')
  assert.equal(pickGrantedPort([td1], null, { usbVendorId: 0xe4b2, usbProductId: 0x0045 }), null, 'never the TD-1')
  assert.equal(pickGrantedPort([ch340], null, null), null)
}

// A read that times out keeps its place: the bytes that arrive later aren't lost.
{
  let push!: (b: Uint8Array) => void
  const readable = new ReadableStream<Uint8Array>({
    start(controller) {
      push = (b) => controller.enqueue(b)
    },
  })
  const written: Uint8Array[] = []
  const writable = new WritableStream<Uint8Array>({ write: (b) => void written.push(b) })
  const link = serialLink(readable.getReader(), writable.getWriter())
  assert.equal(await link.read(Date.now() + 20), null)
  push(Uint8Array.from([1, 2, 3]))
  assert.deepEqual(Array.from((await link.read(Date.now() + 500))!), [1, 2, 3])
  await link.write(Uint8Array.from([9]))
  assert.deepEqual(written.map((b) => Array.from(b)), [[9]])
  await link.release()
  await link.release()
}

console.log('tagReader: ok')
