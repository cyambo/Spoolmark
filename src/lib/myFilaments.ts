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

/** A name without the " (2)" that tells apart two spools of one name. */
const baseKey = (name: string) => myFilamentKey({ name }).replace(/ \(\d+\)$/, '')

/** Same color, TD, material and brand, whatever the names say. */
function sameDetails(a: Filament, b: Filament): boolean {
  return sameFilament({ ...a, name: '', libraryId: undefined }, { ...b, name: '', libraryId: undefined })
}

/** The entry that already holds this spool, under its name or a numbered copy of it. */
function findCopy(list: readonly MyFilament[], f: Filament): MyFilament | undefined {
  const exact = findMyFilament(list, f)
  if (exact && sameDetails(exact, f)) return exact
  const base = baseKey(f.name)
  return list.find((m) => baseKey(m.name) === base && sameDetails(m, f))
}

/** A numbered copy of this filament's name ("PLA Red (2)") that holds the same spool. */
function numberedCopy(list: readonly MyFilament[], f: Filament): MyFilament | undefined {
  const key = myFilamentKey(f)
  return list.find((m) => myFilamentKey(m) !== key && baseKey(m.name) === key && sameDetails(m, f))
}

/** The first "Name (2)", "Name (3)"… nobody has. */
function freeName(list: readonly MyFilament[], name: string): string {
  const stem = name.trim().replace(/ \(\d+\)$/, '')
  let n = 2
  while (findMyFilament(list, { name: `${stem} (${n})` })) n++
  return `${stem} (${n})`
}

/**
 * Entries from storage or an imported file (filamentLibrary.ts reads the
 * file); unnamed or unusable ones are dropped. A repeated name is dropped
 * when it is the same spool again, and numbered ("PLA Red (2)") when its
 * details differ, so nothing is lost.
 */
