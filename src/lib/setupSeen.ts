export const SETUP_SEEN_KEY = 'spoolmark.setupSeen'

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function markSetupSeen(storage: Storage | null = defaultStorage()) {
  try {
    storage?.setItem(SETUP_SEEN_KEY, '1')
  } catch {
    // Storage may be unavailable (private mode); nothing to remember.
  }
}
