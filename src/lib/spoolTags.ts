/**
 * What a filament spool's NFC tag says, as a filament for My filaments. The
 * tag scanner (tagScanner.ts) reads a tag's memory into a TagDump; this
 * module works out which format it holds and maps it onto Spoolmark's
 * filament fields. A Flipper Zero's reads come through flipperNfc.ts:
 *
 * - OpenSpool: an NDEF record of type application/json on an NTAG
 *   (https://github.com/spuder/OpenSpool).
 * - TigerTag and TigerTag+: a binary record on an NTAG (tigerTag.ts).
 * - Bambu Lab: MIFARE Classic 1K blocks (bambuTag.ts).
 * - OpenPrintTag: its NDEF record, when one is on a tag the reader can read
 *   (openPrintTag.ts). Prusa's own OpenPrintTag spools use ISO 15693 tags,
 *   which a Flipper Zero reads and a PN532 reader can't.
 *
 * README's "Scan a spool's tag" note lists which fields are kept.
 */
import type { Filament } from '../types'
import { parseBambuBlocks } from './bambuTag'
import { ndefRecords, type2NdefMessage } from './ndef'
import { OPENPRINTTAG_MIME, openPrintTagToFilament } from './openPrintTag'
import { isTigerTag, parseTigerTag, tigerTagAspect, type TigerTagTables } from './tigerTag'

/** A tag's memory as the scanner read it. */
export type TagDump =
  /** An NFC Forum Type 2 tag (NTAG21x, Ultralight): its pages from page 0. */
  | { kind: 'ntag'; uid: Uint8Array; memory: Uint8Array }
  /** A MIFARE Classic tag: its blocks from block 0 (sector trailers as read). */
  | { kind: 'mifare-classic'; uid: Uint8Array; blocks: Uint8Array }
  /** An ISO 15693 (NFC-V) tag's memory from block 0, which only a Flipper reads here. */
  | { kind: 'nfcv'; uid: Uint8Array; memory: Uint8Array }

export type SpoolTagFormat = 'OpenSpool' | 'TigerTag' | 'TigerTag+' | 'Bambu Lab' | 'OpenPrintTag'

export interface ScannedSpool {
  format: SpoolTagFormat
  /** The filament to save, for the user to check first. */
  filament: Omit<Filament, 'id'>
  /** What the tag holds that the filament can't keep, in a few words each. */
  notes: string[]
}

export class SpoolTagError extends Error {}

/** A name from its parts, skipping missing ones: "Bambu Lab PLA Basic #00AE42". */
const joinName = (...parts: (string | undefined)[]) =>
  parts
    .map((p) => p?.trim())
    .filter(Boolean)
    .join(' ')

/** `#RRGGBB` from "FFAABB", "#ffaabb" or "FFAABBCC" (alpha dropped), else undefined. */
export function tagHexColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(value.trim())
  return m ? `#${m[1]!.toUpperCase()}` : undefined
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

/** An OpenSpool record's JSON. Throws when it isn't one. */
export function openSpoolToSpool(json: unknown): ScannedSpool {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new SpoolTagError('Not an OpenSpool tag')
  const o = json as Record<string, unknown>
  if (typeof o.protocol !== 'string' || !/^openspool/i.test(o.protocol)) throw new SpoolTagError('Not an OpenSpool tag')
  const color = tagHexColor(o.color_hex)
  if (!color) throw new SpoolTagError('This OpenSpool tag has no color')
  const type = text(o.type)
  const subtype = text(o.subtype)
  // "Silk" + "PLA" reads as Spoolmark's "Silk PLA"; a plain subtype adds nothing.
  const material =
    subtype && type && !/^(basic|none|-|standard)$/i.test(subtype) && !type.toLowerCase().includes(subtype.toLowerCase())
      ? `${subtype} ${type}`
      : type
  const brand = text(o.brand)
  const notes: string[] = []
  const extra = Array.isArray(o.additional_color_hexes) ? o.additional_color_hexes.map(tagHexColor).filter(Boolean) : []
  if (extra.length) notes.push(`More colors on the tag (${extra.join(', ')}): Spoolmark keeps the first`)
  const filament: Omit<Filament, 'id'> = {
    name: joinName(brand, material, color),
    color,
    source: 'manual',
  }
  if (material) filament.material = material
  if (brand) filament.brand = brand
  return { format: 'OpenSpool', filament, notes }
}

