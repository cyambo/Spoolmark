/**
 * TigerTag spool tags: NTAG21x chips holding a 144-byte binary record on
 * pages 0x04–0x27 (not NDEF). The layout is TigerSystem's open specification
 * (https://github.com/TigerTag-Project/TigerTag-RFID-Guide, CC BY 4.0). Every
 * multi-byte number is big-endian.
 *
 * Materials, brands and aspects are stored as ids. The names come from the
 * TigerTag reference registry (CC0), of which Spoolmark ships a small
 * snapshot: public/data/tigertag-ids.json, refreshed by
 * `npm run data:tigertag`.
 */

/** The `ID TigerTag` magic numbers (page 0x04). */
export const TIGERTAG_ID = {
  tigerTag: 0x5bf59264,
  tigerTagPlus: 0xbc0fcb97,
  init: 0x6c41a2e1,
} as const

/** `ID Type` for filament; 0xAD is resin. */
const TYPE_FILAMENT = 0x8e

/** The record's 80 data bytes (pages 0x04–0x17); a signature may follow. */
export const TIGERTAG_DATA_BYTES = 80
/** The record starts at page 4 of the chip. */
export const TIGERTAG_FIRST_PAGE = 4

/** Names for the ids a tag carries, from the TigerTag registry snapshot. */
export interface TigerTagTables {
  materials: Record<string, string>
  brands: Record<string, string>
  aspects: Record<string, string>
}

export interface TigerTagData {
  version: 'TigerTag' | 'TigerTag+'
  materialId: number
  aspect1: number
  aspect2: number
  brandId: number
  /** `#RRGGBB`. */
  color: string
  /** Colours 2 and 3, when the tag has them (multicolour filaments). */
  moreColors: string[]
  /** 1.75 or 2.85 mm, when the tag says. */
  diameter?: number
  /** HueForge TD in mm, when the tag has one. */
  td?: number
  /** The free text the maker wrote (28 bytes), often the colour's name. */
  message: string
}

const hex2 = (n: number) => n.toString(16).padStart(2, '0').toUpperCase()
const rgb = (b: Uint8Array, at: number) => `#${hex2(b[at]!)}${hex2(b[at + 1]!)}${hex2(b[at + 2]!)}`

/** True when the bytes from page 4 start with a TigerTag (or TigerTag+) record. */
export function isTigerTag(record: Uint8Array): boolean {
  if (record.length < 4) return false
  const id = new DataView(record.buffer, record.byteOffset, 4).getUint32(0, false)
  return id === TIGERTAG_ID.tigerTag || id === TIGERTAG_ID.tigerTagPlus || id === TIGERTAG_ID.init
}

/**
 * The fields of a TigerTag record (the bytes from page 4 on). Throws with a
 * message for the user when it is blank, resin, or not a TigerTag.
 */
export function parseTigerTag(record: Uint8Array): TigerTagData {
  if (record.length < TIGERTAG_DATA_BYTES) throw new Error('The TigerTag data ends early')
  const v = new DataView(record.buffer, record.byteOffset, TIGERTAG_DATA_BYTES)
  const id = v.getUint32(0, false)
  if (id === TIGERTAG_ID.init) throw new Error('This TigerTag is blank (nothing written to it yet)')
  if (id !== TIGERTAG_ID.tigerTag && id !== TIGERTAG_ID.tigerTagPlus) throw new Error('Not a TigerTag')
  if (record[12] !== TYPE_FILAMENT) throw new Error('This TigerTag is for resin or another product, not filament')
  const moreColors: string[] = []
  // Colours 2 and 3 are black (all zero) when unused.
  for (const at of [36, 40]) {
    if (record[at] || record[at + 1] || record[at + 2]) moreColors.push(rgb(record, at))
  }
  const diameterId = record[13]
  const tdRaw = v.getUint16(44, false)
  const messageBytes = record.subarray(48, 76)
  const end = messageBytes.indexOf(0)
  const message = new TextDecoder()
    .decode(end < 0 ? messageBytes : messageBytes.subarray(0, end))
    .replace(/\uFFFD/g, '')
    .trim()
  return {
    version: id === TIGERTAG_ID.tigerTagPlus ? 'TigerTag+' : 'TigerTag',
    materialId: v.getUint16(8, false),
    aspect1: record[10]!,
    aspect2: record[11]!,
    brandId: v.getUint16(14, false),
    color: rgb(record, 16),
    moreColors,
    diameter: diameterId === 0x38 ? 1.75 : diameterId === 0xdd ? 2.85 : undefined,
    // TD × 10, valid from 0.1 to 100 (spec §2.10).
    td: tdRaw >= 1 && tdRaw <= 1000 ? tdRaw / 10 : undefined,
    message,
  }
}

/** An aspect's name when it describes a finish worth putting in the material ("Silk", "Matt"). */
export function tigerTagAspect(tables: TigerTagTables | undefined, id: number): string | undefined {
  const name = tables?.aspects[String(id)]
  if (!name || /^(-|none|basic)$/i.test(name.trim())) return undefined
  return name.trim()
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** The snapshot file's tables, checked; throws when it isn't one. */
export function parseTigerTagTables(value: unknown): TigerTagTables {
  if (!isRecord(value)) throw new Error('Not a TigerTag registry snapshot')
  const table = (key: string): Record<string, string> => {
    const t = value[key]
    if (!isRecord(t)) throw new Error(`The TigerTag registry snapshot has no ${key}`)
    const out: Record<string, string> = {}
    for (const [k, name] of Object.entries(t)) if (typeof name === 'string') out[k] = name
    return out
  }
  return { materials: table('materials'), brands: table('brands'), aspects: table('aspects') }
}

/** The bundled registry snapshot, under the app's base path (as FILAMENTCOLORS_SNAPSHOT_URL). */
export const TIGERTAG_SNAPSHOT_URL = `${
  (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
}data/tigertag-ids.json`

let tablesPromise: Promise<TigerTagTables> | null = null

/** The registry snapshot, fetched once from this site (it is never asked of TigerTag's servers). */
export function loadTigerTagTables(fetchImpl: typeof fetch = fetch): Promise<TigerTagTables> {
  tablesPromise ??= fetchImpl(TIGERTAG_SNAPSHOT_URL)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.json()
    })
    .then(parseTigerTagTables)
    .catch((err: unknown) => {
      tablesPromise = null
      throw err
    })
  return tablesPromise
}
