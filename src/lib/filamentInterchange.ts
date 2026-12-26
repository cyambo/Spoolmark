/**
 * Other apps' filament files: HueForge libraries (read and written; 3D
 * Filament Profiles exports them too) and Spoolman's CSV and JSON exports
 * (read only, as Spoolman has no matching import). docs/filament-library.md
 * says which fields are used.
 */
import { filamentTd } from './color'
import type { Filament } from '../types'

export const HUEFORGE_FILE_NAME = 'spoolmark-hueforge-filaments.json'

/** Tags that keep what HueForge has no field for, so an export reads back unchanged. */
const NO_TD_TAG = 'spoolmark:no-td'
const APPROX_TD_TAG = 'spoolmark:td-approx'
const NO_MATERIAL_TAG = 'spoolmark:no-material'
const LIBRARY_ID_TAG = 'spoolmark:library-id='

/** An entry as read, before sanitizeMyFilaments checks it. */
export interface ForeignFilament {
  name: string
  color: string
  source: 'manual'
  td?: number
  tdApprox?: boolean
  material?: string
  brand?: string
  libraryId?: number
}

export interface ForeignRead {
  kind: 'hueforge' | 'spoolman'
  filaments: ForeignFilament[]
  /** Entries left out: not owned, archived, or without a single color. */
  left: number
}

type Row = Record<string, unknown>

const isRecord = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v)

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

const yes = (v: unknown) => v === true || /^(true|yes|1)$/i.test(text(v))

/** "#RRGGBB" from a hex color with or without "#" or alpha, else ''. */
function hex(v: unknown): string {
  const m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(text(v))
  return m ? `#${m[1]!.toUpperCase()}` : ''
}

/** A positive number, also from text (Spoolman stores extra fields as JSON text). */
function positive(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : Number(text(v).replace(/^"(.*)"$/, '$1') || NaN)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

function entry(name: string, color: string, td: number | undefined, material: string, brand: string): ForeignFilament {
  const f: ForeignFilament = { name: name || [brand, material].filter(Boolean).join(' ') || color, color, source: 'manual' }
  if (td !== undefined) f.td = td
  if (material) f.material = material
  if (brand) f.brand = brand
  return f
}

/**
 * My filaments matches spools by name, and other apps keep the brand apart, so
 * two brands' "Black" get their brand in front.
 */
function tellBrandsApart(list: ForeignFilament[]): ForeignFilament[] {
  const brands = new Map<string, Set<string>>()
  for (const f of list) {
    const key = f.name.toLowerCase()
    brands.set(key, (brands.get(key) ?? new Set()).add((f.brand ?? '').toLowerCase()))
  }
  return list.map((f) => {
    const shared = brands.get(f.name.toLowerCase())!.size > 1
    return shared && f.brand && !`${f.name} `.toLowerCase().startsWith(`${f.brand} `.toLowerCase())
      ? { ...f, name: `${f.brand} ${f.name}` }
      : f
  })
}

/**
 * HueForge rows. A library can list every spool HueForge knows, so when any is
 * marked Owned only those are read.
 */
function readHueForge(rows: Row[]): ForeignRead {
  const owned = rows.filter((r) => yes(r.Owned))
  const filaments: ForeignFilament[] = []
  for (const r of owned.length ? owned : rows) {
    const color = hex(r.Color)
    if (!color) continue
    const tags = Array.isArray(r.Tags) ? r.Tags : []
    const td = tags.includes(NO_TD_TAG) ? undefined : positive(r.Transmissivity ?? r.TD)
    const material = tags.includes(NO_MATERIAL_TAG) ? '' : text(r.Type)
    const f = entry(text(r.Name), color, td, material, text(r.Brand))
    const library = tags.map(text).find((t) => t.startsWith(LIBRARY_ID_TAG))
    if (library) f.libraryId = Number(library.slice(LIBRARY_ID_TAG.length))
    if (td !== undefined && tags.includes(APPROX_TD_TAG)) f.tdApprox = true
    filaments.push(f)
  }
  return { kind: 'hueforge', filaments: tellBrandsApart(filaments), left: rows.length - filaments.length }
}

/**
 * Spoolman rows, keys flattened with dots. A spool export holds the filament
 * under "filament."; a filament export holds it at the top. TD is read from an
 * extra field named "td", since Spoolman has none of its own.
 */
function readSpoolman(rows: Row[]): ForeignRead {
  const filaments: ForeignFilament[] = []
  for (const r of rows) {
    if (yes(r.archived)) continue
    const at = 'filament.id' in r ? 'filament.' : ''
    const color = hex(r[`${at}color_hex`])
    if (!color) continue
    // CSV cells that look like formulas are exported with a leading quote.
    const cell = (key: string) => text(r[key]).replace(/^'(?=[=+\-@])/, '')
    const td = positive(r[`${at}extra.td`] ?? r['extra.td'])
    filaments.push(
      entry(cell(`${at}name`), color, td, cell(`${at}material`), cell(`${at}vendor.name`)),
    )
  }
  return { kind: 'spoolman', filaments: tellBrandsApart(filaments), left: rows.length - filaments.length }
}

const isSpoolman = (r: Row) => 'filament.id' in r || ('density' in r && 'diameter' in r && 'id' in r)

/** A parsed JSON file from HueForge or Spoolman, or null when it is neither. */
export function readForeignJson(value: unknown): ForeignRead | null {
  if (isRecord(value) && Array.isArray(value.Filaments)) return readHueForge(value.Filaments.filter(isRecord))
  if (Array.isArray(value)) {
    const rows = value.filter(isRecord)
    if (rows.some(isSpoolman)) return readSpoolman(rows)
  }
  return null
}

/** CSV with quoted cells (RFC 4180), split on the header's separator. */
function parseCsv(csv: string): string[][] {
  const header = csv.slice(0, csv.indexOf('\n') + 1 || csv.length)
  const sep = !header.includes(',') && header.includes(';') ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i]!
    if (quoted) {
      if (c !== '"') cell += c
      else if (csv[i + 1] === '"') cell += csv[++i]
      else quoted = false
    } else if (c === '"' && cell === '') quoted = true
    else if (c === sep) {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && csv[i + 1] === '\n') i++
      rows.push([...row, cell])
      row = []
      cell = ''
    } else cell += c
  }
  if (cell || row.length) rows.push([...row, cell])
  return rows.filter((r) => r.some((c) => c.trim()))
}

