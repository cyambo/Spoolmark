import type { Sticker } from '../types'

/**
 * Sticker groups: copies stamped in one run can be merged into a group. A
 * group is one row in the sticker list; its copies keep their own place on
 * the model but share everything else, so an edit to one is an edit to all.
 * The copies sit next to each other in the stack and move through it as one.
 */

/** Fields every copy in a group holds the same value for. */
export const GROUP_SHARED_KEYS = [
  'name',
  'imageDataUrl',
  'mode',
  'raiseMm',
  'insetMm',
  'chamferMm',
  'relief',
  'levelTop',
  'maxColors',
  'mapping',
  'noWrapBack',
  'wrapDeg',
  'cellMm',
  'smoothing',
  'adjust',
  'speckMm2',
  'colorPins',
  'solidFilamentId',
  'hidden',
  'locked',
  'text',
] as const satisfies readonly (keyof Sticker)[]

const SHARED = new Set<string>(GROUP_SHARED_KEYS)

/** Ids of the copies in a sticker's group, in stack order (just itself when ungrouped). */
export function groupMemberIds(stickers: Sticker[], id: string): string[] {
  const s = stickers.find((x) => x.id === id)
  if (!s) return []
  if (!s.groupId) return [s.id]
  return stickers.filter((x) => x.groupId === s.groupId).map((x) => x.id)
}

/**
 * Apply an edit to a sticker and, when it is grouped, to its group. Shared
 * fields are copied to every copy. Size and spin change every copy by the
 * same factor / angle, so copies stamped at different sizes keep their
 * proportions. Where a copy sits on the model is its own.
 */
