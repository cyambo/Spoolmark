import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { bambuSectorKeys, parseBambuBlocks } from './bambuTag'
import { ndefRecords, type2NdefMessage } from './ndef'
import { openPrintTagToFilament } from './openPrintTag'
import {
  SpoolTagError,
  bambuToSpool,
  dumpIsTigerTag,
  openSpoolToSpool,
  spoolFromDump,
  tagHexColor,
  tigerTagToSpool,
} from './spoolTags'
import { bambuTagBlocks, ndefRecord, ntagUid, ntagWithNdef, ntagWithRecord, tigerTagRecord } from './testTags'
import { parseTigerTag, parseTigerTagTables } from './tigerTag'

const fromHex = (s: string) => new Uint8Array(Buffer.from(s, 'hex'))
const utf8 = (s: string) => new TextEncoder().encode(s)
const tables = parseTigerTagTables(
  JSON.parse(readFileSync(new URL('../../public/data/tigertag-ids.json', import.meta.url), 'utf8')),
)
const ntag = (memory: Uint8Array) => ({ kind: 'ntag' as const, uid: ntagUid(), memory })

// ---------------------------------------------------------------------------
// Bambu Lab

// Blocks 0–19 of a real Bambu Lab PLA Basic "Bambu Green" tag, UID 02A8FF31,
// from the Bambu Lab RFID Library (github.com/queengooborg/Bambu-Lab-RFID-Library,
// GPL-3.0). Sector trailers (blocks 3, 7, 11, 15, 19) hold the A keys.
const BAMBU_GREEN = fromHex(
  [
    '02a8ff3164080400053102c456f9b790',
    '4130302d473036004746413030000000',
    '504c4100000000000000000000000000',
    'f3cb2b72099c8787876936836d9e011c',
    '504c4120426173696300000000000000',
    '00ae42ffe80300000000e03f00000000',
    '3700080000000000e600be0000000000',
    '822bbb2ac7bb878787695e0a75ab8437',
    '88138813e803e8039a99193fcdcc4c3e',
    'aff2621db9854553be1cc95a1e45206d',
    '00000000ab0f00000000000000000000',
    'e0f24cc466ba87878769fae99d4ae8ad',
    '323032365f30335f30315f31325f3133',
    '32365f30335f30315f31320000000000',
    '000000004a0100000000000000000000',
    '152b7cb7af6487878769eda610dc7825',
    '02000100000000000000000000000000',
    '00000000000000000000000000000000',
    '00000000000000000000000000000000',
    '148f5784ed5187878769d09a058da42e',
  ].join(''),
)

// The keys the UID derives are the ones in that tag's sector trailers.
{
  const keys = await bambuSectorKeys(fromHex('02a8ff31'))
  assert.equal(keys.length, 16)
  for (const [sector, block] of [[0, 3], [1, 7], [2, 11], [3, 15], [4, 19]] as const) {
    assert.equal(
      Buffer.from(keys[sector]!).toString('hex'),
      Buffer.from(BAMBU_GREEN.subarray(block * 16, block * 16 + 6)).toString('hex'),
      `sector ${sector} key`,
    )
  }
}

{
  const d = parseBambuBlocks(BAMBU_GREEN)
  assert.equal(d.variantId, 'A00-G06')
  assert.equal(d.materialId, 'GFA00')
  assert.equal(d.filamentType, 'PLA')
  assert.equal(d.detailedType, 'PLA Basic')
  assert.equal(d.color, '#00AE42')
  assert.equal(d.secondColor, undefined, 'format 2 with one colour has no second colour')
  assert.equal(d.weightGrams, 1000)
  assert.equal(d.diameter, 1.75)
  assert.equal(d.minHotend, 190)
  assert.equal(d.maxHotend, 230)

  const spool = bambuToSpool(BAMBU_GREEN)
  assert.equal(spool.format, 'Bambu Lab')
  assert.deepEqual(spool.filament, {
    name: 'Bambu Lab PLA Basic #00AE42',
    color: '#00AE42',
    source: 'manual',
    material: 'PLA Basic',
    brand: 'Bambu Lab',
  })
  assert.deepEqual(spool.notes, [])
}