/** A HueForge or Spoolman CSV file. Throws when it is neither. */
export function readForeignCsv(csv: string): ForeignRead {
  const [head = [], ...body] = parseCsv(csv)
  const keys = head.map((k) => k.trim())
  const rows = (names: string[]) => body.map((cells) => Object.fromEntries(names.map((k, i) => [k, cells[i] ?? ''])))
  const lower = keys.map((k) => k.toLowerCase())
  if (lower.includes('filament.id') || (lower.includes('color_hex') && lower.includes('density'))) {
    return readSpoolman(rows(lower))
  }
  if (lower.includes('color') && lower.includes('name')) {
    // HueForge's column names, whatever their case.
    const known = ['Brand', 'Type', 'Color', 'Name', 'TD', 'Transmissivity', 'Owned']
    return readHueForge(rows(keys.map((k) => known.find((n) => n.toLowerCase() === k.toLowerCase()) ?? k)))
  }
  throw new Error('Not a HueForge or Spoolman CSV file')
}

/** The filament's id if it is a UUID, else a new one. */
function uuid(id: string): string {
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ? id : crypto.randomUUID()
}

/**
 * My filaments as a HueForge library. HueForge needs a TD on every entry, so a
 * spool without one gets the estimate Spoolmark matches with, tagged so that
 * it reads back as having none.
 */
export function serializeHueForge(list: readonly Filament[]): string {
  return JSON.stringify(
    {
      Filaments: list.map((f) => {
        const tags = f.td == null ? [NO_TD_TAG] : f.tdApprox ? [APPROX_TD_TAG] : []
        if (!f.material) tags.push(NO_MATERIAL_TAG)
        if (f.libraryId != null) tags.push(`${LIBRARY_ID_TAG}${f.libraryId}`)
        return {
          Brand: f.brand ?? '',
          Color: f.color.toLowerCase(),
          Name: f.name,
          Owned: true,
          Tags: tags,
          Transmissivity: f.td ?? Math.round(filamentTd(f) * 100) / 100,
          Type: f.material ?? 'PLA',
          uuid: `{${uuid(f.id)}}`,
        }
      }),
    },
    null,
    4,
  )
}
