/**
 * "What's loaded in your printer?", asked with the first image while the
 * filaments are still Spoolmark's starter set. Once answered it isn't asked
 * again.
 */
export const FILAMENT_QUESTION_SEEN_KEY = 'spoolmark.filamentQuestionSeen'

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function filamentQuestionSeen(storage: Storage | null = defaultStorage()): boolean {
  try {
    return storage?.getItem(FILAMENT_QUESTION_SEEN_KEY) === '1'
  } catch {
    return false
  }
}

export function markFilamentQuestionSeen(storage: Storage | null = defaultStorage()) {
  try {
    storage?.setItem(FILAMENT_QUESTION_SEEN_KEY, '1')
  } catch {
    // Storage may be unavailable (private mode); it asks again next visit.
  }
}

/** A common spool set the question offers; the first is the object filament. */
export const CMYKW_SET = [
  ['White', '#F4F4F0'],
  ['Cyan', '#00A3E0'],
  ['Magenta', '#D6007E'],
  ['Yellow', '#F7D117'],
  ['Black', '#1A1A1A'],
] as const
