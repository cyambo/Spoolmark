/**
 * Saved settings: each loader falls back to the default on a missing or
 * damaged value, and filament lists resize within 2–16.
 */
import assert from 'node:assert/strict'

const store = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
}

const {
  clampMaxColors,
  defaultFilaments,
  loadFilaments,
  loadNozzle,
  loadPrinterChoice,
  loadSlicerTarget,
  loadStampGrouping,
  resizeFilaments,
  saveStampGrouping,
  SETTINGS_KEYS,
} = await import('./appSettings')
const { DEFAULT_NOZZLE_MM } = await import('./printCheck')

// Nothing saved: defaults.
assert.equal(loadSlicerTarget(), 'orca')
assert.equal(loadNozzle(), DEFAULT_NOZZLE_MM)
assert.deepEqual(loadPrinterChoice(), {})
assert.equal(loadStampGrouping(), 'ask')
assert.deepEqual(
  loadFilaments().map((f) => f.name),
  ['White', 'Black', 'Red'],
)

// Damaged values: defaults again.
store.set(SETTINGS_KEYS.slicer, 'cura')
store.set(SETTINGS_KEYS.nozzle, '0.33')
store.set(SETTINGS_KEYS.printer, '{not json')
store.set(SETTINGS_KEYS.stampGrouping, 'sometimes')
store.set(SETTINGS_KEYS.filaments, '[{"oops": true}]')
assert.equal(loadSlicerTarget(), 'orca')
assert.equal(loadNozzle(), DEFAULT_NOZZLE_MM)
assert.deepEqual(loadPrinterChoice(), {})
assert.equal(loadStampGrouping(), 'ask')
assert.equal(loadFilaments().length, 3)

// Good values come back.
store.set(SETTINGS_KEYS.slicer, 'prusa')
store.set(SETTINGS_KEYS.nozzle, '0.6')
store.set(SETTINGS_KEYS.printer, JSON.stringify({ bambu: 'x1c', prusa: 7, junk: 'y' }))
saveStampGrouping('merge')
assert.equal(loadSlicerTarget(), 'prusa')
assert.equal(loadNozzle(), 0.6)
assert.deepEqual(loadPrinterChoice(), { bambu: 'x1c' })
assert.equal(loadStampGrouping(), 'merge')
const saved = defaultFilaments()
store.set(SETTINGS_KEYS.filaments, JSON.stringify(saved))
assert.deepEqual(
  loadFilaments().map((f) => f.id),
  saved.map((f) => f.id),
)

// Resizing keeps existing filaments and stays within 2–16.
const four = resizeFilaments(saved, 4)
assert.equal(four.length, 4)
assert.deepEqual(four.slice(0, 3), saved)
assert.equal(four[3]!.name, 'Filament 4')
assert.equal(resizeFilaments(saved, 3), saved, 'same count: same list')
assert.equal(resizeFilaments(saved, 1).length, 2)
assert.equal(resizeFilaments(saved, 40).length, 16)

// Mix colors never drops below the filament count, nor goes past 32.
assert.equal(clampMaxColors(2, 5), 5)
assert.equal(clampMaxColors(12, 5), 12)
assert.equal(clampMaxColors(99, 5), 32)

console.log('appSettings.test.ts: ok')
