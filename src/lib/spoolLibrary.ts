/**
 * The My filaments window's logic: filtering, sorting and editing saved
 * spools, and working out which project filaments a change reaches so the
 * user can be asked before they change too.
 */
import type { Filament } from '../types'
import { findLoadedFilament, findMyFilament, savedEntry, type MyFilament } from './myFilaments'

export type SpoolSort = 'added' | 'name' | 'brand' | 'material' | 'td' | 'color'
export type SpoolShow = 'all' | 'no-td' | 'duplicates' | 'loaded'

export interface SpoolFilter {
  query: string
  /** Empty = any. */
  brand: string
  /** Empty = any. */
  material: string
  show: SpoolShow
}

const norm = (s: string | undefined) => (s ?? '').trim().toLowerCase()

/**
 * Spools that look like the same one saved twice: names that differ only by a
 * " (2)", or the same color, brand and material (when either of those is set,
 * so two unrelated unlabeled blacks don't count).
 */
export function duplicateIds(list: readonly MyFilament[]): Set<string> {
  const groups = new Map<string, string[]>()
  const put = (key: string, id: string) => {
    const ids = groups.get(key)
    if (ids) ids.push(id)
    else groups.set(key, [id])
  }
  for (const f of list) {
    put(`name:${norm(f.name).replace(/ \(\d+\)$/, '')}`, f.id)
    if (f.brand || f.material) {
      put(`spool:${f.color.toUpperCase()}|${norm(f.brand)}|${norm(f.material)}`, f.id)
    }
  }
  return new Set([...groups.values()].filter((ids) => ids.length > 1).flat())
}

export function filterSpools(
  list: readonly MyFilament[],
  loaded: readonly Filament[],
  { query, brand, material, show }: SpoolFilter,
): MyFilament[] {
  const q = norm(query)
  const dupes = show === 'duplicates' ? duplicateIds(list) : null
  return list.filter(
    (f) =>
      (!q || [f.name, f.brand, f.material, f.color].some((v) => norm(v).includes(q))) &&
      (!brand || norm(f.brand) === norm(brand)) &&
      (!material || norm(f.material) === norm(material)) &&
      (show !== 'no-td' || f.td == null) &&
      (!dupes || dupes.has(f.id)) &&
      (show !== 'loaded' || !!findLoadedFilament(loaded, f)),
  )
}

/** Grays first, dark to light, then around the color wheel. */
function colorRank(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255)
  const max = Math.max(r!, g!, b!)
  const min = Math.min(r!, g!, b!)
  const light = (max + min) / 2
  const d = max - min
  if (d < 0.08) return light
  const h = max === r ? ((g! - b!) / d + 6) % 6 : max === g ? (b! - r!) / d + 2 : (r! - g!) / d + 4
  return 10 + h * 10 + light
}

/** A sorted copy. Spools without the value sorted by go last either way. */
export function sortSpools(
  list: readonly MyFilament[],
  key: SpoolSort,
  descending = false,
): MyFilament[] {
  const value = (f: MyFilament): string | number | undefined =>
    key === 'td' ? f.td : key === 'color' ? colorRank(f.color) : key === 'added' ? undefined : norm(f[key]) || undefined
  if (key === 'added') return descending ? [...list].reverse() : [...list]
  const sign = descending ? -1 : 1
  return [...list].sort((a, b) => {
    const x = value(a)
    const y = value(b)
    if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1
    return sign * (typeof x === 'number' ? x - (y as number) : x.localeCompare(y as string, undefined, { numeric: true }))
  })
}

/** The brands or materials in use, for a filter's choices. */
export function spoolValues(list: readonly MyFilament[], field: 'brand' | 'material'): string[] {
  const seen = new Map<string, string>()
  for (const f of list) {
    const v = f[field]?.trim()
    if (v && !seen.has(norm(v))) seen.set(norm(v), v)
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b))
}

export type SpoolPatch = Partial<Pick<Filament, 'name' | 'color' | 'td' | 'material' | 'brand'>>

/** One saved spool with a patch applied; a cleared field is removed. */
function patched(f: MyFilament, patch: SpoolPatch): MyFilament {
  const next: MyFilament = { ...f, ...patch }
  next.name = next.name.trim()
  next.color = next.color.toUpperCase()
  // A typed TD is the user's own, no longer the library's estimate.
  if ('td' in patch && patch.td !== f.td) delete next.tdApprox
  if (next.td === undefined) delete next.td
  for (const field of ['material', 'brand'] as const) {
    const v = next[field]?.trim()
    if (v) next[field] = v
    else delete next[field]
  }
  return next
}

/** Edit one spool. A name must be there and not already another spool's. */
export function editSpool(
  list: readonly MyFilament[],
  id: string,
  patch: SpoolPatch,
): { list: MyFilament[] } | { error: string } {
  const old = list.find((f) => f.id === id)
  if (!old) return { list: [...list] }
  const next = patched(old, patch)
  if (!next.name) return { error: 'A saved filament needs a name' }
  const other = findMyFilament(list, next)
  if (other && other.id !== id) return { error: `Another saved filament is named ${other.name}` }
  return { list: list.map((f) => (f.id === id ? next : f)) }
}

/** Set (or clear) the brand or material of several spools at once. */
export function setSpoolField(
  list: readonly MyFilament[],
  ids: ReadonlySet<string>,
  field: 'brand' | 'material',
  value: string,
): MyFilament[] {
  return list.map((f) => (ids.has(f.id) ? patched(f, { [field]: value }) : f))
}

/** A change to make to a project filament so it matches its saved spool again. */
export interface ProjectSync {
  filamentId: string
  /** The project filament's name before the change. */
  name: string
  patch: Partial<Filament>
}

const SYNCED = ['name', 'color', 'td', 'tdApprox', 'material', 'brand'] as const

/**
 * The project filaments saved as a spool that changed from `before` to
 * `after`. Only the fields that changed are copied, so anything the project
 * had set differently stays.
 */
export function planProjectSync(
  before: readonly MyFilament[],
  after: readonly MyFilament[],
  loaded: readonly Filament[],
): ProjectSync[] {
  const now = new Map(after.map((f) => [f.id, f]))
  return loaded.flatMap((f) => {
    const old = savedEntry(before, f)
    const next = old && now.get(old.id)
    if (!old || !next) return []
    const changed: string[] = SYNCED.filter((k) => old[k] !== next[k])
    // TD and whether it is an estimate only make sense together.
    if (changed.includes('td') && !changed.includes('tdApprox')) changed.push('tdApprox')
    const keys = (changed as (typeof SYNCED)[number][]).filter((k) => f[k] !== next[k])
    if (!keys.length) return []
    const patch = Object.fromEntries(keys.map((k) => [k, next[k]])) as Partial<Filament>
    return [{ filamentId: f.id, name: f.name, patch }]
  })
}
