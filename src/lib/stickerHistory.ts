import type { Sticker } from '../types'

/** Undo / redo snapshots kept, oldest dropped first. */
export const HISTORY_LIMIT = 40

function sameVec(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i])
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

/** Shallow equality of plain maps (colour pins). */
function sameRecord(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const ka = Object.keys(a)
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k])
}

/** Field-by-field equality (image data URLs compare by string). */
export function sameSticker(a: Sticker, b: Sticker): boolean {
  if (a === b) return true
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof Sticker)[])
  for (const k of keys) {
    const x = a[k]
    const y = b[k]
    if (Array.isArray(x) && Array.isArray(y)) {
      if (!sameVec(x, y)) return false
    } else if (isRecord(x) && isRecord(y)) {
      if (!sameRecord(x, y)) return false
    } else if (x !== y) {
      return false
    }
  }
  return true
}

export function sameStickers(a: readonly Sticker[], b: readonly Sticker[]): boolean {
  return a === b || (a.length === b.length && a.every((s, i) => sameSticker(s, b[i]!)))
}

/** Push a snapshot unless it repeats the newest one; keeps the last `limit`. */
export function pushSnapshot(
  stack: Sticker[][],
  snapshot: Sticker[],
  limit = HISTORY_LIMIT,
): Sticker[][] {
  const top = stack[stack.length - 1]
  if (top && sameStickers(top, snapshot)) return stack
  return [...stack, snapshot].slice(-limit)
}

/**
 * Newest snapshot that differs from `current`, and the stack without it.
 * Snapshots equal to `current` (a checkpoint taken before an edit that never
 * happened) are skipped, so one undo always visibly undoes something.
 */
export function popDistinct(
  stack: Sticker[][],
  current: readonly Sticker[],
): { snapshot: Sticker[] | null; rest: Sticker[][] } {
  let i = stack.length - 1
  while (i >= 0 && sameStickers(stack[i]!, current)) i--
  if (i < 0) return { snapshot: null, rest: [] }
  return { snapshot: stack[i]!, rest: stack.slice(0, i) }
}

/** True when undo (or redo) from this stack would change something. */
export function hasDistinct(stack: Sticker[][], current: readonly Sticker[]): boolean {
  return stack.some((s) => !sameStickers(s, current))
}
