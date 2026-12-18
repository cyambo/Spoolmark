import { useSyncExternalStore } from 'react'
import { googleFontsAllowed, subscribePreferences } from '../lib/preferences'

/** Whether text stickers may load Google Fonts; follows the Preferences dialog live. */
export function useGoogleFontsAllowed(): boolean {
  return useSyncExternalStore(subscribePreferences, () => googleFontsAllowed(), () => true)
}
