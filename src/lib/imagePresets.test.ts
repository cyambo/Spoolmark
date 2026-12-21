import assert from 'node:assert/strict'
import { ADJUST_FIELDS } from './imageAdjust'
import {
  BUILT_IN_PRESETS,
  IMAGE_PRESETS_KEY,
  loadImagePresets,
  matchesPreset,
  PRESET_NAME_MAX,
  presetValues,
  removeImagePreset,
  sanitizeImagePresets,
  saveImagePreset,
  storeImagePresets,
} from './imagePresets'

// The built-in looks set only real sliders, inside their ranges, and none is all zeros.
{
  const ids = new Set<string>()
  for (const p of BUILT_IN_PRESETS) {
    assert.ok(!ids.has(p.id), `${p.id} is unique`)
    ids.add(p.id)
    const keys = Object.keys(p.adjust)
    assert.ok(keys.length > 0, `${p.name} changes something`)
    for (const k of keys) {
      const f = ADJUST_FIELDS.find((x) => x.key === k)
      assert.ok(f, `${p.name}: ${k} is a slider`)
      const v = p.adjust[k as keyof typeof p.adjust]!
      assert.ok(v >= f.min && v <= 100 && v !== 0, `${p.name}: ${k} ${v} in range`)
    }
  }
  assert.deepEqual(
    BUILT_IN_PRESETS.slice(0, 4).map((p) => p.name),
    ['Mono', 'Noir', 'Vivid', 'Warm'],
  )
}

// Picking a preset sets every slider: the ones it leaves out go to 0.
{
  const mono = BUILT_IN_PRESETS.find((p) => p.id === 'mono')!
  const v = presetValues(mono)
  assert.equal(v.saturation, -100)
  assert.equal(v.exposure, 0)
  assert.ok(matchesPreset(v, mono))
  assert.ok(!matchesPreset({ ...v, exposure: 5 }, mono), 'fine-tuned is no longer the preset')
}

// Saving: by name, case insensitive; empty names and all-zero sliders aren't saved.
{
  let list = saveImagePreset([], '  Beach  ', { warmth: 20, contrast: 0 })
  assert.equal(list.length, 1)
  assert.equal(list[0]!.name, 'Beach')
  assert.deepEqual(list[0]!.adjust, { warmth: 20 })
  const id = list[0]!.id
  list = saveImagePreset(list, 'beach', { warmth: 30 })
  assert.equal(list.length, 1, 'same name replaces')
  assert.equal(list[0]!.id, id, 'and keeps its id')
  assert.deepEqual(list[0]!.adjust, { warmth: 30 })
  assert.equal(saveImagePreset(list, '   ', { warmth: 10 }), list)
  assert.equal(saveImagePreset(list, 'Flat', {}), list)
  assert.equal(saveImagePreset([], 'x'.repeat(80), { tint: 5 })[0]!.name.length, PRESET_NAME_MAX)
  assert.deepEqual(removeImagePreset(list, id), [])
}

// Storage: round trip, and broken entries are dropped rather than failing.
{
  const store = new Map<string, string>()
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  }
  const list = saveImagePreset([], 'Punchy', { contrast: 30, saturation: 250 })
  storeImagePresets(list, storage)
  const back = loadImagePresets(storage)
  assert.equal(back.length, 1)
  assert.deepEqual(back[0]!.adjust, { contrast: 30, saturation: 100 }, 'values clamp to the slider range')
  storeImagePresets([], storage)
  assert.equal(store.has(IMAGE_PRESETS_KEY), false, 'an empty list leaves no key behind')
  store.set(IMAGE_PRESETS_KEY, '{not json')
  assert.deepEqual(loadImagePresets(storage), [])
  const cleaned = sanitizeImagePresets([
    null,
    { name: '', adjust: { tint: 4 } },
    { name: 'Zero', adjust: { tint: 0 } },
    { id: 'a', name: 'One', adjust: { tint: 4 } },
    { id: 'a', name: 'Two', adjust: { fade: 10 } },
  ])
  assert.deepEqual(cleaned.map((p) => p.name), ['One', 'Two'])
  assert.notEqual(cleaned[1]!.id, 'a', 'a repeated id gets a new one')
  assert.deepEqual(sanitizeImagePresets('nope'), [])
}

console.log('imagePresets tests passed')
