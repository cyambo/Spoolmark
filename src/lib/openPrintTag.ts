/**
 * OpenPrintTag files: the data of an NFC tag on a filament spool, as the
 * OpenPrintTag standard defines it (https://specs.openprinttag.org, MIT,
 * Prusa Research). One file is one spool, so Spoolmark reads one into a
 * filament and writes one filament as a tag.
 *
 * A tag holds an NDEF message with one record of MIME type
 * application/vnd.openprinttag. Its payload is three CBOR maps keyed by
 * integers: a meta section (where the other regions are), the main section
 * (what the material is) and an optional auxiliary section (what printers
 * update, plus vendor-specific keys). docs/filament-library.md says how
 * Spoolmark's filament fields map onto it.
 *
 * Files are the tag's whole memory as an NFC-V (ISO 15693) tag holds it:
 * capability container, NDEF TLV, terminator. That is what the spec's
 * utilities write and what tag writers copy onto a tag. Readers also take a
 * bare NDEF message.
 */
import type { Filament } from '../types'
import { decodeCbor, encodeCbor, type CborKey, type CborValue } from './cbor'
import { materialFamily } from './materials'
import { slicerFilamentType } from './slicerFilament'

export const OPENPRINTTAG_MIME = 'application/vnd.openprinttag'

/** The data size of the tags Prusa ships (ICODE SLIX2): what files are written at. */
export const OPENPRINTTAG_TAG_SIZE = 312

/** Main section keys Spoolmark reads or writes (data/main_fields.yaml). */
export const MAIN = {
  materialClass: 8,
  materialType: 9,
  materialName: 10,
  brandName: 11,
  primaryColor: 19,
  secondaryColor0: 20,
  transmissionDistance: 27,
  tags: 28,
  materialAbbreviation: 52,
  primaryColorLab: 59,
} as const

/** Auxiliary section keys (data/aux_fields.yaml). */
const AUX_GENERAL_PURPOSE_USER = 2

/**
 * Spoolmark's fields in the auxiliary section's general purpose range
 * (65400–65534), which belongs to whoever `general_purpose_range_user` names.
 * They hold what the standard has no field for, so a Spoolmark filament
 * comes back from a tag as it went in.
 */
export const SPOOLMARK_RANGE_USER = 'Spoolmrk'
export const VENDOR = {
  material: 65400,
  name: 65401,
  brand: 65402,
  source: 65403,
  tdApprox: 65404,
  libraryId: 65405,
  libraryUrl: 65406,
} as const

/** material_class: FFF (filament) is 0, SLA (resin) is 1. */
const MATERIAL_CLASS_FFF = 0

/** material_type, by abbreviation (data/material_type_enum.yaml). */
export const MATERIAL_TYPES: Readonly<Record<string, number>> = {
  PLA: 0, PETG: 1, TPU: 2, ABS: 3, ASA: 4, PC: 5, PCTG: 6, PP: 7, PA6: 8, PA11: 9, PA12: 10,
  PA612: 42, PA66: 11, CPE: 12, TPE: 13, HIPS: 14, PHA: 15, PET: 16, PEI: 17, PBT: 18, PVB: 19,
  PVA: 20, PEKK: 21, PEEK: 22, BVOH: 23, TPC: 24, PPS: 25, PPSU: 26, PVC: 27, PEBA: 28, PVDF: 29,
  PPA: 30, PCL: 31, PES: 32, PMMA: 33, POM: 34, PPE: 35, PS: 36, PSU: 37, TPI: 38, SBS: 39,
  OBC: 40, EVA: 41,
}
const TYPE_NAMES = new Map(Object.entries(MATERIAL_TYPES).map(([k, v]) => [v, k]))

/** Tags (data/tags_enum.yaml) a material's name can show. */
const TAG_WORDS: [RegExp, number][] = [
  [/\bsilk/i, 17],
  [/\bmatte?\b/i, 16],
  [/\bglitter|\bsparkle/i, 23],
]

/** Longest strings the main section allows, in UTF-8 bytes. */
const MAX_NAME_BYTES = 63
const MAX_BRAND_BYTES = 31
const MAX_ABBREVIATION_BYTES = 7

export interface OpenPrintTagData {
  main: Map<CborKey, CborValue>
  aux?: Map<CborKey, CborValue>
}

