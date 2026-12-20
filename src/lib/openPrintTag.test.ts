import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { decodeCbor, encodeCbor, CborError, compactNumber } from './cbor'
import {
  MAIN,
  OPENPRINTTAG_TAG_SIZE,
  SPOOLMARK_RANGE_USER,
  VENDOR,
  filamentToOpenPrintTag,
  filamentToOpenPrintTagData,
  findOpenPrintTagPayload,
  labToHex,
  openPrintTagFileName,
  openPrintTagMaterialType,
  openPrintTagToFilament,
  readOpenPrintTag,
  writeOpenPrintTag,
} from './openPrintTag'
import type { Filament } from '../types'

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex')
const fromHex = (s: string) => new Uint8Array(Buffer.from(s, 'hex'))
const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../public/fixtures/openprinttag/${name}`, import.meta.url)))

// CBOR: what the tags use, encoded the way the spec's tools encode it.
{
  assert.equal(hex(encodeCbor(0)), '00')
  assert.equal(hex(encodeCbor(24)), '1818')
  assert.equal(hex(encodeCbor(1000)), '1903e8')
  assert.equal(hex(encodeCbor(-1)), '20')
  assert.equal(hex(encodeCbor(8594173675001)), '1b000007d0fcab45f9')
  assert.equal(hex(encodeCbor('Prusament')), '6950727573616d656e74')
  assert.equal(hex(encodeCbor(new Uint8Array([0x3d, 0x3e, 0x3d]))), '433d3e3d')
  // Numbers: the smallest float within 0.001 (the reference's CompactFloat).
  assert.equal(hex(encodeCbor(1.24)), 'f93cf6')
  assert.equal(hex(encodeCbor(1.27)), 'f93d14')
  assert.equal(hex(encodeCbor(0.4)), 'f93666')
  assert.equal(hex(encodeCbor(11.3)), 'fa4134cccd')
  assert.equal(hex(encodeCbor(129.3)), 'fa43014ccd')
  assert.equal(compactNumber(5).kind, 'int')
  // Maps: keys in order, definite or indefinite.
  const m = new Map<number, number | string | undefined>([[28, 1], [8, 0], [10, 'x'], [9, undefined]])
  assert.equal(hex(encodeCbor(m)), 'a308000a6178181c01')
  assert.equal(hex(encodeCbor(m, { indefinite: true })), 'bf08000a6178181c01ff')
  assert.equal(hex(encodeCbor([], { indefinite: true })), '9fff')
  // Decoding takes indefinite strings, tags, every float width and unsorted maps.
  assert.equal(decodeCbor(fromHex('7f62616263636465ff')).value, 'abcde')
  assert.equal(decodeCbor(fromHex('c11a514b67b0')).value, 1363896240)
  assert.equal(decodeCbor(fromHex('f93c00')).value, 1)
  assert.equal(decodeCbor(fromHex('f90001')).value, 2 ** -24)
  assert.equal(decodeCbor(fromHex('fb4014666666666666')).value, 5.1)
  const unsorted = decodeCbor(fromHex('a2181b01020a')).value as Map<number, number>
  assert.deepEqual([...unsorted.entries()], [[27, 1], [2, 10]])
  assert.throws(() => decodeCbor(fromHex('6a4142')), CborError)
  assert.throws(() => decodeCbor(fromHex('62c328')), CborError)
}

// The spec's own test tags (tests/encode_decode in the specification repo).
{
  // 01: Prusament PLA Galaxy Black, after a URL record, with RGBA colour and L*a*b*.
  const t1 = openPrintTagToFilament(fixture('spec-test-01.bin'), 'x')
  assert.deepEqual(t1, {
    id: 'x',
    name: 'PLA Prusa Galaxy Black',
    color: '#3D3E3D',
    source: 'manual',
    material: 'PLA',
    brand: 'Prusament',
  })
  const t2 = openPrintTagToFilament(fixture('spec-test-02.bin'), 'x')
  assert.equal(t2.name, 'PETG Jet Black')
  assert.equal(t2.material, 'PETG')
  assert.equal(t2.color, '#24292A')
  // 03: no brand, and an aux section a printer has written to.
  const t3 = openPrintTagToFilament(fixture('spec-test-03.bin'), 'x')
  assert.equal(t3.brand, undefined)
  assert.equal(t3.name, 'PETG Jet Black')
  const d3 = readOpenPrintTag(fixture('spec-test-03.bin'))
  assert.equal(d3.aux?.get(0), 444)
  assert.equal(d3.aux?.get(1), 'myhome')
  // 04: the abbreviation names the material better than the type does.
  const t4 = openPrintTagToFilament(fixture('spec-test-04.bin'), 'x')
  assert.equal(t4.material, 'PEKK-CF')
  assert.equal(t4.brand, '3DXTech')
  assert.equal(t4.name, 'CarbonX PEKK-A+CF15 Black')
  assert.equal(readOpenPrintTag(fixture('spec-test-04.bin')).main.get(33), 0.39990234375)
  // 05: TD as a double, an unknown key and an unknown tag, but no colour.
  const d5 = readOpenPrintTag(fixture('spec-test-05.bin'))
  assert.equal(d5.main.get(MAIN.transmissionDistance), 5.1)
  assert.equal(d5.main.get(65535), 'test')
  assert.deepEqual(d5.main.get(MAIN.tags), [23, 9429])
  assert.throws(() => openPrintTagToFilament(fixture('spec-test-05.bin')), /no single colour/)
  // The documentation's sample tag (304 bytes): TD 0.2 stored as a half float.
  const sample = openPrintTagToFilament(fixture('spec-sample-tag.bin'), 'x')
  assert.equal(sample.td, 0.2)
  assert.equal(sample.name, 'PLA Galaxy Black')
  assert.equal(sample.color, '#3D3E3D')
}

// Written the way the spec's tools write it: test 03 comes back byte for byte.
{
  const original = fixture('spec-test-03.bin')
  const again = writeOpenPrintTag(readOpenPrintTag(original), { size: 312, auxRegion: 32 })
  assert.equal(hex(again), hex(original))
}

const galaxy: Filament = {
  id: 'f1',
  name: 'Galaxy Black',
  color: '#3D3E3D',
  source: 'manual',
  td: 0.3,
  material: 'PLA',
  brand: 'Prusament',
}
const back = (f: Filament) => openPrintTagToFilament(filamentToOpenPrintTag(f), f.id)

// A filament with only standard fields: nothing in Spoolmark's range, 312 bytes.
{
  const bytes = filamentToOpenPrintTag(galaxy)
  assert.equal(bytes.length, OPENPRINTTAG_TAG_SIZE)
  assert.deepEqual(back(galaxy), galaxy)
  const { main, aux } = readOpenPrintTag(bytes)
  assert.equal(main.get(MAIN.materialClass), 0)
  assert.equal(main.get(MAIN.materialType), 0)
  assert.equal(main.get(MAIN.materialName), 'Galaxy Black')
  assert.equal(main.get(MAIN.brandName), 'Prusament')
  assert.deepEqual(main.get(MAIN.primaryColor), new Uint8Array([0x3d, 0x3e, 0x3d]))
  assert.equal(aux?.size, 0)
  // Layout: capability container for 312 bytes, NDEF TLV, one MIME record, terminator.
  assert.deepEqual([...bytes.subarray(0, 4)], [0xe1, 0x40, 39, 0x01])
  assert.deepEqual([...bytes.subarray(4, 8)], [0x03, 0xff, 0x01, 0x2f])
  assert.equal(bytes[8], 0xc2)
  assert.equal(bytes[bytes.length - 1], 0xfe)
  const payload = findOpenPrintTagPayload(bytes)
  const meta = decodeCbor(payload).value as Map<number, number>
  const auxOffset = meta.get(2)!
  assert.ok(payload.length - auxOffset >= 32, 'aux region of at least 32 bytes')
  assert.equal((payload.byteOffset + auxOffset) % 4, 0, 'aux region on a block')
}

// Everything the standard has no field for goes in Spoolmark's range and comes back.
{
  const library: Filament = {
    id: 'f2',
    name: 'Polymaker PolyTerra Charcoal Black with a name far longer than sixty-three bytes',
    color: '#2B2B2B',
    source: 'filamentcolors',
    td: 1.25,
    tdApprox: true,
    libraryId: 1234,
    libraryUrl: 'https://filamentcolors.xyz/swatch/1234/',
    material: 'Silk PLA',
    brand: 'Polymaker Polymaker Polymaker Polymaker',
  }
  assert.deepEqual(back(library), library)
  const { main, aux } = readOpenPrintTag(filamentToOpenPrintTag(library))
  assert.equal(new TextEncoder().encode(main.get(MAIN.materialName) as string).length <= 63, true)
  assert.equal(main.get(MAIN.brandName), 'Polymaker Polymaker Polymaker P')
  assert.equal(main.get(MAIN.materialType), 0)
  assert.deepEqual(main.get(MAIN.tags), [17])
  assert.equal(main.get(MAIN.materialAbbreviation), undefined)
  assert.equal(aux?.get(2), SPOOLMARK_RANGE_USER)
  assert.equal(aux?.get(VENDOR.material), 'Silk PLA')
  assert.equal(aux?.get(VENDOR.source), 'filamentcolors')
  // Another reader without Spoolmark's range still gets the material and TD.
  aux!.clear()
  const plain = openPrintTagToFilament(writeOpenPrintTag({ main, aux }), 'x')
  assert.equal(plain.material, 'PLA')
  assert.equal(plain.td, 1.25)
  assert.equal(plain.source, 'manual')

  // Unicode names are cut on a character, and other materials map as they can.
  const unicode: Filament = { id: 'u', name: 'Ж'.repeat(40), color: '#ABC', source: 'td1s', material: 'PETG-CF' }
  assert.deepEqual(back(unicode), { ...unicode, color: '#AABBCC' })
  const data = filamentToOpenPrintTagData(unicode)
  assert.equal(data.main.get(MAIN.materialName), 'Ж'.repeat(31))
  assert.equal(data.main.get(MAIN.materialType), 1)
  assert.equal(data.main.get(MAIN.materialAbbreviation), 'PETG-CF')
  const wood: Filament = { id: 'w', name: 'Wood', color: '#996633', source: 'manual', material: 'Wood' }
  assert.equal(filamentToOpenPrintTagData(wood).main.get(MAIN.materialType), undefined)
  assert.deepEqual(back(wood), wood)
  assert.equal(openPrintTagMaterialType(undefined), 0)
  assert.equal(openPrintTagMaterialType('pa12'), 10)
  assert.equal(openPrintTagMaterialType('Nylon'), undefined)
  assert.equal(openPrintTagMaterialType('PolyLite PETG'), 1)

  // A lot of data grows the tag in steps of 8 bytes.
  const long = { ...library, libraryUrl: 'https://filamentcolors.xyz/swatch/' + 'x'.repeat(200) }
  const big = filamentToOpenPrintTag(long)
  assert.ok(big.length > OPENPRINTTAG_TAG_SIZE)
  assert.equal(big[2]! * 8 >= big.length, true)
  assert.deepEqual(back(long), long)
}

// Colour from L*a*b* when there is no RGB; resin and other files are refused.
{
  assert.equal(labToHex([100, 0, 0]), '#FFFFFF')
  assert.equal(labToHex([0, 0, 0]), '#000000')
  assert.equal(labToHex([53.24, 80.09, 67.2]), '#FF0000')
  const labOnly = writeOpenPrintTag({ main: new Map<number, unknown>([[8, 0], [59, [53.24, 80.09, 67.2]]]) as never })
  assert.equal(openPrintTagToFilament(labOnly).color, '#FF0000')
  const resin = writeOpenPrintTag({ main: new Map<number, unknown>([[8, 1], [19, new Uint8Array([1, 2, 3])]]) as never })
  assert.throws(() => openPrintTagToFilament(resin), /resin/)
  assert.throws(() => openPrintTagToFilament(new TextEncoder().encode('{"filaments":[]}')), /Not an OpenPrintTag/)
  assert.throws(() => openPrintTagToFilament(new Uint8Array([0xe1, 0x40, 0x27, 0x01, 0xfe])), /No NDEF/)
  assert.throws(() => openPrintTagToFilament(fixture('spec-test-01.bin').subarray(0, 100)))
}

assert.equal(openPrintTagFileName({ name: 'Galaxy Black / 2' }), 'Galaxy-Black-2.openprinttag.bin')
assert.equal(openPrintTagFileName({ name: '  ' }), 'filament.openprinttag.bin')

console.log('openPrintTag tests passed')
