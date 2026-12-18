import { useSyncExternalStore } from 'react'
import {
  readGoogleFontsAllowed,
  setGoogleFontsAllowed,
  subscribeGoogleFonts,
} from '../lib/googleFontsSetting'

/** Whether Google Fonts may be loaded, and a setter every open form follows. */
export function useGoogleFonts(): [boolean, (on: boolean) => void] {
  const allowed = useSyncExternalStore(subscribeGoogleFonts, readGoogleFontsAllowed, () => false)
  return [allowed, setGoogleFontsAllowed]
}