// A dual-colour spool keeps its first colour and says so.
{
  const blocks = await bambuTagBlocks(fromHex('11223344'), {
    detailedType: 'PLA Silk',
    rgba: 0xd4af37ff,
    secondAbgr: 0xff3a2bc0, // ABGR, stored reversed: #C02B3A
  })
  const spool = spoolFromDump({ kind: 'mifare-classic', uid: fromHex('11223344'), blocks })
  assert.equal(spool.filament.color, '#D4AF37')
  assert.equal(spool.filament.material, 'PLA Silk')
  assert.match(spool.notes[0]!, /#C02B3A/)
}

// Blank or foreign MIFARE Classic data isn't taken for a Bambu Lab tag.
assert.throws(() => bambuToSpool(new Uint8Array(20 * 16)), SpoolTagError)
assert.throws(() => bambuToSpool(BAMBU_GREEN.subarray(0, 100)), SpoolTagError)

// ---------------------------------------------------------------------------
// OpenSpool

assert.equal(tagHexColor('FFAABB'), '#FFAABB')
assert.equal(tagHexColor('#ffaabb'), '#FFAABB')
assert.equal(tagHexColor('FFAABB80'), '#FFAABB')
assert.equal(tagHexColor('red'), undefined)

{
  // The README's example record.
  const json = {
    protocol: 'openspool',
    version: '1.0',
    type: 'PLA',
    color_hex: 'FFAABB',
    brand: 'Generic',
    min_temp: '220',
    max_temp: '240',
  }
  const message = ndefRecord(2, 'application/json', utf8(JSON.stringify(json)))
  const spool = spoolFromDump(ntag(ntagWithNdef(message)))
  assert.equal(spool.format, 'OpenSpool')
  assert.deepEqual(spool.filament, {
    name: 'Generic PLA #FFAABB',
    color: '#FFAABB',
    source: 'manual',
    material: 'PLA',
    brand: 'Generic',
  })
}

{
  const spool = openSpoolToSpool({
    protocol: 'openspool',
    version: '1.0',
    type: 'PLA',
    subtype: 'Silk',
    color_hex: '#d4af37',
    additional_color_hexes: ['C0C0C0'],
  })
  assert.equal(spool.filament.material, 'Silk PLA', 'the subtype goes before the material, as Spoolmark writes it')
  assert.equal(spool.filament.brand, undefined)
  assert.equal(spool.filament.name, 'Silk PLA #D4AF37')
  assert.match(spool.notes[0]!, /#C0C0C0/)
  assert.equal(openSpoolToSpool({ protocol: 'openspool', type: 'PETG', subtype: 'Basic', color_hex: '000000' }).filament.material, 'PETG')
  assert.throws(() => openSpoolToSpool({ protocol: 'openspool', type: 'PLA' }), /no colour/)
  assert.throws(() => openSpoolToSpool({ type: 'PLA', color_hex: 'FFFFFF' }), /Not an OpenSpool/)
}

// A long JSON payload uses the 3-byte TLV length and a long record.
{
  const json = { protocol: 'openspool', version: '1.0', type: 'PETG', color_hex: '112233', brand: 'x'.repeat(300) }
  const message = ndefRecord(2, 'application/json', utf8(JSON.stringify(json)))
  assert.ok(message.length > 255)
  const memory = ntagWithNdef(message, ntagUid(), 888)
  assert.equal(type2NdefMessage(memory)?.length, message.length)
  assert.equal(spoolFromDump(ntag(memory)).filament.color, '#112233')
}

// ---------------------------------------------------------------------------
// TigerTag

{
  // The spec's §4 example: Rosa3D red PLA, TD 23.0, "Starter Red". Its table
  // gives the brand as 0x4E19 = 19961, but 0x4E19 is 19993: the registry's
  // Rosa3D is 19961 (0x4DF9).
  const record = tigerTagRecord({
    materialId: 0x954b,
    aspect1: 0x68,
    brandId: 19961,
    rgba: 0xff0000ff,
    td10: 0x00e6,
    message: 'Starter Red',
  })
  const d = parseTigerTag(record)
  assert.equal(d.version, 'TigerTag')
  assert.equal(d.materialId, 38219)
  assert.equal(d.brandId, 19961)
  assert.equal(d.color, '#FF0000')
  assert.equal(d.td, 23)
  assert.equal(d.diameter, 1.75)
  assert.equal(d.message, 'Starter Red')
  assert.deepEqual(d.moreColors, [])

  const memory = ntagWithRecord(record)
  assert.ok(dumpIsTigerTag(ntag(memory)))
  const spool = spoolFromDump(ntag(memory), { tigerTag: tables })
  assert.equal(spool.format, 'TigerTag')
  assert.deepEqual(spool.filament, {
    name: 'Rosa3D PLA Starter Red',
    color: '#FF0000',
    source: 'manual',
    material: 'PLA',
    brand: 'Rosa3D',
    td: 23,
  })
  assert.deepEqual(spool.notes, [])

  // Without the registry the ids stay unnamed, and the notes say so.
  const bare = tigerTagToSpool(record)
  assert.equal(bare.filament.material, undefined)
  assert.equal(bare.filament.name, 'Starter Red')
  assert.equal(bare.notes.length, 2)
}

{
  // §4.1: TigerTag+ Polymaker PLA, TD 25.0, no message; with a second colour.
  // The example's brand id (0xC5DC) isn't the registry's Polymaker (50604).
  const record = tigerTagRecord({
    id: 0xbc0fcb97,
    productId: 10,
    materialId: 0x954b,
    aspect1: 0x86,
    brandId: 50604,
    rgba: 0x89d9d9ff,
    color2: 0x112233,
    td10: 0x00fa,
  })
  const spool = tigerTagToSpool(record, tables)
  assert.equal(spool.format, 'TigerTag+')
  assert.equal(spool.filament.brand, 'Polymaker')
  assert.equal(spool.filament.material, `${tables.aspects['134']} PLA`)
  assert.equal(spool.filament.name, `Polymaker ${tables.aspects['134']} PLA #89D9D9`)
  assert.equal(spool.filament.td, 25)
  assert.match(spool.notes[0]!, /#112233/)
}

assert.throws(() => tigerTagToSpool(tigerTagRecord({ id: 0x6c41a2e1, materialId: 0, brandId: 0, rgba: 0 })), /blank/)
assert.throws(
  () => tigerTagToSpool(tigerTagRecord({ type: 0xad, materialId: 0, brandId: 0, rgba: 0 })),
  /resin/,
)
assert.equal(parseTigerTag(tigerTagRecord({ materialId: 1, brandId: 1, rgba: 0, td10: 0 })).td, undefined)
assert.equal(parseTigerTag(tigerTagRecord({ materialId: 1, brandId: 1, rgba: 0, td10: 1001 })).td, undefined)

// The bundled registry names the spec's examples.
assert.equal(tables.materials['38219'], 'PLA')
assert.equal(tables.brands['50604'], 'Polymaker')
assert.equal(tables.aspects['92'], 'Silk')
assert.throws(() => parseTigerTagTables({ materials: {} }), /brands/)

// ---------------------------------------------------------------------------
// OpenPrintTag records on a tag the reader can read

{
  // The spec's sample tag is NFC-V memory: a 4-byte capability container, then the NDEF TLV.
  const nfcv = new Uint8Array(readFileSync(new URL('../../public/fixtures/openprinttag/spec-sample-tag.bin', import.meta.url)))
  const len = nfcv[5] === 0xff ? (nfcv[6]! << 8) | nfcv[7]! : nfcv[5]!
  const start = nfcv[5] === 0xff ? 8 : 6
  const message = nfcv.subarray(start, start + len)
  assert.equal(ndefRecords(message)[0]?.type, 'application/vnd.openprinttag')
  const spool = spoolFromDump(ntag(ntagWithNdef(message, ntagUid(), 888)))
  assert.equal(spool.format, 'OpenPrintTag')
  const { id: _id, ...expected } = openPrintTagToFilament(nfcv)
  assert.deepEqual(spool.filament, expected)
}

// ---------------------------------------------------------------------------
// Tags with nothing to read

{
  const url = ndefRecord(1, 'U', Uint8Array.from([0x04, ...utf8('example.com')]))
  assert.throws(() => spoolFromDump(ntag(ntagWithNdef(url))), /web link/)
  const blank = ntagWithNdef(new Uint8Array())
  blank.set([0xfe], 16)
  assert.throws(() => spoolFromDump(ntag(blank)), /no filament data/)
  const noCc = new Uint8Array(180)
  assert.throws(() => spoolFromDump(ntag(noCc)), /no filament data/)
  const brokenJson = ndefRecord(2, 'application/json', utf8('{"protocol": "openspool", '))
  assert.throws(() => spoolFromDump(ntag(ntagWithNdef(brokenJson))), SpoolTagError)
}

console.log('spoolTags: ok')
