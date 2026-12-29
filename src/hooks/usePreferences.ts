import { useSyncExternalStore } from 'react'
import {
  googleFontsAllowed,
  hiddenSlicers,
  subscribePreferences,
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

const NONE: readonly SlicerTarget[] = []
