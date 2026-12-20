import { useSyncExternalStore } from 'react'
import {
  googleFontsAllowed,
  hiddenSlicers,
  subscribePreferences,
  tagReaderEnabled,
  td1sEnabled,
} from '../lib/preferences'
import type { SlicerTarget } from '../types'

/** Whether text stickers may load Google Fonts; follows the Preferences dialog live. */
export function useGoogleFontsAllowed(): boolean {
  return useSyncExternalStore(subscribePreferences, () => googleFontsAllowed(), () => true)
}

/** Slicers hidden from the Printer panel in Preferences. */
export function useHiddenSlicers(): readonly SlicerTarget[] {
  return useSyncExternalStore(subscribePreferences, () => hiddenSlicers(), () => NONE)
}

/** Whether the TD-1S scan buttons show (Preferences › TD-1S scanner). */
export function useTd1sEnabled(): boolean {
  return useSyncExternalStore(subscribePreferences, () => td1sEnabled(), () => false)
}

/** Whether the Scan tag (USB) buttons show (Preferences › NFC tag reader). */
export function useTagReaderEnabled(): boolean {
  return useSyncExternalStore(subscribePreferences, () => tagReaderEnabled(), () => false)
}

const NONE: readonly SlicerTarget[] = []
