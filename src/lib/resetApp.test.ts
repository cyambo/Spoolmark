import assert from 'node:assert/strict'
import { clearSpoolmarkStorage } from './resetApp'

function memoryStorage(init: Record<string, string>): Storage {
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

{
  const s = memoryStorage({
    'spoolmark-filaments': '[]',
    'spoolmark.theme': 'dark',
    'other-app': 'keep',
  })
  assert.equal(clearSpoolmarkStorage(s), 2)
  assert.equal(s.length, 1)
  assert.equal(s.getItem('other-app'), 'keep')
}

console.log('resetApp tests passed')