export function applyStickerPatch(
  stickers: Sticker[],
  id: string,
  patch: Partial<Sticker>,
): Sticker[] {
  const target = stickers.find((s) => s.id === id)
  if (!target) return stickers
  if (!target.groupId) return stickers.map((s) => (s.id === id ? { ...s, ...patch } : s))

  const shared: Partial<Sticker> = {}
  for (const [k, v] of Object.entries(patch)) {
    if (SHARED.has(k)) (shared as Record<string, unknown>)[k] = v
  }
  const scaleW = patch.width !== undefined && target.width > 0 ? patch.width / target.width : 1
  const scaleH = patch.height !== undefined && target.height > 0 ? patch.height / target.height : 1
  const spin = patch.rotation !== undefined ? patch.rotation - target.rotation : 0

  return stickers.map((s) => {
    if (s.id === id) return { ...s, ...patch }
    if (s.groupId !== target.groupId) return s
    const next: Sticker = { ...s, ...shared }
    if (patch.width !== undefined) next.width = s.width * scaleW
    if (patch.height !== undefined) next.height = s.height * scaleH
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

/**
 * Merge these stickers into one new group. They take the shared settings and
 * name of `leadId` (by default the first of them in the stack), and move
 * together to where the first one sits in the stack. Fewer than two that
 * exist: nothing changes.
 */
export function mergeIntoGroup(
  stickers: Sticker[],
  ids: string[],
  groupId: string,
  leadId?: string,
): Sticker[] {
  const wanted = new Set(ids)
  const members = stickers.filter((s) => wanted.has(s.id))
  if (members.length < 2) return stickers
  const lead = members.find((s) => s.id === leadId) ?? members[0]!
  const shared: Partial<Sticker> = {}
  for (const k of GROUP_SHARED_KEYS) (shared as Record<string, unknown>)[k] = lead[k]
  // Groups the copies came from lose them; one left on its own is ungrouped.
  const oldGroups = new Set(members.map((s) => s.groupId).filter(Boolean))
  const merged = members.map((s) => ({ ...s, ...shared, groupId }))
  const firstIndex = stickers.findIndex((s) => wanted.has(s.id))
  const rest = stickers.filter((s) => !wanted.has(s.id))
  const insertAt = stickers.slice(0, firstIndex).filter((s) => !wanted.has(s.id)).length
  const next = [...rest.slice(0, insertAt), ...merged, ...rest.slice(insertAt)]
  return oldGroups.size ? dropSingletonGroups(next) : next
}

/** Split a group back into separate stickers, each with its own name. */
export function ungroup(
  stickers: Sticker[],
  groupId: string,
  nameFor: (base: string, taken: string[]) => string,
): Sticker[] {
  const taken = stickers.filter((s) => s.groupId !== groupId).map((s) => s.name)
  let first = true
  return stickers.map((s) => {
    if (s.groupId !== groupId) return s
    const next: Sticker = { ...s, groupId: undefined }
    if (first) first = false
    else next.name = nameFor(s.name, taken)
    taken.push(next.name)
    return next
  })
}

/** A group with one copy left is just a sticker. */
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
 * Move a sticker's row (the whole group when grouped) one row up (+1) or
 * down (−1) the stack, past the neighboring row.
 */
export function moveRow(stickers: Sticker[], id: string, delta: number): Sticker[] {
  const rows = stickerRows(stickers)
  const i = rows.findIndex((r) => r.members.some((m) => m.id === id))
  const j = i + Math.sign(delta)
  if (i < 0 || j < 0 || j >= rows.length || delta === 0) return stickers
  const next = [...rows]
  const [row] = next.splice(i, 1)
  next.splice(j, 0, row!)
  return next.flatMap((r) => r.members)
}

/** Id of the last copy in a sticker's group (itself when ungrouped). */
export function lastInGroup(stickers: Sticker[], id: string): string {
  const ids = groupMemberIds(stickers, id)
  return ids[ids.length - 1] ?? id
}

/**
 * The rows a sticker can be grouped with: other stickers and groups showing
 * the same image (copies stamped and kept separate, or duplicated). A group
 * shares one image, so different images can't be grouped. Locked ones are
 * left out: grouping changes their settings.
 */
export function groupCandidates(stickers: Sticker[], id: string): StickerRow[] {
  const s = stickers.find((x) => x.id === id)
  if (!s) return []
  return stickerRows(stickers).filter(
    (row) =>
      !row.members.some((m) => m.id === id) &&
      !row.lead.locked &&
      row.lead.imageDataUrl === s.imageDataUrl,
  )
}

/**
 * The Group stickers window's sets: rows that show the same image, for each
 * image with something to do, either two or more rows to group or a group to
 * split. Locked rows are listed but can't join a group.
 */
export function groupSets(stickers: Sticker[]): StickerRow[][] {
  const byImage = new Map<string, StickerRow[]>()
  for (const row of stickerRows(stickers)) {
    const rows = byImage.get(row.lead.imageDataUrl)
    if (rows) rows.push(row)
    else byImage.set(row.lead.imageDataUrl, [row])
  }
  return [...byImage.values()].filter(
    (rows) => rows.some((r) => r.members.length > 1) || rows.filter((r) => !r.lead.locked).length > 1,
  )
}

/**
 * Put a sticker and its group back as they were in `before`, for Cancel in its
 * Color and Edit views. Other stickers stay as they are now, and a sticker
 * deleted since stays deleted.
 */
export function revertStickers(now: Sticker[], before: Sticker[], id: string): Sticker[] {
  const ids = new Set([...groupMemberIds(before, id), ...groupMemberIds(now, id)])
  const was = new Map(before.map((s) => [s.id, s]))
  let regrouped = false
  const next = now.map((s) => {
    const old = ids.has(s.id) ? was.get(s.id) : undefined
    if (!old) return s
    if (old.groupId !== s.groupId) regrouped = true
    return old
  })
  // Grouping moves copies together in the stack, so undoing it moves them back.
  if (!regrouped) return next
  const at = new Map(before.map((s, i) => [s.id, i]))
  return next.sort((a, b) => (at.get(a.id) ?? before.length) - (at.get(b.id) ?? before.length))
}
