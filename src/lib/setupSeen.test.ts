import assert from 'node:assert/strict'
import { markSetupSeen, SETUP_SEEN_KEY, shouldOfferSetup } from './setupSeen'
import { TOUR_SEEN_KEY } from './tourSeen'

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

// A first visit gets the setup, once.
{
  const s = memoryStorage()
  assert.equal(shouldOfferSetup(s), true)
  markSetupSeen(s)
  assert.equal(s.getItem(SETUP_SEEN_KEY), '1')
  assert.equal(shouldOfferSetup(s), false)
}

// Someone who already took or skipped the tour is a returning user: no setup.
assert.equal(shouldOfferSetup(memoryStorage({ [TOUR_SEEN_KEY]: '1' })), false)

// Without storage it would show on every visit, so it doesn't show at all.
assert.equal(shouldOfferSetup(null), false)

console.log('setupSeen tests passed')
