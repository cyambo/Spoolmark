/**
 * FilamentColors.xyz library for Spoolmark.
 *
 * Swatch data is licensed under Creative Commons Attribution 4.0 International
 * (CC BY 4.0). Spoolmark ships a compact snapshot under public/data/ and may
 * also query the live API. Attribution must stay visible wherever results are
 * shown. See THIRD_PARTY_NOTICES.md and public/data/README.md.
 *
 * FilamentColors' `td` field is HueForge-style transmission distance in mm
 * (TD-1 readings: blacks ≈ 0.3, typical opaque PLA 1–6, translucents 10+,
 * clears clamped at 100). It was measured on someone else's spool, so Spoolmark
 * imports it as an approximate TD (`tdApprox`) that a TD-1 scan or a typed
 * value replaces.
 */

import type { Filament } from '../types'

export const FILAMENTCOLORS_SITE = 'https://filamentcolors.xyz'
export const FILAMENTCOLORS_API = `${FILAMENTCOLORS_SITE}/api`
export const FILAMENTCOLORS_LICENSE =
  'https://creativecommons.org/licenses/by/4.0/'
export const FILAMENTCOLORS_ATTRIBUTION =
  'Swatch data from FilamentColors.xyz (Joe Kaufeld & contributors), licensed CC BY 4.0.'
export const FILAMENTCOLORS_SNAPSHOT_URL = '/data/filamentcolors-swatches.json'

type SnapshotFile = {
  source?: string
  license?: string
  attribution?: string
  fetchedAt?: string
  count?: number
  swatches: Array<{
    id: number
    slug: string
    manufacturer: string
    colorName: string
    filamentType: string
    hex: string
    /** TD in mm (current snapshots). */
    td?: number | null
    /** Older snapshots named the same mm value `tdIndex`. */
    tdIndex?: number | null
  }>
}

export interface FilamentColorsSwatch {
  id: number
  slug: string
  manufacturer: string
  colorName: string
  filamentType: string
  hex: string
  /** FilamentColors TD in mm (HueForge scale, clamped at 100) when measured. */
  td: number | null
  url: string
}

interface ApiManufacturer {
  id?: number
  name?: string
  website?: string | null
}

interface ApiFilamentType {
  id?: number
  name?: string
  parent_type?: { name?: string } | null
}

interface ApiSwatch {
  id: number
  slug?: string
  manufacturer?: ApiManufacturer | null
  color_name?: string | null
  filament_type?: ApiFilamentType | null
  hex_color?: string | null
  td?: number | null
}

interface ApiListResponse {
  count?: number
  next?: string | null
  previous?: string | null
  results?: ApiSwatch[]
}

/** Largest TD FilamentColors reports; readings at the cap mean "clear". */
export const FILAMENTCOLORS_TD_MAX = 100

function normalizeTd(raw: number | null | undefined): number | null {
  if (raw == null) return null
  const v = Number(raw)
  if (!Number.isFinite(v) || v <= 0) return null
  return Math.min(FILAMENTCOLORS_TD_MAX, Math.round(v * 100) / 100)
}

let snapshotPromise: Promise<FilamentColorsSwatch[]> | null = null

