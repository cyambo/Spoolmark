import { clampSize } from './stickerSize'
import type { Sticker } from '../types'

/**
 * Sticker groups and multi-selection. A group is any set of stickers that
 * share a `groupId`: one row in the sticker list, selected by clicking any of
 * them, and next to each other in the stack. Members keep their own settings.
 * An edit made while several stickers are selected goes to all of them.
 */

/**
 * Fields that belong to one picture. An edit to these only reaches selected
 * stickers that show the same picture, so a mixed selection never ends up with
 * one sticker's image, text or name on all the others.
 */
const PICTURE_KEYS = new Set<keyof Sticker>(['name', 'imageDataUrl', 'text', 'colorPins', 'colorHeights', 'relief', 'qr', 'pattern'])

/** Where a sticker sits, and the spot of the model it is limited to, are always its own. */
const PLACE_KEYS = new Set<keyof Sticker>(['id', 'position', 'normal', 'groupId', 'area'])

/** Ids of the stickers in a sticker's group, in stack order (just itself when ungrouped). */
export function groupMemberIds(stickers: Sticker[], id: string): string[] {
  const s = stickers.find((x) => x.id === id)
  if (!s) return []
  if (!s.groupId) return [s.id]
  return stickers.filter((x) => x.groupId === s.groupId).map((x) => x.id)
}

/** These stickers and everything grouped with them, in stack order. */
export function withGroups(stickers: Sticker[], ids: readonly string[]): string[] {
  const wanted = new Set(ids.flatMap((id) => groupMemberIds(stickers, id)))
  return stickers.filter((s) => wanted.has(s.id)).map((s) => s.id)
}

/**
 * The selection after clicking a sticker. The last id is the one the sidebar
 * shows and the others follow. A plain click selects the sticker's group;
 * `toggle` (Shift or Ctrl/⌘ click) adds the group, or takes it out when it is
 * already all selected.
 */
export function clickSelection(
  stickers: Sticker[],
  selection: readonly string[],
  id: string,
  toggle: boolean,
): string[] {
  const group = groupMemberIds(stickers, id)
  if (!group.length) return [...selection]
  const clicked = new Set(group)
  const rest = selection.filter((x) => !clicked.has(x))
  if (toggle && group.every((x) => selection.includes(x))) return rest
  const ordered = [...group.filter((x) => x !== id), id]
  return toggle ? [...rest, ...ordered] : ordered
}

/**
 * Whether two stickers show the same picture. A pattern is redrawn to each
 * sticker's size, so its copies are told by the pattern, not the image.
 */
function showsSame(a: Sticker, b: Sticker): boolean {
  if (a.imageDataUrl === b.imageDataUrl) return true
  return !!a.pattern && !!b.pattern && JSON.stringify(a.pattern) === JSON.stringify(b.pattern)
}

/** Of these targets, the ones showing `id`'s picture. */
export function samePicture(stickers: Sticker[], id: string, targets: readonly string[]): Set<string> {
  const lead = stickers.find((s) => s.id === id)
  return new Set(
    stickers
      .filter((s) => s.id === id || (targets.includes(s.id) && !s.locked && !!lead && showsSame(s, lead)))
      .map((s) => s.id),
  )
}

/**
 * What alignment moves: each group as one block, or, when the selection is all
 * from one group, each sticker on its own.
 */
export function arrangeUnits(picked: Sticker[]): Sticker[][] {
  const rows = stickerRows(picked)
  return rows.length === 1 ? picked.map((s) => [s]) : rows.map((r) => r.members)
}

/** Every sticker showing the same picture as this one, itself last. */
export function copyIds(stickers: Sticker[], id: string): string[] {
  const s = stickers.find((x) => x.id === id)
  if (!s) return []
  const others = stickers.filter((x) => x.id !== id && showsSame(x, s))
  return [...others.map((x) => x.id), id]
}

/**
 * Apply an edit to a sticker and the other `targets` (the selection). Settings
 * are copied to each; size and spin change each by the same factor / angle, so
 * stickers of different sizes keep their proportions. Locked ones are left
 * alone unless they are the edited sticker, or the edit is to `locked` or
 * `hidden`.
 */
export function applyStickerPatch(
  stickers: Sticker[],
  id: string,
  patch: Partial<Sticker>,
  targets: readonly string[] = [id],
): Sticker[] {
  const lead = stickers.find((s) => s.id === id)
  if (!lead) return stickers
  const wanted = new Set(targets)
  const keys = Object.keys(patch) as (keyof Sticker)[]
  const viewOnly = keys.every((k) => k === 'locked' || k === 'hidden')
  const scaleW = patch.width !== undefined && lead.width > 0 ? patch.width / lead.width : 1
  const scaleH = patch.height !== undefined && lead.height > 0 ? patch.height / lead.height : 1
  const spin = patch.rotation !== undefined ? patch.rotation - lead.rotation : 0

  return stickers.map((s) => {
    if (s.id === id) return { ...s, ...patch }
    if (!wanted.has(s.id) || (s.locked && !viewOnly)) return s
    const samePicture = showsSame(s, lead)
    const next: Sticker = { ...s }
    for (const k of keys) {
      if (PLACE_KEYS.has(k) || k === 'width' || k === 'height' || k === 'rotation') continue
      // A relief read from the sticker's own brightness suits any picture.
      const shared = !PICTURE_KEYS.has(k) || (k === 'relief' && !patch.relief?.imageDataUrl)
      if (shared || samePicture) (next as unknown as Record<string, unknown>)[k] = patch[k]
    }
    if (patch.width !== undefined) next.width = clampSize(s.width * scaleW)
    if (patch.height !== undefined) next.height = clampSize(s.height * scaleH)
    if (patch.rotation !== undefined) next.rotation = wrapAngle(s.rotation + spin)
    return next
  })
}

