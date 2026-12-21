import assert from 'node:assert/strict'
import { markSetupSeen, SETUP_SEEN_KEY } from './setupSeen'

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

// Finishing or skipping the setup is remembered.
{
  const s = memoryStorage()
  assert.equal(s.getItem(SETUP_SEEN_KEY), null)
  markSetupSeen(s)
  assert.equal(s.getItem(SETUP_SEEN_KEY), '1')
}

console.log('setupSeen tests passed')