function normalizeHex(raw: string | null | undefined): string | null {
  if (!raw) return null
  const h = raw.trim().replace(/^#/, '')
  if (!/^[0-9a-fA-F]{6}$/.test(h) && !/^[0-9a-fA-F]{3}$/.test(h)) return null
  const full =
    h.length === 3
      ? h
          .split('')
          .map((c) => c + c)
          .join('')
      : h
  return `#${full.toUpperCase()}`
}

export function parseFilamentColorsSwatch(raw: ApiSwatch): FilamentColorsSwatch | null {
  const hex = normalizeHex(raw.hex_color)
  if (!hex || !Number.isFinite(raw.id)) return null
  const manufacturer = raw.manufacturer?.name?.trim() || 'Unknown'
  const colorName = raw.color_name?.trim() || `Swatch ${raw.id}`
  const filamentType =
    raw.filament_type?.name?.trim() ||
    raw.filament_type?.parent_type?.name?.trim() ||
    'PLA'
  const slug = raw.slug?.trim() || String(raw.id)
  const td = normalizeTd(raw.td)
  return {
    id: raw.id,
    slug,
    manufacturer,
    colorName,
    filamentType,
    hex,
    td,
    url: `${FILAMENTCOLORS_SITE}/swatch/${raw.id}/`,
  }
}

export function filamentColorsDisplayName(swatch: FilamentColorsSwatch): string {
  return `${swatch.manufacturer} ${swatch.colorName}`.trim()
}

/**
 * Map a FilamentColors swatch into a Spoolmark filament. When the swatch has a
 * TD it is used as an approximate mm TD (flagged `tdApprox`); otherwise TD
 * stays unset and Spoolmark estimates it from the colour.
 */
export function swatchToFilament(swatch: FilamentColorsSwatch): Omit<Filament, 'id'> {
  return {
    name: filamentColorsDisplayName(swatch),
    color: swatch.hex,
    td: swatch.td ?? undefined,
    tdApprox: swatch.td != null ? true : undefined,
    source: 'filamentcolors',
    libraryId: swatch.id,
    libraryUrl: swatch.url,
  }
}

function scoreSwatch(swatch: FilamentColorsSwatch, tokens: string[]): number {
  const hay = `${swatch.manufacturer} ${swatch.colorName} ${swatch.filamentType} ${swatch.slug}`
    .toLowerCase()
  let score = 0
  for (const token of tokens) {
    if (!hay.includes(token)) return -1
    if (swatch.colorName.toLowerCase().includes(token)) score += 3
    if (swatch.manufacturer.toLowerCase().includes(token)) score += 2
    score += 1
  }
  return score
}

export const MATERIAL_FAMILIES = [
  'PLA',
  'PETG',
  'PCTG',
  'ABS',
  'ASA',
  'TPU',
  'PC',
  'Nylon',
  'PVB',
  'Other',
] as const
export type MaterialFamily = (typeof MATERIAL_FAMILIES)[number]

/**
 * Group FilamentColors' ~150 product-line types ("PLA Extrafill", "PolyLite
 * PETG", "Flexfill TPU 98A"…) into base materials for browsing.
 */
export function materialFamily(filamentType: string): MaterialFamily {
  const t = filamentType.toUpperCase()
  if (/TPU|TPE|FLEX|RUBBERJET/.test(t)) return 'TPU'
  if (/PCTG/.test(t)) return 'PCTG'
  if (/PETG|\bCPE|\bPET\b/.test(t)) return 'PETG'
  if (/\bASA/.test(t)) return 'ASA'
  if (/ABS/.test(t)) return 'ABS'
  if (/NYLON|\bPA(\d|-|HT|\b)/.test(t)) return 'Nylon'
  if (/\bPVB/.test(t)) return 'PVB'
  if (/\bPC\b|POLYCARBONATE/.test(t)) return 'PC'
  if (/PLA|PANCHROMA|POLYTERRA|TEXTURA/.test(t)) return 'PLA'
  return 'Other'
}

export type SwatchFilters = {
  /** Exact manufacturer name. */
  brand?: string
  family?: MaterialFamily
  /** Only swatches with a FilamentColors TD measurement. */
  withTd?: boolean
}

function hasFilters(f: SwatchFilters | undefined): boolean {
  return !!(f && (f.brand || f.family || f.withTd))
}

function passesFilters(s: FilamentColorsSwatch, f: SwatchFilters | undefined): boolean {
  if (!f) return true
  if (f.brand && s.manufacturer !== f.brand) return false
  if (f.family && materialFamily(s.filamentType) !== f.family) return false
  if (f.withTd && s.td == null) return false
  return true
}

/**
 * Search and/or browse swatches. With a query, results are ranked by match;
 * with only filters (brand / material / has TD), every matching swatch is
 * returned sorted by brand then colour name. Neither → empty.
 */
export function filterSnapshotSwatches(
  swatches: FilamentColorsSwatch[],
  query: string,
  limit = 40,
  filters?: SwatchFilters,
): FilamentColorsSwatch[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  if (!tokens.length && !hasFilters(filters)) return []
  const pool = swatches.filter((s) => passesFilters(s, filters))
  if (!tokens.length) {
    return pool
      .slice()
      .sort(
        (a, b) =>
          a.manufacturer.localeCompare(b.manufacturer) ||
          a.colorName.localeCompare(b.colorName),
      )
      .slice(0, limit)
  }
  return pool
    .map((s) => ({ s, score: scoreSwatch(s, tokens) }))
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score || a.s.manufacturer.localeCompare(b.s.manufacturer))
    .slice(0, limit)
    .map((x) => x.s)
}

export type CatalogFacets = {
  brands: { name: string; count: number }[]
  families: { name: MaterialFamily; count: number }[]
  withTd: number
}

