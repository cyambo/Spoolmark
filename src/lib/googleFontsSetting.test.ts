import assert from 'node:assert/strict'
import {
  GOOGLE_FONTS_KEY,
  googleFontsAllowed,
  setGoogleFontsAllowed,
  subscribeGoogleFonts,
} from './googleFontsSetting'
import { loadGoogleFont } from './textFonts'

function memoryStorage(init: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(init))
  return {
    get length() {
      return m.size
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  }
}

// Off until the user turns it on.
assert.equal(googleFontsAllowed(memoryStorage()), false)
assert.equal(googleFontsAllowed(null), false)

{
  const s = memoryStorage()
  let calls = 0
  const stop = subscribeGoogleFonts(() => calls++)
  setGoogleFontsAllowed(true, s)
  assert.equal(s.getItem(GOOGLE_FONTS_KEY), '1')
  assert.equal(googleFontsAllowed(s), true)
  setGoogleFontsAllowed(false, s)
  assert.equal(googleFontsAllowed(s), false)
  assert.equal(calls, 2)
  stop()
  setGoogleFontsAllowed(true, s)
  assert.equal(calls, 2)
}

// Nothing is fetched while it is off (Node has no localStorage, so it reads as off).
await assert.rejects(loadGoogleFont('Roboto'), /turned off/)

console.log('googleFontsSetting tests passed')
