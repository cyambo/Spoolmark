import { TOUR_SEEN_KEY } from './tourSeen'

export const SETUP_SEEN_KEY = 'spoolmark.setupSeen'

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/**
 * Whether to offer the first-visit setup (printer, filaments, fonts). Only
 * new users get it: someone who has finished or skipped the tour already
 * used Spoolmark before the setup existed, and has their printer and
 * filaments in the panels.
 */
export function shouldOfferSetup(storage: Storage | null = defaultStorage()): boolean {
  try {
    if (!storage) return false
    return storage.getItem(SETUP_SEEN_KEY) !== '1' && storage.getItem(TOUR_SEEN_KEY) !== '1'
  } catch {
    // Without storage it would show on every visit: leave it to the panels.
    return false
  }
}

export function markSetupSeen(storage: Storage | null = defaultStorage()) {
  try {
    storage?.setItem(SETUP_SEEN_KEY, '1')
  } catch {
    // Storage may be unavailable (private mode); nothing to remember.
  }
}
