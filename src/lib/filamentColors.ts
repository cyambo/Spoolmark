/**
 * FilamentColors.xyz library for Spoolmark.
 *
 * Swatch data is licensed under Creative Commons Attribution 4.0 International
 * (CC BY 4.0). Spoolmark ships a compact snapshot under public/data/ and may
 * also query the live API. Attribution must stay visible wherever results are
 * shown. See THIRD_PARTY_NOTICES.md and public/data/README.md.
 *
 * FilamentColors documents TD on a 0–100 translucency index, not HueForge /
 * Spoolmark millimetres — we never treat their TD as Spoolmark `td` (mm).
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
    tdIndex: number | null
  }>
}

export interface FilamentColorsSwatch {
  id: number
  slug: string
  manufacturer: string
  colorName: string
  filamentType: string
  hex: string
  /** FilamentColors 0–100 translucency index when present — not mm. */
  tdIndex: number | null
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
  const tdIndex = raw.td != null && Number.isFinite(raw.td) ? Number(raw.td) : null
  return {
    id: raw.id,
    slug,
    manufacturer,
    colorName,
    filamentType,
    hex,
    tdIndex,
    url: `${FILAMENTCOLORS_SITE}/swatch/${raw.id}/`,
  }
}

export function filamentColorsDisplayName(swatch: FilamentColorsSwatch): string {
  return `${swatch.manufacturer} ${swatch.colorName}`.trim()
}

/** Map a FilamentColors swatch into a Spoolmark filament (color only; TD stays unset). */
export function swatchToFilament(swatch: FilamentColorsSwatch): Omit<Filament, 'id'> {
  return {
    name: filamentColorsDisplayName(swatch),
    color: swatch.hex,
    // FC TD is a 0–100 index, not Spoolmark mm — leave unset so estimateTd / TD-1 apply.
    td: undefined,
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

export function filterSnapshotSwatches(
  swatches: FilamentColorsSwatch[],
  query: string,
  limit = 40,
): FilamentColorsSwatch[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  if (!tokens.length) return []
  return swatches
    .map((s) => ({ s, score: scoreSwatch(s, tokens) }))
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score || a.s.manufacturer.localeCompare(b.s.manufacturer))
    .slice(0, limit)
    .map((x) => x.s)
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
            tdIndex:
              row.tdIndex != null && Number.isFinite(row.tdIndex)
                ? Number(row.tdIndex)
                : null,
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
  if (!query) return []
  const limit = Math.min(100, Math.max(1, options.limit ?? 40))
  const fetchImpl = options.fetchImpl ?? fetch

  if (options.preferLive) {
    try {
      return await searchLiveApi(query, limit, fetchImpl)
    } catch {
      // Fall through to snapshot.
    }
  }

  const snapshot = await loadSnapshot(fetchImpl)
  return filterSnapshotSwatches(snapshot, query, limit)
}