export class OpenPrintTagError extends Error {}

const utf8 = new TextEncoder()
const byteLength = (s: string) => utf8.encode(s).length

/** A string cut to at most `max` UTF-8 bytes, on a character boundary. */
function cutUtf8(s: string, max: number): string {
  let out = ''
  for (const ch of s) {
    if (byteLength(out + ch) > max) break
    out += ch
  }
  return out
}

// ---------------------------------------------------------------------------
// Reading

/** The OpenPrintTag record's payload in a tag dump or an NDEF message. */
export function findOpenPrintTagPayload(bytes: Uint8Array): Uint8Array {
  if (bytes[0] === 0xe1 || bytes[0] === 0xe2) return ndefPayload(tlvMessage(bytes))
  // Otherwise it can only be a bare NDEF message, whose first record says it begins one.
  const notOurs = new OpenPrintTagError('Not an OpenPrintTag file (no OpenPrintTag record)')
  if (!bytes.length || !(bytes[0]! & 0x80)) throw notOurs
  try {
    return ndefPayload(bytes)
  } catch {
    throw notOurs
  }
}

/** The NDEF message in an NFC-V tag's memory (capability container, then TLVs). */
function tlvMessage(bytes: Uint8Array): Uint8Array {
  // A 4-byte capability container, or 8 bytes when its size byte is 0.
  let pos = bytes.length > 2 && bytes[2] === 0 ? 8 : 4
  while (pos < bytes.length) {
    const tag = bytes[pos++]!
    if (tag === 0x00) continue // NULL TLV: no length
    if (tag === 0xfe) break // terminator
    if (pos >= bytes.length) break
    let len = bytes[pos++]!
    if (len === 0xff) {
      if (pos + 2 > bytes.length) break
      len = (bytes[pos]! << 8) | bytes[pos + 1]!
      pos += 2
    }
    if (tag === 0x03) {
      if (pos + len > bytes.length) throw new OpenPrintTagError('The tag data ends early')
      return bytes.subarray(pos, pos + len)
    }
    pos += len
  }
  throw new OpenPrintTagError('No NDEF message on this tag')
}

/** The payload of the message's OpenPrintTag record. */
function ndefPayload(msg: Uint8Array): Uint8Array {
  let pos = 0
  const mime = utf8.encode(OPENPRINTTAG_MIME)
  while (pos < msg.length) {
    const flags = msg[pos++]!
    const tnf = flags & 0x07
    const shortRecord = (flags & 0x10) !== 0
    const hasId = (flags & 0x08) !== 0
    if (pos + 1 > msg.length) break
    const typeLength = msg[pos++]!
    let payloadLength: number
    if (shortRecord) {
      if (pos + 1 > msg.length) break
      payloadLength = msg[pos++]!
    } else {
      if (pos + 4 > msg.length) break
      payloadLength = ((msg[pos]! << 24) | (msg[pos + 1]! << 16) | (msg[pos + 2]! << 8) | msg[pos + 3]!) >>> 0
      pos += 4
    }
    const idLength = hasId ? msg[pos++]! : 0
    const type = msg.subarray(pos, pos + typeLength)
    pos += typeLength + idLength
    if (pos + payloadLength > msg.length) throw new OpenPrintTagError('The tag data ends early')
    const payload = msg.subarray(pos, pos + payloadLength)
    pos += payloadLength
    // TNF 2 is a MIME type. The record must not be split into chunks.
    if (tnf === 2 && type.length === mime.length && type.every((b, i) => b === mime[i])) {
      if (flags & 0x20) throw new OpenPrintTagError('Chunked OpenPrintTag records are not allowed')
      return payload
    }
    if (flags & 0x40) break // last record
  }
  throw new OpenPrintTagError('Not an OpenPrintTag file (no OpenPrintTag record)')
}

const isMap = (v: CborValue): v is Map<CborKey, CborValue> => v instanceof Map

/** One section: the CBOR map at the start of its region. */
function readSection(payload: Uint8Array, offset: number, end: number): Map<CborKey, CborValue> {
  if (offset < 0 || offset >= end || end > payload.length) throw new OpenPrintTagError('A tag region is outside the data')
  const { value } = decodeCbor(payload.subarray(offset, end))
  if (!isMap(value)) throw new OpenPrintTagError('A tag section is not a CBOR map')
  return value
}

