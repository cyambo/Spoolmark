import assert from 'node:assert/strict'
import {
  GOOGLE_FONTS_KEY,
  HIDDEN_SLICERS_KEY,
  hiddenSlicers,
  setSlicerShown,
  googleFontsAllowed,
  setGoogleFontsAllowed,
  subscribePreferences,
  TD1S_KEY,
  td1sEnabled,
  TAG_READER_KEY,
  tagReaderEnabled,
  setTagReaderEnabled,
  setTd1sEnabled,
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

// Slicers: all shown by default; hiding keeps the catalog order.
{
  const st = memoryStorage()
  assert.deepEqual(hiddenSlicers(st), [])
  assert.equal(setSlicerShown('prusa', false, st), true)
  assert.equal(setSlicerShown('bambu', false, st), true)
  assert.deepEqual(hiddenSlicers(st), ['bambu', 'prusa'])
  // The same value gives the same array (a stable snapshot for React).
  assert.equal(hiddenSlicers(st), hiddenSlicers(st))
  // The last shown slicer can't be hidden.
  assert.equal(setSlicerShown('snapmaker', false, st), true)
  assert.equal(setSlicerShown('orca', false, st), false)
  assert.deepEqual(hiddenSlicers(st), ['bambu', 'snapmaker', 'prusa'])
  // Showing them again; with none hidden the key goes.
  for (const t of ['bambu', 'snapmaker', 'prusa'] as const) setSlicerShown(t, true, st)
  assert.deepEqual(hiddenSlicers(st), [])
  assert.equal(st.getItem(HIDDEN_SLICERS_KEY), null)
  // Broken or impossible values hide nothing.
  st.setItem(HIDDEN_SLICERS_KEY, '{nope')
  assert.deepEqual(hiddenSlicers(st), [])
  st.setItem(HIDDEN_SLICERS_KEY, JSON.stringify(['orca', 'bambu', 'snapmaker', 'prusa']))
  assert.deepEqual(hiddenSlicers(st), [])
  st.setItem(HIDDEN_SLICERS_KEY, JSON.stringify(['cura', 'bambu']))
  assert.deepEqual(hiddenSlicers(st), ['bambu'])
}

// TD-1S: off by default; turning it on is kept, and off removes the key.
{
  const st = memoryStorage()
  assert.equal(td1sEnabled(st), false)
  let heardTd1 = 0
  const stopTd1 = subscribePreferences(() => heardTd1++)
  setTd1sEnabled(true, st)
  assert.equal(st.getItem(TD1S_KEY), 'on')
  assert.equal(td1sEnabled(st), true)
  assert.equal(heardTd1, 1)
  setTd1sEnabled(false, st)
  assert.equal(st.getItem(TD1S_KEY), null)
  assert.equal(td1sEnabled(st), false)
  stopTd1()
  // A stray value doesn't turn it on.
  st.setItem(TD1S_KEY, 'yes')
  assert.equal(td1sEnabled(st), false)
  // With no storage (blocked), the choice still holds for the visit.
  setTd1sEnabled(true, null)
  assert.equal(td1sEnabled(null), true)
  setTd1sEnabled(false, null)
  assert.equal(td1sEnabled(null), false)
}

// The NFC tag reader: off by default, like the TD-1S, and kept apart from it.
{
  const st = memoryStorage()
  assert.equal(tagReaderEnabled(st), false)
  setTagReaderEnabled(true, st)
  assert.equal(st.getItem(TAG_READER_KEY), 'on')
  assert.equal(tagReaderEnabled(st), true)
  assert.equal(td1sEnabled(st), false)
  setTagReaderEnabled(false, st)
  assert.equal(st.getItem(TAG_READER_KEY), null)
  assert.equal(tagReaderEnabled(st), false)
  setTagReaderEnabled(true, null)
  assert.equal(tagReaderEnabled(null), true)
  setTagReaderEnabled(false, null)
}

console.log('preferences: ok')
