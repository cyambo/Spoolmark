/**
 * Preferences the user sets in the Preferences dialog (File › Preferences…),
 * kept in localStorage. They are this browser's choices, not part of a
 * project.
 *
 * Google Fonts is the only setting so far: fonts.googleapis.com is the one
 * outside service the app can reach, and Google sees every request, so the
 * user can switch it off entirely.
 */

export const GOOGLE_FONTS_KEY = 'spoolmark-google-fonts'

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    // Storage blocked (some private modes).
    return null
  }
}

/**
 * Whether text stickers may load fonts from Google Fonts. On unless the user
 * turned it off: loading one is still something they ask for each time.
 */
export function googleFontsAllowed(storage: Storage | null = safeStorage()): boolean {
  if (sessionOverride !== null) return sessionOverride
  try {
    return storage?.getItem(GOOGLE_FONTS_KEY) !== 'off'
  } catch {
    return true
  }
}

// When storage is blocked the choice still holds for this visit.
let sessionOverride: boolean | null = null
const listeners = new Set<() => void>()

export function setGoogleFontsAllowed(allowed: boolean, storage: Storage | null = safeStorage()) {
  try {
    if (allowed) storage?.removeItem(GOOGLE_FONTS_KEY)
    else storage?.setItem(GOOGLE_FONTS_KEY, 'off')
    sessionOverride = storage ? null : allowed
  } catch {
    sessionOverride = allowed
  }
  for (const fn of listeners) fn()
}

/** For useSyncExternalStore: call `fn` when a preference changes. */
export function subscribePreferences(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