/** The meta, main and aux sections of an OpenPrintTag payload. */
export function readOpenPrintTagPayload(payload: Uint8Array): OpenPrintTagData {
  const { value: meta, end: metaSize } = decodeCbor(payload)
  if (!isMap(meta)) throw new OpenPrintTagError('Not an OpenPrintTag file (no meta section)')
  const int = (k: number) => {
    const v = meta.get(k)
    return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined
  }
  const mainOffset = int(0) ?? metaSize
  const auxOffset = int(2)
  // A region without a size runs to the next region or the payload's end.
  const stops = [mainOffset, auxOffset, payload.length].filter((x): x is number => x !== undefined).sort((a, b) => a - b)
  const regionEnd = (offset: number, size: number | undefined) =>
    size !== undefined ? offset + size : stops.find((s) => s > offset) ?? payload.length
  const main = readSection(payload, mainOffset, regionEnd(mainOffset, int(1)))
  let aux: Map<CborKey, CborValue> | undefined
  if (auxOffset !== undefined) {
    try {
      aux = readSection(payload, auxOffset, regionEnd(auxOffset, int(3)))
    } catch {
      // A damaged aux region (printers rewrite it) doesn't make the material unreadable.
      aux = undefined
    }
  }
  return { main, aux }
}

export function readOpenPrintTag(bytes: Uint8Array): OpenPrintTagData {
  return readOpenPrintTagPayload(findOpenPrintTagPayload(bytes))
}

// ---------------------------------------------------------------------------
// Writing

export interface WriteOptions {
  /** Data size of the tag, a multiple of 8: grown in steps of 8 when the data doesn't fit. */
  size?: number
  /** Smallest auxiliary region, in bytes (the spec recommends 32). */
  auxRegion?: number
}

/**
 * A tag's memory holding these sections, laid out as the spec's
 * nfc_initialize.py and rec_update.py lay it out: capability container, NDEF
 * TLV, one MIME record whose payload is the meta section, the main section
 * after it and the aux region at the end (on a 4-byte block), then the
 * terminator. Sections are indefinite-length maps with their keys in order.
 */
export function writeOpenPrintTag(data: OpenPrintTagData, options: WriteOptions = {}): Uint8Array {
  const main = encodeCbor(data.main, { indefinite: true })
  const aux = encodeCbor(data.aux ?? new Map(), { indefinite: true })
  const auxRegion = Math.max(options.auxRegion ?? 32, aux.length + 16)
  if (main.length > 512 || auxRegion > 512) throw new OpenPrintTagError('Too much data for an OpenPrintTag section')
  for (let size = options.size ?? OPENPRINTTAG_TAG_SIZE; size <= 2040; size += 8) {
    const out = layout(size, main, aux, auxRegion)
    if (out) return out
  }
  throw new OpenPrintTagError('Too much data for an OpenPrintTag tag')
}

function layout(size: number, main: Uint8Array, aux: Uint8Array, auxRegion: number): Uint8Array | null {
  const mime = utf8.encode(OPENPRINTTAG_MIME)
  const cc = [0xe1, 0x40, size / 8, 0x01]
  let tlvHeaderSize = 2
  let messageLength = size - cc.length - 1 - tlvHeaderSize
  if (messageLength > 0xfe) {
    tlvHeaderSize += 2
    messageLength -= 2
  }
  let recordHeaderSize = 3 + mime.length
  let payloadSize = messageLength - recordHeaderSize
  if (payloadSize > 255) {
    recordHeaderSize += 3
    payloadSize -= 3
    if (payloadSize <= 255) return null
  }
  const payloadStart = cc.length + tlvHeaderSize + recordHeaderSize
  // The aux region ends the payload, its start on a 4-byte block of the tag.
  let auxOffset = payloadSize - auxRegion
  auxOffset -= (payloadStart + auxOffset) % 4
  const meta = encodeCbor(new Map([[2, auxOffset]]))
  if (auxOffset < 0 || auxOffset - meta.length < main.length || auxOffset - meta.length < 4) return null

  const payload = new Uint8Array(payloadSize)
  payload.set(meta, 0)
  payload.set(main, meta.length)
  payload.set(aux, auxOffset)

  const out: number[] = [...cc]
  out.push(0x03)
  if (tlvHeaderSize === 2) out.push(messageLength)
  else out.push(0xff, messageLength >> 8, messageLength & 0xff)
  // One record: MB | ME | TNF 2 (MIME), short (SR) when the payload fits a byte.
  if (payloadSize <= 255) out.push(0xd2, mime.length, payloadSize)
  else out.push(0xc2, mime.length, payloadSize >>> 24, (payloadSize >> 16) & 0xff, (payloadSize >> 8) & 0xff, payloadSize & 0xff)
  out.push(...mime, ...payload, 0xfe)
  return Uint8Array.from(out)
}

