/**
 * Preferences the user sets in the Preferences dialog (File › Preferences…),
 * kept in localStorage. They are this browser's choices, not part of a
 * project.
 *
 * Google Fonts: fonts.googleapis.com is the one outside service the app can
 * reach, and Google sees every request, so the user can switch it off
 * entirely. Slicers: the ones the user doesn't use can be hidden from the
 * Printer panel. TD-1S and the NFC tag reader: their scan buttons only show
 * for people who have one, so everyone else isn't offered a device they
 * don't own.
 */

import { SLICER_TARGETS, isSlicerTarget, type SlicerTarget } from '../types'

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

export const HIDDEN_SLICERS_KEY = 'spoolmark-hidden-slicers'

// One array per stored value, so useSyncExternalStore sees a stable snapshot.
let hiddenCache: { raw: string | null; list: readonly SlicerTarget[] } = { raw: null, list: [] }
let hiddenSession: readonly SlicerTarget[] | null = null

/** Slicers hidden from the Printer panel. Never all of them. */
export function hiddenSlicers(storage: Storage | null = safeStorage()): readonly SlicerTarget[] {
  if (hiddenSession) return hiddenSession
  let raw: string | null = null
  try {
    raw = storage?.getItem(HIDDEN_SLICERS_KEY) ?? null
  } catch {
    raw = null
  }
  if (raw === hiddenCache.raw) return hiddenCache.list
  let list: SlicerTarget[] = []
  try {
    const parsed = JSON.parse(raw ?? '[]') as unknown
    if (Array.isArray(parsed)) list = SLICER_TARGETS.filter((t) => parsed.includes(t))
  } catch {
    list = []
  }
  // A broken value that hides every slicer would leave nothing to pick.
  if (list.length >= SLICER_TARGETS.length) list = []
  hiddenCache = { raw, list }
  return list
}

/**
 * Hide exactly these slicers (a restored backup). Unknown names are dropped,
 * and hiding them all is refused, as one at a time.
 */
export function setHiddenSlicers(list: readonly SlicerTarget[], storage: Storage | null = safeStorage()): boolean {
  const next = SLICER_TARGETS.filter((t) => list.includes(t))
  if (next.length >= SLICER_TARGETS.length) return false
  try {
    if (next.length) storage?.setItem(HIDDEN_SLICERS_KEY, JSON.stringify(next))
    else storage?.removeItem(HIDDEN_SLICERS_KEY)
    hiddenSession = storage ? null : next
  } catch {
    hiddenSession = next
  }
  for (const fn of listeners) fn()
  return true
}

/** Show or hide one slicer. Hiding the last one shown is refused. */
export function setSlicerShown(
  target: SlicerTarget,
  shown: boolean,
  storage: Storage | null = safeStorage(),
): boolean {
  if (!isSlicerTarget(target)) return false
  const cur = hiddenSlicers(storage)
  const next = SLICER_TARGETS.filter((t) => (t === target ? !shown : cur.includes(t)))
  if (next.length >= SLICER_TARGETS.length) return false
  try {
    if (next.length) storage?.setItem(HIDDEN_SLICERS_KEY, JSON.stringify(next))
    else storage?.removeItem(HIDDEN_SLICERS_KEY)
    hiddenSession = storage ? null : next
  } catch {
    hiddenSession = next
  }
  for (const fn of listeners) fn()
  return true
}

export const TD1S_KEY = 'spoolmark-td1s'

let td1sSession: boolean | null = null

/**
 * Whether the TD-1S scan buttons show. Off until the user turns it on in the
 * setup or Preferences: most people don't own the scanner.
 */
export function td1sEnabled(storage: Storage | null = safeStorage()): boolean {
  if (td1sSession !== null) return td1sSession
  try {
    return storage?.getItem(TD1S_KEY) === 'on'
  } catch {
    return false
  }
}

export function setTd1sEnabled(enabled: boolean, storage: Storage | null = safeStorage()) {
  try {
    if (enabled) storage?.setItem(TD1S_KEY, 'on')
    else storage?.removeItem(TD1S_KEY)
    td1sSession = storage ? null : enabled
  } catch {
    td1sSession = enabled
  }
  for (const fn of listeners) fn()
}

export const TAG_READER_KEY = 'spoolmark-tag-reader'

let tagReaderSession: boolean | null = null

/**
 * Whether the Scan tag (USB) buttons show, for a PN532 NFC reader. Off until
 * the user turns it on in the setup or Preferences, as the TD-1S is.
 */
export function tagReaderEnabled(storage: Storage | null = safeStorage()): boolean {
  if (tagReaderSession !== null) return tagReaderSession
  try {
    return storage?.getItem(TAG_READER_KEY) === 'on'
  } catch {
    return false
  }
}

export function setTagReaderEnabled(enabled: boolean, storage: Storage | null = safeStorage()) {
  try {
    if (enabled) storage?.setItem(TAG_READER_KEY, 'on')
    else storage?.removeItem(TAG_READER_KEY)
    tagReaderSession = storage ? null : enabled
  } catch {
    tagReaderSession = enabled
  }
  for (const fn of listeners) fn()
}

/** What the user picked: follow the browser/OS setting, or force one (View › Theme). */
export type ThemePreference = 'system' | 'light' | 'dark'

export const THEME_KEY = 'spoolmark.theme'

export function isThemePreference(v: unknown): v is ThemePreference {
  return v === 'system' || v === 'light' || v === 'dark'
}

export function themePreference(storage: Pick<Storage, 'getItem'> | null = safeStorage()): ThemePreference {
  try {
    const v = storage?.getItem(THEME_KEY)
    return isThemePreference(v) ? v : 'system'
  } catch {
    // Storage blocked: fall back to the system setting.
    return 'system'
  }
}
