import type { Filament } from '../types'
import { sanitizeFilaments } from './projectFile'
import { starterColor, starterName } from './starterFilaments'
import { MAX_FILAMENTS } from './limits'

/**
 * My filaments: the user's own spools, kept in this browser across projects,
 * so they can be picked into any project instead of typed or scanned again.
 * Entries are Filaments; `id` names the entry in the library, not a project slot.
 */
export type MyFilament = Filament

export const MY_FILAMENTS_KEY = 'spoolmark-my-filaments'

/** Most entries kept; more are dropped on save and import. */
export const MAX_MY_FILAMENTS = 300

/** Library entries are matched by name, trimmed and case insensitive. */
export function myFilamentKey(f: Pick<Filament, 'name'>): string {
  return f.name.trim().toLowerCase()
}

/**
 * Entries from storage or an imported file (filamentLibrary.ts reads the
 * file); unnamed or unusable ones are dropped, and a repeated name keeps its
 * first entry.
 */
export function sanitizeMyFilaments(raw: unknown): MyFilament[] {
  const list =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as { filaments?: unknown }).filaments
      : raw
  const out: MyFilament[] = []
  const names = new Set<string>()
  for (const f of sanitizeFilaments(list)) {
    const name = f.name.trim()
    const key = myFilamentKey(f)
    if (!name || names.has(key)) continue
    names.add(key)
    out.push({ ...f, name })
    if (out.length >= MAX_MY_FILAMENTS) break
  }
  return out
}

export function loadMyFilaments(storage: Pick<Storage, 'getItem'> = localStorage): MyFilament[] {
  try {
    return sanitizeMyFilaments(JSON.parse(storage.getItem(MY_FILAMENTS_KEY) ?? '[]'))
  } catch {
    return []
  }
}

/** The fields a library entry keeps from a project filament (no slot id). */
function entryFields(f: Filament): Omit<MyFilament, 'id'> {
  const { id: _id, ...rest } = f
  return { ...rest, name: f.name.trim() }
}

/** True when the entry holds the same spool data as the filament (ids aside). */
export function sameFilament(a: Filament, b: Filament): boolean {
  const x = entryFields(a)
  const y = entryFields(b)
  return (
    myFilamentKey(x) === myFilamentKey(y) &&
    x.color.toUpperCase() === y.color.toUpperCase() &&
    x.td === y.td &&
    !!x.tdApprox === !!y.tdApprox &&
    (x.material ?? '') === (y.material ?? '') &&
    (x.brand ?? '') === (y.brand ?? '') &&
    x.libraryId === y.libraryId
  )
}

/** The library entry under this filament's name, if any. */
export function findMyFilament(list: readonly MyFilament[], f: Pick<Filament, 'name'>): MyFilament | undefined {
  const key = myFilamentKey(f)
  return key ? list.find((m) => myFilamentKey(m) === key) : undefined
}

/**
 * How a project filament stands in My filaments: not there, saved as it is,
 * or saved under its name with other values (saving again updates it).
 */
export function myFilamentState(
  list: readonly MyFilament[],
  f: Filament,
): 'none' | 'saved' | 'changed' {
  const m = findMyFilament(list, f)
  if (!m) return 'none'
  return sameFilament(m, f) ? 'saved' : 'changed'
}

/**
 * Add filaments to My filaments, replacing any entry with the same name (it
 * keeps its id and place). Unnamed filaments are skipped.
 */
export function upsertMyFilaments(list: readonly MyFilament[], add: readonly Filament[]): MyFilament[] {
  const next = [...list]
  for (const f of add) {
    if (!f.name.trim()) continue
    const fields = entryFields(f)
    const i = next.findIndex((m) => myFilamentKey(m) === myFilamentKey(fields))
    if (i >= 0) next[i] = { ...fields, id: next[i]!.id }
    else if (next.length < MAX_MY_FILAMENTS) next.push({ ...fields, id: crypto.randomUUID() })
  }
  return next
}

/**
 * How many of `add` upsertMyFilaments would store: the named ones that
 * replace an entry or fit under the limit. A full list drops new names, so
 * import messages count this, not how many entries a file held.
 */
export function countUpserted(list: readonly MyFilament[], add: readonly Filament[]): number {
  const keys = new Set(list.map(myFilamentKey))
  let n = 0
  for (const f of add) {
    const key = myFilamentKey(f)
    if (!key) continue
    if (keys.has(key)) n++
    else if (keys.size < MAX_MY_FILAMENTS) {
      keys.add(key)
      n++
    }
  }
  return n
}

/** The project filament matching a library entry (same name and color), if loaded. */
export function findLoadedFilament(
  filaments: readonly Filament[],
  entry: MyFilament,
): Filament | undefined {
  return filaments.find(
    (f) =>
      myFilamentKey(f) === myFilamentKey(entry) &&
      f.color.toUpperCase() === entry.color.toUpperCase(),
  )
}

/** One line for an entry: color, TD, material and brand. */
export function myFilamentSummary(f: MyFilament): string {
  return [
    f.color,
    f.td != null ? `TD ${f.tdApprox ? '~' : ''}${f.td}` : 'TD est.',
    f.material,
    f.brand,
  ]
    .filter(Boolean)
    .join(' · ')
}

/**
 * A filament Spoolmark made up itself and nobody touched (White, Black, Red,
 * "Filament 4" … in their starter colors): nothing to lose by dropping it.
 */
function isUntouchedStarter(f: Filament): boolean {
  if (f.source !== 'manual' || f.td != null || f.libraryId != null) return false
  if (f.material != null || f.brand != null) return false
  const color = f.color.toUpperCase()
  for (let i = 0; i < MAX_FILAMENTS; i++) {
    if (f.name === starterName(i) && color === starterColor(i)) return true
  }
  return false
}

/**
 * The filaments about to be dropped (a project opened over them, slots
 * removed) that would be lost: named, not saved in My filaments as they are,
 * and not one of the made-up starter filaments. Asking to save these first
 * keeps a user's spools from vanishing with the project they were set up in.
 */
export function filamentsToSave(
  list: readonly MyFilament[],
  dropping: readonly Filament[],
): Filament[] {
  return dropping.filter(
    (f) => f.name.trim() && !isUntouchedStarter(f) && myFilamentState(list, f) !== 'saved',
  )
}