// ---------------------------------------------------------------------------
// Filaments

const hex2 = (n: number) => n.toString(16).padStart(2, '0').toUpperCase()

/** CIE L*a*b* (D65) to an sRGB hex colour. */
export function labToHex([L, a, b]: [number, number, number]): string {
  const fy = (L + 16) / 116
  const fx = fy + a / 500
  const fz = fy - b / 200
  const inv = (t: number) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787)
  const X = 0.95047 * inv(fx)
  const Y = 1.0 * inv(fy)
  const Z = 1.08883 * inv(fz)
  const lin = [
    3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z,
    -0.969266 * X + 1.8760108 * Y + 0.041556 * Z,
    0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z,
  ]
  const gamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)
  return `#${lin.map((c) => hex2(Math.round(Math.min(1, Math.max(0, gamma(c))) * 255))).join('')}`
}

function rgbHex(v: CborValue): string | undefined {
  if (!(v instanceof Uint8Array) || v.length < 3 || v.length > 4) return undefined
  return `#${hex2(v[0]!)}${hex2(v[1]!)}${hex2(v[2]!)}`
}

const str = (v: CborValue) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const num = (v: CborValue) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

/** The tag's colour: primary, else its measured L*a*b*, else the first secondary colour. */
function tagColor(main: Map<CborKey, CborValue>): string | undefined {
  const rgb = rgbHex(main.get(MAIN.primaryColor))
  if (rgb) return rgb
  const lab = main.get(MAIN.primaryColorLab)
  if (Array.isArray(lab) && lab.length === 3 && lab.every((x) => num(x) !== undefined)) {
    return labToHex(lab as [number, number, number])
  }
  return rgbHex(main.get(MAIN.secondaryColor0))
}

/** The filament an OpenPrintTag file describes. Throws when it isn't one Spoolmark can use. */
export function openPrintTagToFilament(bytes: Uint8Array, id: string = crypto.randomUUID()): Filament {
  const { main, aux } = readOpenPrintTag(bytes)
  const materialClass = main.get(MAIN.materialClass)
  if (materialClass !== undefined && materialClass !== MATERIAL_CLASS_FFF) {
    throw new OpenPrintTagError('This tag is for resin, not filament')
  }
  const color = tagColor(main)
  if (!color) throw new OpenPrintTagError('This tag has no single colour (a multicolour or unknown filament)')
  const ours = aux?.get(AUX_GENERAL_PURPOSE_USER) === SPOOLMARK_RANGE_USER ? aux! : new Map<CborKey, CborValue>()

  const typeKey = main.get(MAIN.materialType)
  const typeName = typeof typeKey === 'number' ? TYPE_NAMES.get(typeKey) : undefined
  const brand = str(ours.get(VENDOR.brand)) ?? str(main.get(MAIN.brandName))
  const material = str(ours.get(VENDOR.material)) ?? str(main.get(MAIN.materialAbbreviation)) ?? typeName
  const name =
    str(ours.get(VENDOR.name)) ??
    str(main.get(MAIN.materialName)) ??
    ([brand, material].filter(Boolean).join(' ') || 'OpenPrintTag filament')

  const source = ours.get(VENDOR.source)
  const filament: Filament = {
    id,
    name,
    color,
    source: source === 'td1s' || source === 'filamentcolors' ? source : 'manual',
  }
  // Numbers are stored as the smallest float within 0.001 (TD 0.2 as a half
  // float, 0.19995…): read them to 3 decimals, as the spec's tools do.
  const rawTd = num(main.get(MAIN.transmissionDistance))
  const td = rawTd !== undefined ? Math.round(rawTd * 1000) / 1000 : undefined
  if (td !== undefined && td > 0) {
    filament.td = td
    if (ours.get(VENDOR.tdApprox) === true) filament.tdApprox = true
  }
  const libraryId = num(ours.get(VENDOR.libraryId))
  if (libraryId !== undefined) filament.libraryId = libraryId
  const libraryUrl = str(ours.get(VENDOR.libraryUrl))
  if (libraryUrl) filament.libraryUrl = libraryUrl
  if (material) filament.material = material
  if (brand) filament.brand = brand
  return filament
}

