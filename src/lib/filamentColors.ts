/**
 * FilamentColors.xyz library for Spoolmark.
 *
 * Swatch data is licensed under Creative Commons Attribution 4.0 International
 * (CC BY 4.0). Spoolmark ships a compact snapshot under public/data/ and only
 * ever reads that — the browser never calls the FilamentColors API (refresh
 * the snapshot with npm run data:filamentcolors). Attribution must stay
 * visible wherever results are shown. See THIRD_PARTY_NOTICES.md and public/data/README.md.
 *
 * FilamentColors' `td` field is HueForge-style transmission distance in mm
 * (TD-1 readings: blacks ≈ 0.3, typical opaque PLA 1–6, translucents 10+,
 * clears clamped at 100). It was measured on someone else's spool, so Spoolmark
 * imports it as an approximate TD (`tdApprox`) that a TD-1 scan or a typed
 * value replaces.
 */

import type { Filament } from '../types'

export const FILAMENTCOLORS_SITE = 'https://filamentcolors.xyz'
export const FILAMENTCOLORS_LICENSE =
  'https://creativecommons.org/licenses/by/4.0/'
export const FILAMENTCOLORS_ATTRIBUTION =
  'Swatch data from FilamentColors.xyz (Joe Kaufeld & contributors), licensed CC BY 4.0.'
/**
 * The bundled snapshot, under the app's base path (Vite's BASE_URL; '/' on
 * spoolmark.com) so it still loads if the app is served from a sub-path.
 */
export const FILAMENTCOLORS_SNAPSHOT_URL = `${
  (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
}data/filamentcolors-swatches.json`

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
    material: swatch.filamentType || undefined,
    brand: swatch.manufacturer && swatch.manufacturer !== 'Unknown' ? swatch.manufacturer : undefined,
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
  /** Every brand in the catalog; count is 0 when the other filters exclude it. */
  brands: { name: string; count: number }[]
  /** Every material family in the catalog; count may be 0 likewise. */
  families: { name: MaterialFamily; count: number }[]
  /** Swatches with TD under the current brand + material. */
  withTd: number
}

/**
 * Brand and material lists (with counts) for the browse dropdowns. Each
 * facet's counts apply the *other* filters, so picking a brand narrows the
 * material counts and vice versa, while the lists themselves stay stable.
 */
export function catalogFacets(
  swatches: FilamentColorsSwatch[],
  filters: SwatchFilters = {},
): CatalogFacets {
  const brands = new Map<string, number>()
  const families = new Map<MaterialFamily, number>()
  let withTd = 0
  for (const s of swatches) {
    const fam = materialFamily(s.filamentType)
    const brandOk = !filters.brand || s.manufacturer === filters.brand
    const famOk = !filters.family || fam === filters.family
    const tdOk = !filters.withTd || s.td != null
    brands.set(s.manufacturer, (brands.get(s.manufacturer) ?? 0) + (famOk && tdOk ? 1 : 0))
    families.set(fam, (families.get(fam) ?? 0) + (brandOk && tdOk ? 1 : 0))
    if (brandOk && famOk && s.td != null) withTd += 1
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

/** The brands with the most swatches, for one-click browsing. */
export function topBrands(swatches: FilamentColorsSwatch[], n = 8): string[] {
  const counts = new Map<string, number>()
  for (const s of swatches) counts.set(s.manufacturer, (counts.get(s.manufacturer) ?? 0) + 1)
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n)
    .map(([name]) => name)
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

/**
 * Fill in the library TD for FilamentColors filaments that have none — e.g.
 * ones added before Spoolmark imported FilamentColors TD. Filaments with any
 * TD already (scanned, typed or library) are left alone.
 */
export function backfillLibraryTd(
  filaments: Filament[],
  catalog: FilamentColorsSwatch[],
): { filaments: Filament[]; filled: number } {
  const byId = new Map(catalog.map((s) => [s.id, s]))
  let filled = 0
  const next = filaments.map((f) => {
    if (!needsLibraryTd(f)) return f
    const td = byId.get(f.libraryId!)?.td
    if (td == null) return f
    filled += 1
    return { ...f, td, tdApprox: true }
  })
  return { filaments: filled ? next : filaments, filled }
}

/** A library filament saved with no TD, which the catalog may be able to fill. */
export function needsLibraryTd(f: Filament): boolean {
  return f.source === 'filamentcolors' && f.libraryId != null && f.td == null
}
