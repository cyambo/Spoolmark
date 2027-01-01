import type { Sticker } from '../types'

/** Undo / redo entries kept, oldest dropped first (see undoHistory.ts). */
export const HISTORY_LIMIT = 40

function sameVec(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i])
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

/** Shallow equality of plain maps (color pins). */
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