/** A TigerTag record (the bytes from page 4), named with the registry tables when given. */
export function tigerTagToSpool(record: Uint8Array, tables?: TigerTagTables): ScannedSpool {
  let data
  try {
    data = parseTigerTag(record)
  } catch (err) {
    throw new SpoolTagError(err instanceof Error ? err.message : 'Not a TigerTag')
  }
  const notes: string[] = []
  const base = tables?.materials[String(data.materialId)]
  if (!base) notes.push(`Spoolmark doesn’t know this tag’s material (id ${data.materialId})`)
  const brand = tables?.brands[String(data.brandId)]
  if (!brand && data.brandId) notes.push(`Spoolmark doesn’t know this tag’s brand (id ${data.brandId})`)
  // The finish ("Silk", "Matt") goes before the material, as Spoolmark writes "Silk PLA".
  const aspect = tigerTagAspect(tables, data.aspect1)
  const material = base && aspect && !base.toLowerCase().includes(aspect.toLowerCase()) ? `${aspect} ${base}` : base
  if (data.moreColors.length) {
    notes.push(`More colors on the tag (${data.moreColors.join(', ')}): Spoolmark keeps the first`)
  }
  const filament: Omit<Filament, 'id'> = {
    name: joinName(brand, material, data.message || data.color),
    color: data.color,
    source: 'manual',
  }
  if (material) filament.material = material
  if (brand) filament.brand = brand
  if (data.td !== undefined) filament.td = data.td
  return { format: data.version, filament, notes }
}

/** A Bambu Lab tag's blocks. */
export function bambuToSpool(blocks: Uint8Array): ScannedSpool {
  let data
  try {
    data = parseBambuBlocks(blocks)
  } catch (err) {
    throw new SpoolTagError(err instanceof Error ? err.message : 'Not a Bambu Lab tag')
  }
  const notes: string[] = []
  if (data.secondColor) notes.push(`A second color on the tag (${data.secondColor}): Spoolmark keeps the first`)
  return {
    format: 'Bambu Lab',
    filament: {
      name: joinName('Bambu Lab', data.detailedType, data.color),
      color: data.color,
      source: 'manual',
      material: data.detailedType,
      brand: 'Bambu Lab',
    },
    notes,
  }
}

/** True when the dump is a TigerTag, whose ids need the registry tables to be named. */
export function dumpIsTigerTag(dump: TagDump): boolean {
  return dump.kind === 'ntag' && isTigerTag(dump.memory.subarray(16))
}

/** What a scanned tag holds, as a filament. Throws SpoolTagError with a message for the user. */
export function spoolFromDump(dump: TagDump, options: { tigerTag?: TigerTagTables } = {}): ScannedSpool {
  if (dump.kind === 'mifare-classic') return bambuToSpool(dump.blocks)
  if (dump.kind === 'nfcv') {
    const { id: _id, ...filament } = openPrintTagToFilament(dump.memory)
    return { format: 'OpenPrintTag', filament, notes: [] }
  }

  if (dumpIsTigerTag(dump)) return tigerTagToSpool(dump.memory.subarray(16), options.tigerTag)
  const message = type2NdefMessage(dump.memory)
  if (!message) throw new SpoolTagError('This tag holds no filament data (it’s blank or in a format Spoolmark can’t read)')
  const records = ndefRecords(message)
  for (const r of records) {
    if (r.tnf !== 2) continue
    if (r.type.toLowerCase() === OPENPRINTTAG_MIME) {
      // openPrintTag.ts reads a bare NDEF message.
      const { id: _id, ...filament } = openPrintTagToFilament(message)
      return { format: 'OpenPrintTag', filament, notes: [] }
    }
    if (r.type.toLowerCase() === 'application/json') {
      let json: unknown
      try {
        json = JSON.parse(new TextDecoder().decode(r.payload))
      } catch {
        continue
      }
      return openSpoolToSpool(json)
    }
  }
  const kinds = records.map((r) => (r.tnf === 1 && r.type === 'U' ? 'a web link' : r.type || 'an unknown record'))
  throw new SpoolTagError(
    kinds.length
      ? `This tag holds ${kinds[0]}, not filament data Spoolmark can read`
      : 'This tag holds no filament data Spoolmark can read',
  )
}
