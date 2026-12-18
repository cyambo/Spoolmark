import assert from 'node:assert/strict'
import {
  GOOGLE_FONTS_KEY,
  googleFontsAllowed,
  setGoogleFontsAllowed,
  subscribePreferences,
} from './preferences'

function memoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, String(v)),
  }
}

const storage = memoryStorage()

// On by default, so text stickers keep the Google Fonts option.
assert.equal(googleFontsAllowed(storage), true)

// Turning it off is kept, and listeners hear about it.
let heard = 0
const stop = subscribePreferences(() => heard++)
setGoogleFontsAllowed(false, storage)
assert.equal(storage.getItem(GOOGLE_FONTS_KEY), 'off')
assert.equal(googleFontsAllowed(storage), false)
assert.equal(heard, 1)

// Turning it back on removes the key (the default needs no entry).
setGoogleFontsAllowed(true, storage)
assert.equal(storage.getItem(GOOGLE_FONTS_KEY), null)
assert.equal(googleFontsAllowed(storage), true)
assert.equal(heard, 2)
stop()
setGoogleFontsAllowed(false, storage)
assert.equal(heard, 2)

// A stray value doesn't turn it off.
storage.setItem(GOOGLE_FONTS_KEY, 'maybe')
assert.equal(googleFontsAllowed(storage), true)

// With no storage (blocked), the choice still holds for the visit.
setGoogleFontsAllowed(false, null)
assert.equal(googleFontsAllowed(null), false)
setGoogleFontsAllowed(true, null)
assert.equal(googleFontsAllowed(null), true)

console.log('preferences: ok')