export function sanitizeMyFilaments(raw: unknown): MyFilament[] {
  const list =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as { filaments?: unknown }).filaments
      : raw
  const out: MyFilament[] = []
  for (const f of sanitizeFilaments(list)) {
    let name = f.name.trim()
    if (!name) continue
    if (findMyFilament(out, f)) {
      if (findCopy(out, f)) continue
      name = freeName(out, name)
    }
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

/** The entry a saved (★) filament is kept as: under its name, or a numbered copy of it. */
export function savedEntry(list: readonly MyFilament[], f: Filament): MyFilament | undefined {
  const exact = findMyFilament(list, f)
  return exact && sameFilament(exact, f) ? exact : (numberedCopy(list, f) ?? exact)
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
  if (numberedCopy(list, f)) return 'saved'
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

/** What to do with an imported spool whose name is saved with other details. */
export type ClashChoice = 'replace' | 'keep' | 'skip'

export interface ImportClash {
  /** myFilamentKey of the imported entry: the key into mergeImport's choices. */
  key: string
  incoming: Filament
  saved: MyFilament
}

/** The imported spools the user has to decide about. */
export function importClashes(list: readonly MyFilament[], add: readonly Filament[]): ImportClash[] {
  return add.flatMap((incoming) => {
    const saved = findMyFilament(list, incoming)
    return saved && !findCopy(list, incoming) ? [{ key: myFilamentKey(incoming), incoming, saved }] : []
  })
}

/**
 * Add imported spools (names already unique, as sanitizeMyFilaments leaves
 * them) to My filaments. A spool already saved is left alone, or updated when
 * it has the same name. A clash follows `choices`, keeping both by default.
 * `imported` counts the spools now saved from the file; `dropped` the ones a
 * full list had no room for.
 */
export function mergeImport(
  list: readonly MyFilament[],
  add: readonly Filament[],
  choices: Readonly<Record<string, ClashChoice>> = {},
): { list: MyFilament[]; imported: number; skipped: number; dropped: number } {
  let next = [...list]
  let imported = 0
  let skipped = 0
  let dropped = 0
  const clashes = new Set(importClashes(list, add).map((c) => c.key))
  const insert = (f: Filament) => {
    if (next.length >= MAX_MY_FILAMENTS) dropped++
    else {
      next = upsertMyFilaments(next, [f])
      imported++
    }
  }
  const update = (f: Filament) => {
    next = upsertMyFilaments(next, [f])
    imported++
  }
  // New names first, so a kept-both copy can't take a name the file uses.
  for (const f of add) {
    const key = myFilamentKey(f)
    if (!key || clashes.has(key)) continue
    const copy = findCopy(list, f)
    if (!copy) insert(f)
    else if (myFilamentKey(copy) === key) update(f)
    else imported++
  }
  for (const f of add) {
    const key = myFilamentKey(f)
    if (!clashes.has(key)) continue
    const choice = choices[key] ?? 'keep'
    if (choice === 'skip') skipped++
    else if (choice === 'replace') update(f)
    else insert({ ...f, name: freeName(next, f.name) })
  }
  return { list: next, imported, skipped, dropped }
}

/**
 * Save project filaments to My filaments (☆, Save all, a scan, "Save your
 * filaments first?"). Saving updates the spool saved under that name: an edit
 * changes it, and never makes a copy. Only filaments loaded together under one
 * name are separate spools, kept as "PLA Red", "PLA Red (2)"…
 *
 * `loaded` is the project's list and `which` the ones to save (all of them by
 * default); one of `which` not in `loaded` yet counts as loaded too.
 */
export function saveLoadedFilaments(
  list: readonly MyFilament[],
  loaded: readonly Filament[],
  which: readonly Filament[] = loaded,
): MyFilament[] {
  const toSave = new Map(which.map((f) => [f.id, f]))
  const all = loaded.map((f) => toSave.get(f.id) ?? f)
  all.push(...which.filter((f) => !loaded.some((l) => l.id === f.id)))
  const names = new Set(all.map(myFilamentKey))
  const next = [...list]
  for (const name of names) {
    const group = name ? all.filter((f) => myFilamentKey(f) === name) : []
    if (!group.some((f) => toSave.has(f.id))) continue
    // The spools saved for this name: its own entry, then the numbered ones no
    // other loaded name claims.
    const exact = findMyFilament(next, { name })
    const numbered = next.filter((m) => {
      const key = myFilamentKey(m)
      return key !== name && baseKey(m.name) === name && !names.has(key)
    })
    const slots = [exact, ...numbered]
    const taken = new Set<string>()
    // One already saved as it is keeps its entry.
    const held = group.map((f) => {
      const same = slots.find((m) => m && !taken.has(m.id) && sameDetails(m, f))
      if (same) taken.add(same.id)
      return same
    })
    group.forEach((f, i) => {
      if (!toSave.has(f.id)) return
      // An edited one updates the entry in its place in the list.
      const own = held[i] ?? slots[i]
      const entry = own && (held[i] || !taken.has(own.id)) ? own : undefined
      const fields = entryFields(f)
      if (entry) {
        taken.add(entry.id)
        next[next.findIndex((m) => m.id === entry.id)] = { ...fields, name: entry.name, id: entry.id }
      } else if (next.length < MAX_MY_FILAMENTS) {
        const id = crypto.randomUUID()
        taken.add(id)
        next.push({ ...fields, name: findMyFilament(next, f) ? freeName(next, f.name) : fields.name, id })
      }
    })
  }
  return next
}

/**
 * The project filament matching a library entry, if loaded: same name and
 * color, or the spool a numbered entry was saved from.
 */
export function findLoadedFilament(
  filaments: readonly Filament[],
  entry: MyFilament,
): Filament | undefined {
  return (
    filaments.find(
      (f) =>
        myFilamentKey(f) === myFilamentKey(entry) &&
        f.color.toUpperCase() === entry.color.toUpperCase(),
    ) ?? filaments.find((f) => numberedCopy([entry], f))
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
