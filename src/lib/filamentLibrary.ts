import type { Filament } from '../types'
import { filamentToJson } from './projectFile'
import { MAX_MY_FILAMENTS, sanitizeMyFilaments, type MyFilament } from './myFilaments'
import { openPrintTagToFilament } from './openPrintTag'
import { readForeignCsv, readForeignJson, type ForeignRead } from './filamentInterchange'
import { isFlipperNfc, parseFlipperNfc } from './flipperNfc'
import { spoolFromDump } from './spoolTags'
import type { TigerTagTables } from './tigerTag'

/**
 * Filament library files: My filaments as a file, to move them to another
 * browser or share them, and to read into other tools. A JSON object holding
 * the same filament entries a project file holds (docs/project-format.md), so
 * TD and every other field survive. docs/filament-library.md is the spec and
 * docs/filament-library.schema.json its schema.
 *
 * Import also reads a single spool's OpenPrintTag file (openPrintTag.ts) or
 * Flipper Zero NFC file (flipperNfc.ts), HueForge and Spoolman files
 * (filamentInterchange.ts), and the `my-filaments` files Spoolmark exported before this format.
 */
export const LIBRARY_FORMAT = 'spoolmark-filaments'
export const LIBRARY_VERSION = '1.0'
const LIBRARY_MAJOR = 1

export const LIBRARY_MIME = 'application/json'
/** What Export names the file. */
export const LIBRARY_FILE_NAME = 'my-filaments.json'
/** What the Import button offers to open. */
export const FILAMENT_FILE_ACCEPT = '.json,application/json,.csv,text/csv,.bin,application/octet-stream,.nfc'

/** The library in file form. */
export function filamentLibraryToJson(list: readonly Filament[]): Record<string, unknown> {
  return { format: LIBRARY_FORMAT, version: LIBRARY_VERSION, filaments: list.map(filamentToJson) }
}

export function serializeFilamentLibrary(list: readonly Filament[]): string {
  return JSON.stringify(filamentLibraryToJson(list), null, 2)
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * The entries of a library file, made safe: entries without a color or a
 * name are dropped, a repeated name keeps its first entry, and at most
 * MAX_MY_FILAMENTS are read. Throws when the value isn't a library this
 * version can read.
 */
export function parseFilamentLibrary(value: unknown): MyFilament[] {
  // Early exports were a bare list, then { app: 'spoolmark', kind: 'my-filaments', version: 1, filaments }.
  if (Array.isArray(value)) return sanitizeMyFilaments(value)
  if (!isRecord(value)) throw new Error('Not a Spoolmark filament library')
  if (value.app === 'spoolmark' && value.kind === 'my-filaments' && Array.isArray(value.filaments)) {
    return sanitizeMyFilaments(value.filaments)
  }
  if (value.format !== LIBRARY_FORMAT) throw new Error('Not a Spoolmark filament library')
  const m = typeof value.version === 'string' ? /^(\d+)\.(\d+)$/.exec(value.version) : null
  if (!m) throw new Error(`Unsupported filament library version: ${JSON.stringify(value.version)}`)
  if (Number(m[1]) > LIBRARY_MAJOR) {
    throw new Error(`This filament library needs a newer version of Spoolmark (format ${value.version})`)
  }
  if (Number(m[1]) !== LIBRARY_MAJOR) throw new Error(`Unsupported filament library version: ${value.version}`)
  if (!Array.isArray(value.filaments)) throw new Error('Filament library has no filaments list')
  return sanitizeMyFilaments(value.filaments)
}

/** What a file the user picked to import held. */
export type FilamentFile =
  | { kind: 'library'; filaments: MyFilament[] }
  | { kind: 'openprinttag'; filaments: [MyFilament] }
  | { kind: 'flipper'; filaments: [MyFilament] }
  | { kind: ForeignRead['kind']; filaments: MyFilament[]; left: number; cut: boolean }

/**
 * Read a file picked with Import…: a filament library (JSON), a HueForge or
 * Spoolman file (JSON or CSV), one spool's OpenPrintTag file (binary) or a
 * Flipper Zero's NFC file. `tigerTag` names a TigerTag's material and brand.
 * Throws with a message for the user when it is none of these.
 */
export function readFilamentFile(bytes: Uint8Array, options: { tigerTag?: TigerTagTables } = {}): FilamentFile {
  // JSON starts with { or [ (after any byte-order mark or white space); a tag never does.
  const text = new TextDecoder().decode(bytes.subarray(0, 64)).replace(/^\uFEFF/, '').trimStart()
  if (text.startsWith('{') || text.startsWith('[')) {
    let value: unknown
    try {
      value = JSON.parse(new TextDecoder().decode(bytes).replace(/^\uFEFF/, ''))
    } catch {
      throw new Error('Not a Spoolmark filament library (the JSON is damaged)')
    }
    const foreign = readForeignJson(value)
    if (foreign) return fromForeign(foreign)
    return { kind: 'library', filaments: parseFilamentLibrary(value) }
  }
  if (isFlipperNfc(text)) {
    const { filament } = spoolFromDump(parseFlipperNfc(new TextDecoder().decode(bytes)), options)
    const [entry] = sanitizeMyFilaments([{ ...filament, id: crypto.randomUUID() }])
    if (!entry) throw new Error('This Flipper file has no usable filament')
    return { kind: 'flipper', filaments: [entry] }
  }
  // A CSV starts with a line of column names; a tag has bytes under 9 near its start.
  const csv =
    !bytes.subarray(0, 64).some((b) => b < 9) &&
    /[,;]/.test(text.split(/[\r\n]/)[0]!) &&
    /color/i.test(new TextDecoder().decode(bytes.subarray(0, 4096)))
  if (csv) {
    return fromForeign(readForeignCsv(new TextDecoder().decode(bytes)))
  }
  const filament = openPrintTagToFilament(bytes)
  const [entry] = sanitizeMyFilaments([filament])
  if (!entry) throw new Error('This OpenPrintTag file has no usable filament')
  return { kind: 'openprinttag', filaments: [entry] }
}

/** Another app's entries, checked and numbered like a library's own. */
function fromForeign({ kind, filaments, left }: ForeignRead): FilamentFile {
  const kept = sanitizeMyFilaments(filaments)
  // My filaments is full at this many, so the rest of a long library was never read.
  const cut = kept.length === MAX_MY_FILAMENTS && filaments.length > kept.length
  return { kind, filaments: kept, left, cut }
}