/**
 * The standard's material_type for a material as people write it: an exact
 * abbreviation ("PETG", "pa12"), else the base of "Silk PLA" or "PETG-CF".
 * Missing means PLA, as everywhere in Spoolmark; a material with no base
 * Spoolmark knows ("Wood") has no type.
 */
export function openPrintTagMaterialType(material: string | undefined): number | undefined {
  const m = (material ?? '').trim()
  const exact = MATERIAL_TYPES[m.toUpperCase()]
  if (exact !== undefined) return exact
  if (m && materialFamily(m) === 'Other') return undefined
  return MATERIAL_TYPES[slicerFilamentType(m).replace(/-(CF|GF)$/, '')]
}

/** The tag sections for a filament: the standard's fields, and Spoolmark's for the rest. */
export function filamentToOpenPrintTagData(f: Filament): OpenPrintTagData {
  const material = f.material?.trim() || undefined
  const brand = f.brand?.trim() || undefined
  const name = f.name.trim()
  const type = openPrintTagMaterialType(material)
  const typeName = type !== undefined ? TYPE_NAMES.get(type) : undefined
  const tags = TAG_WORDS.filter(([re]) => material && re.test(material)).map(([, key]) => key)
  const shortName = cutUtf8(name, MAX_NAME_BYTES)
  const shortBrand = brand ? cutUtf8(brand, MAX_BRAND_BYTES) : undefined
  const short = f.color.trim().replace(/^#/, '')
  const hex = short.length === 3 ? [...short].map((c) => c + c).join('') : short
  const rgb = Uint8Array.from([0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)))

  const main = new Map<CborKey, CborValue>([
    [MAIN.materialClass, MATERIAL_CLASS_FFF],
    [MAIN.materialType, type],
    [MAIN.materialName, shortName || undefined],
    [MAIN.brandName, shortBrand],
    [MAIN.primaryColor, rgb],
    [MAIN.transmissionDistance, f.td != null && f.td > 0 ? f.td : undefined],
    [MAIN.tags, tags.length ? tags : undefined],
    [
      MAIN.materialAbbreviation,
      material && material !== typeName && byteLength(material) <= MAX_ABBREVIATION_BYTES ? material : undefined,
    ],
  ])

  const vendor = new Map<CborKey, CborValue>([
    [VENDOR.material, material && material !== typeName ? material : undefined],
    [VENDOR.name, shortName !== name ? name : undefined],
    [VENDOR.brand, brand && shortBrand !== brand ? brand : undefined],
    [VENDOR.source, f.source !== 'manual' ? f.source : undefined],
    [VENDOR.tdApprox, f.td != null && f.tdApprox ? true : undefined],
    [VENDOR.libraryId, f.libraryId],
    [VENDOR.libraryUrl, f.libraryUrl?.trim() || undefined],
  ])
  const hasVendor = [...vendor.values()].some((v) => v !== undefined)
  const aux = hasVendor
    ? new Map<CborKey, CborValue>([[AUX_GENERAL_PURPOSE_USER, SPOOLMARK_RANGE_USER], ...vendor])
    : new Map<CborKey, CborValue>()
  return { main, aux }
}

/** A filament as an OpenPrintTag file (.bin). */
export function filamentToOpenPrintTag(f: Filament): Uint8Array {
  return writeOpenPrintTag(filamentToOpenPrintTagData(f))
}

/** A download name for a filament's tag file. */
export function openPrintTagFileName(f: Pick<Filament, 'name'>): string {
  const base = f.name
    .replace(/[^\w\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
  return `${base || 'filament'}.openprinttag.bin`
}