function wrapAngle(a: number): number {
  const t = Math.PI * 2
  let r = ((a + Math.PI) % t + t) % t - Math.PI
  if (r === -Math.PI) r = Math.PI
  return r
}

/** True when these stickers (with their groups) aren't already one group. */
export function canGroup(stickers: Sticker[], ids: readonly string[]): boolean {
  const all = withGroups(stickers, ids)
  if (all.length < 2) return false
  const groups = new Set(stickers.filter((s) => all.includes(s.id)).map((s) => s.groupId ?? s.id))
  return groups.size > 1
}

/**
 * Put these stickers, and any groups they are in, into one new group. They
 * keep their settings and move together to where the first one sits in the
 * stack. Fewer than two that exist: nothing changes.
 */
export function mergeIntoGroup(stickers: Sticker[], ids: readonly string[], groupId: string): Sticker[] {
  const wanted = new Set(withGroups(stickers, ids))
  if (wanted.size < 2) return stickers
  const merged = stickers.filter((s) => wanted.has(s.id)).map((s) => ({ ...s, groupId }))
  const firstIndex = stickers.findIndex((s) => wanted.has(s.id))
  const rest = stickers.filter((s) => !wanted.has(s.id))
  return [...rest.slice(0, firstIndex), ...merged, ...rest.slice(firstIndex)]
}

/**
 * Split groups back into separate stickers. Members that share a name are
 * renamed, so the list can tell them apart.
 */
export function ungroup(
  stickers: Sticker[],
  groupIds: ReadonlySet<string>,
  nameFor: (base: string, taken: string[]) => string,
): Sticker[] {
  const split = (s: Sticker) => !!s.groupId && groupIds.has(s.groupId)
  const taken = stickers.filter((s) => !split(s)).map((s) => s.name)
  return stickers.map((s) => {
    if (!split(s)) return s
    const next: Sticker = { ...s, groupId: undefined }
    if (taken.includes(s.name)) next.name = nameFor(s.name, taken)
    taken.push(next.name)
    return next
  })
}

/** A group with one sticker left is just a sticker. */
export function dropSingletonGroups(stickers: Sticker[]): Sticker[] {
  const counts = new Map<string, number>()
  for (const s of stickers) if (s.groupId) counts.set(s.groupId, (counts.get(s.groupId) ?? 0) + 1)
  if (![...counts.values()].some((n) => n < 2)) return stickers
  return stickers.map((s) => (s.groupId && counts.get(s.groupId)! < 2 ? { ...s, groupId: undefined } : s))
}

/** One sticker-list row: a sticker on its own, or a group's copies. */
export interface StickerRow {
  /** The row's first copy: its id selects the row, its fields are the group's. */
  lead: Sticker
  members: Sticker[]
}

/**
 * The sticker list as rows, bottom of the stack first. A group's copies that
 * somehow got split apart in the stack are still listed as one row, where
 * the first of them sits.
 */
export function stickerRows(stickers: Sticker[]): StickerRow[] {
  const rows: StickerRow[] = []
  const byGroup = new Map<string, StickerRow>()
  for (const s of stickers) {
    if (s.groupId) {
      const row = byGroup.get(s.groupId)
      if (row) {
        row.members.push(s)
        continue
      }
      const fresh = { lead: s, members: [s] }
      byGroup.set(s.groupId, fresh)
      rows.push(fresh)
    } else {
      rows.push({ lead: s, members: [s] })
    }
  }
  return rows
}

/**
 * Move the rows holding these stickers one row up (+1) or down (−1) the stack.
 * Each passes one unselected neighbor; rows already at that end stay.
 */
export function moveRows(stickers: Sticker[], ids: readonly string[], delta: number): Sticker[] {
  const rows = stickerRows(stickers)
  const picked = new Set(rows.filter((r) => r.members.some((m) => ids.includes(m.id))))
  const step = Math.sign(delta)
  let moved = false
  // Start at the end they are heading for, so the one in front moves first.
  for (let n = 0; step !== 0 && n < rows.length; n++) {
    const i = step > 0 ? rows.length - 1 - n : n
    const j = i + step
    if (!picked.has(rows[i]!) || j < 0 || j >= rows.length || picked.has(rows[j]!)) continue
    ;[rows[i], rows[j]] = [rows[j]!, rows[i]!]
    moved = true
  }
  return moved ? rows.flatMap((r) => r.members) : stickers
}

/** Id of the last sticker in a sticker's group (itself when ungrouped). */
export function lastInGroup(stickers: Sticker[], id: string): string {
  const ids = groupMemberIds(stickers, id)
  return ids[ids.length - 1] ?? id
}

/**
 * Put these stickers and their groups back as they were in `before`, for
 * Cancel in the Color and Edit views. Other stickers stay as they are now, and
 * a sticker deleted since stays deleted.
 */
export function revertStickers(now: Sticker[], before: Sticker[], targets: readonly string[]): Sticker[] {
  const ids = new Set([...withGroups(before, targets), ...withGroups(now, targets)])
  const was = new Map(before.map((s) => [s.id, s]))
  let regrouped = false
  const next = now.map((s) => {
    const old = ids.has(s.id) ? was.get(s.id) : undefined
    if (!old) return s
    if (old.groupId !== s.groupId) regrouped = true
    return old
  })
  // Grouping moves stickers together in the stack, so undoing it moves them back.
  if (!regrouped) return next
  const at = new Map(before.map((s, i) => [s.id, i]))
  return next.sort((a, b) => (at.get(a.id) ?? before.length) - (at.get(b.id) ?? before.length))
}