/** Brand and material lists (with counts) for the browse dropdowns. */
export function catalogFacets(swatches: FilamentColorsSwatch[]): CatalogFacets {
  const brands = new Map<string, number>()
  const families = new Map<MaterialFamily, number>()
  let withTd = 0
  for (const s of swatches) {
    brands.set(s.manufacturer, (brands.get(s.manufacturer) ?? 0) + 1)
    const fam = materialFamily(s.filamentType)
    families.set(fam, (families.get(fam) ?? 0) + 1)
    if (s.td != null) withTd += 1
  }
  return {
    brands: [...brands]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    families: MATERIAL_FAMILIES.filter((f) => families.has(f)).map((name) => ({
      name,
      count: families.get(name)!,
    })),
    withTd,
  }
}

/** Load the bundled CC BY 4.0 snapshot (cached after the first call). */
export async function loadFilamentColorsCatalog(
  fetchImpl: typeof fetch = fetch,
): Promise<FilamentColorsSwatch[]> {
  return loadSnapshot(fetchImpl)
}

async function loadSnapshot(
  fetchImpl: typeof fetch = fetch,
): Promise<FilamentColorsSwatch[]> {
  if (!snapshotPromise) {
    snapshotPromise = (async () => {
      const res = await fetchImpl(FILAMENTCOLORS_SNAPSHOT_URL, {
        headers: { Accept: 'application/json' },
      })
      if (!res.ok) {
        throw new Error(`Could not load FilamentColors snapshot (${res.status})`)
      }
      const body = (await res.json()) as SnapshotFile
      const rows = Array.isArray(body.swatches) ? body.swatches : []
      return rows
        .map((row) => {
          const hex = normalizeHex(row.hex)
          if (!hex || !Number.isFinite(row.id)) return null
          const swatch: FilamentColorsSwatch = {
            id: row.id,
            slug: row.slug || String(row.id),
            manufacturer: row.manufacturer || 'Unknown',
            colorName: row.colorName || `Swatch ${row.id}`,
            filamentType: row.filamentType || 'PLA',
            hex,
            td: normalizeTd(row.td ?? row.tdIndex),
            url: `${FILAMENTCOLORS_SITE}/swatch/${row.id}/`,
          }
          return swatch
        })
        .filter((s): s is FilamentColorsSwatch => s != null)
    })().catch((err) => {
      snapshotPromise = null
      throw err
    })
  }
  return snapshotPromise
}

/** Reset cached snapshot (tests). */
export function resetFilamentColorsSnapshotCache() {
  snapshotPromise = null
}

async function searchLiveApi(
  query: string,
  limit: number,
  fetchImpl: typeof fetch,
): Promise<FilamentColorsSwatch[]> {
  const url = new URL(`${FILAMENTCOLORS_API}/swatch/`)
  url.searchParams.set('q', query)
  url.searchParams.set('page_size', String(limit))
  url.searchParams.set('m', 'manufacturer')
  const res = await fetchImpl(url.toString(), {
    headers: { Accept: 'application/json' },
  })
  if (!res.ok) {
    throw new Error(`FilamentColors API returned ${res.status}`)
  }
  const body = (await res.json()) as ApiListResponse | ApiSwatch[]
  const rows = Array.isArray(body) ? body : body.results ?? []
  return rows
    .map(parseFilamentColorsSwatch)
    .filter((s): s is FilamentColorsSwatch => s != null)
    .slice(0, limit)
}

export type SearchFilamentColorsOptions = {
  query: string
  /** Max results to return. */
  limit?: number
  /**
   * Prefer live API when reachable. Default false — bundled CC BY snapshot is
   * authoritative for Spoolmark so search works offline / behind Cloudflare.
   */
  preferLive?: boolean
  /** Brand / material / has-TD filters (snapshot only). */
  filters?: SwatchFilters
  fetchImpl?: typeof fetch
}

/**
 * Search FilamentColors swatches. Uses the bundled CC BY 4.0 snapshot by
 * default; optionally tries the live API first when `preferLive` is set.
 */
export async function searchFilamentColors(
  options: SearchFilamentColorsOptions,
): Promise<FilamentColorsSwatch[]> {
  const query = options.query.trim()
  if (!query && !hasFilters(options.filters)) return []
  const limit = Math.min(100, Math.max(1, options.limit ?? 40))
  const fetchImpl = options.fetchImpl ?? fetch

  if (options.preferLive && query && !hasFilters(options.filters)) {
    try {
      return await searchLiveApi(query, limit, fetchImpl)
    } catch {
      // Fall through to snapshot.
    }
  }

  const snapshot = await loadSnapshot(fetchImpl)
  return filterSnapshotSwatches(snapshot, query, limit, options.filters)
}
