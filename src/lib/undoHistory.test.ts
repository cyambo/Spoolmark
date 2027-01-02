import assert from 'node:assert/strict'
import type { Sticker } from '../types'
import { HISTORY_LIMIT } from './stickerHistory'
import {
  describeChange,
  hasDistinctEntry,
  joinsLastStep,
  popDistinctEntry,
  pushEntry,
  sameSettings,
  SETTINGS_STEP_MS,
  type HistoryEntry,
  type UndoSettings,
} from './undoHistory'

const sticker = (id: string, patch: Partial<Sticker> = {}): Sticker => ({
  id,
  name: id,
  imageDataUrl: 'data:x',
  position: [0, 0, 0],
  normal: [0, 0, 1],
  rotation: 0,
  width: 20,
  height: 20,
  mode: 'raise',
  raiseMm: 0.4,
  maxColors: 8,
  ...patch,
})

const settings: UndoSettings = {
  filaments: [
    { id: 'w', name: 'White', color: '#FFFFFF', source: 'manual' },
    { id: 'k', name: 'Black', color: '#000000', source: 'manual' },
  ],
  baseFilamentId: 'w',
  slicerTarget: 'orca',
  printerChoice: { orca: 'p1' },
  setupChoice: { p1: 'ams' },
  nozzleMm: 0.4,
  layerHeightMm: 0.2,
  mixSublayers: false,
  printUp: null,
  printSpin: 0,
  paint: [],
}
const entry = (patch: Partial<UndoSettings> = {}, stickers: Sticker[] = [sticker('a')]): HistoryEntry => ({
  stickers,
  settings: { ...settings, ...patch },
});

// Settings compare by value, whatever order edits left object keys in.
{
  const reordered = { ...settings, filaments: settings.filaments.map((f) => Object.fromEntries(Object.entries(f).reverse()) as typeof f) }
  assert.ok(sameSettings(settings, reordered))
  assert.ok(sameSettings(settings, { ...settings, filaments: settings.filaments.map((f) => ({ ...f, td: undefined })) }), 'an unset field is no change')
  assert.ok(!sameSettings(settings, { ...settings, nozzleMm: 0.6 }))
  assert.ok(!sameSettings(settings, { ...settings, printUp: [1, 0, 0] }))
assert.ok(!sameSettings(settings, { ...settings, printSpin: 90 }))
}

// A filament edit and a sticker edit both undo, newest first, and say what changed.
{
  const start = entry()
  const recolored = entry({ filaments: [{ ...settings.filaments[0]!, color: '#EEEEEE' }, settings.filaments[1]!] })
  const moved = entry(recolored.settings, [sticker('a', { position: [5, 0, 0] })])
  let past: HistoryEntry[] = []
  past = pushEntry(past, start)
  past = pushEntry(past, recolored)
  past = pushEntry(past, recolored)
  assert.equal(past.length, 2, 'a repeat of the newest entry is not kept')
  assert.ok(hasDistinctEntry(past, moved))
  const first = popDistinctEntry(past, moved)
  assert.equal(first.entry, recolored)
  assert.equal(describeChange(moved, first.entry!), 'stickers')
  const second = popDistinctEntry(first.rest, recolored)
  assert.equal(second.entry, start)
  assert.equal(describeChange(recolored, start), 'filaments')
  assert.equal(describeChange(start, entry({ setupChoice: { p1: 'lite' }, printerChoice: { orca: 'p2' }, mixSublayers: true })), 'printer, layer height')
  // A checkpoint equal to the current state is skipped.
  assert.equal(popDistinctEntry([start], start).entry, null)
  assert.ok(!hasDistinctEntry([start], start))
}

// The history stays bounded.
{
  let past: HistoryEntry[] = []
  for (let i = 0; i < HISTORY_LIMIT + 10; i++) past = pushEntry(past, entry({}, [sticker(String(i))]))
  assert.equal(past.length, HISTORY_LIMIT)
  assert.equal(past[past.length - 1]!.stickers[0]!.id, String(HISTORY_LIMIT + 9))
}

// Runs of edits to one control are one step; the same click is one step.
{
  assert.equal(joinsLastStep(null, 'a', 0), false)
  assert.ok(joinsLastStep({ key: 'filament:w:color', at: 1000 }, 'filament:w:color', 1500))
  assert.ok(!joinsLastStep({ key: 'filament:w:color', at: 1000 }, 'filament:w:color', 1000 + SETTINGS_STEP_MS + 1))
  assert.ok(!joinsLastStep({ key: 'filament:w:color', at: 1000 }, 'nozzle', 1500), 'another control starts a new step')
  assert.ok(joinsLastStep({ key: 'addFilament:x', at: 1000 }, 'objectFilament', 1005), 'one click, two settings')
}

console.log('undoHistory tests passed')
