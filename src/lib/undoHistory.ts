/**
 * Undo / redo across stickers and the setup they print with: filaments, the
 * object filament, slicer, printer and setup, nozzle, layer settings, the
 * print orientation and the rotation on the bed. Each history entry holds all of it, so one undo puts
 * back a filament change and the sticker changes it caused (Mix colors
 * clamped, Detail following the nozzle) together.
 *
 * Model scale is not in it: resizing the model rescales every entry instead
 * (see scaleStickers in the store). Opening a model or project starts a new
 * history.
 */
import type { Filament, ModelDab, SlicerTarget, Sticker } from '../types'
import { HISTORY_LIMIT, sameStickers } from './stickerHistory'

/** The settings undo covers besides the stickers. */
export interface UndoSettings {
  filaments: Filament[]
  baseFilamentId: string | null
  slicerTarget: SlicerTarget
  printerChoice: Partial<Record<SlicerTarget, string>>
  setupChoice: Record<string, string>
  nozzleMm: number
  layerHeightMm: number
  mixSublayers: boolean
  printUp: [number, number, number] | null
  printSpin: number
  /** Color painted on the model. */
  paint: ModelDab[]
}

export interface HistoryEntry {
  stickers: Sticker[]
  settings: UndoSettings
}

/** JSON with object keys sorted, so equal settings compare equal whatever order edits left their keys in. */
function stableJson(v: unknown): string {
  return JSON.stringify(v, (_k, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value as Record<string, unknown>)
            .sort()
            .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
            .map((k) => [k, (value as Record<string, unknown>)[k]]),
        )
      : value,
  )
}

const SETTING_LABELS: [keyof UndoSettings, string][] = [
  ['filaments', 'filaments'],
  ['baseFilamentId', 'object filament'],
  ['slicerTarget', 'slicer'],
  ['printerChoice', 'printer'],
  ['setupChoice', 'printer'],
  ['nozzleMm', 'nozzle'],
  ['layerHeightMm', 'layer height'],
  ['mixSublayers', 'layer height'],
  ['printUp', 'print orientation'],
  ['printSpin', 'model rotation'],
  ['paint', 'model paint'],
]

function sameSetting(a: UndoSettings, b: UndoSettings, key: keyof UndoSettings): boolean {
  return a[key] === b[key] || stableJson(a[key]) === stableJson(b[key])
}

export function sameSettings(a: UndoSettings, b: UndoSettings): boolean {
  return a === b || SETTING_LABELS.every(([key]) => sameSetting(a, b, key))
}

export function sameEntry(a: HistoryEntry, b: HistoryEntry): boolean {
  return a === b || (sameStickers(a.stickers, b.stickers) && sameSettings(a.settings, b.settings))
}

/** What differs between two entries, in words for the status line ("filaments, stickers"). */
export function describeChange(from: HistoryEntry, to: HistoryEntry): string {
  const parts: string[] = []
  for (const [key, label] of SETTING_LABELS) {
    if (!parts.includes(label) && !sameSetting(from.settings, to.settings, key)) parts.push(label)
  }
  if (!sameStickers(from.stickers, to.stickers)) parts.push('stickers')
  return parts.join(', ')
}

/** Push an entry unless it repeats the newest one; keeps the last `limit`. */
export function pushEntry(stack: HistoryEntry[], entry: HistoryEntry, limit = HISTORY_LIMIT): HistoryEntry[] {
  const top = stack[stack.length - 1]
  if (top && sameEntry(top, entry)) return stack
  return [...stack, entry].slice(-limit)
}

/**
 * Newest entry that differs from `current`, and the stack without it. Entries
 * equal to `current` (a checkpoint before an edit that never happened) are
 * skipped, so one undo always visibly undoes something.
 */
export function popDistinctEntry(
  stack: HistoryEntry[],
  current: HistoryEntry,
): { entry: HistoryEntry | null; rest: HistoryEntry[] } {
  let i = stack.length - 1
  while (i >= 0 && sameEntry(stack[i]!, current)) i--
  if (i < 0) return { entry: null, rest: [] }
  return { entry: stack[i]!, rest: stack.slice(0, i) }
}

/** True when undo (or redo) from this stack would change something. */
export function hasDistinctEntry(stack: HistoryEntry[], current: HistoryEntry): boolean {
  return stack.some((e) => !sameEntry(e, current))
}

/**
 * Whether a settings edit joins the undo step before it instead of starting a
 * new one: the same control (key) changed again within `windowMs`, as a color
 * picker or a number field does on every move; or any edit made by the same
 * click (adding a filament from My filaments and making it the object
 * filament). Any other edit in between starts a new step.
 */
export function joinsLastStep(
  last: { key: string; at: number } | null,
  key: string,
  now: number,
  windowMs = SETTINGS_STEP_MS,
): boolean {
  if (!last) return false
  const since = now - last.at
  return since <= SAME_ACTION_MS || (last.key === key && since <= windowMs)
}

/** Edits this close together came from one click. */
export const SAME_ACTION_MS = 30

/** How long a run of edits to one setting counts as one undo step. */
export const SETTINGS_STEP_MS = 1000
