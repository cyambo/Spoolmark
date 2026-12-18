/**
 * Whether the user allows Spoolmark to download fonts from Google Fonts.
 *
 * Google Fonts are the app's only request to a third-party server, so it is
 * off until the user turns it on: in the first-visit setup, the System panel,
 * or the text sticker form when they pick Google Fonts. Kept in localStorage,
 * and shared by every open form through `subscribeGoogleFonts`.
 */

export const GOOGLE_FONTS_KEY = 'spoolmark-google-fonts'

const listeners = new Set<() => void>()

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function googleFontsAllowed(storage: Storage | null = defaultStorage()): boolean {
  try {
    return storage?.getItem(GOOGLE_FONTS_KEY) === '1'
  } catch {
    return false
  }
}

export function setGoogleFontsAllowed(on: boolean, storage: Storage | null = defaultStorage()) {
  try {
    storage?.setItem(GOOGLE_FONTS_KEY, on ? '1' : '0')
  } catch {
    // Storage may be unavailable (private mode); the choice lasts until reload.
    sessionChoice = on
  }
  for (const l of listeners) l()
}

/** The choice made this visit when storage can't keep it. */
let sessionChoice: boolean | null = null

/** The current choice, with the fallback for browsers that can't store it. */
export function readGoogleFontsAllowed(): boolean {
  return sessionChoice ?? googleFontsAllowed()
}

/** Call `listener` when the choice changes, here or in another tab. */
export function subscribeGoogleFonts(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (e: StorageEvent) => {
    if (e.key === GOOGLE_FONTS_KEY || e.key === null) listener()
  }
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}
