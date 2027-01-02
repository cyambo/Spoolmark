/**
 * Filament change estimate: layers of more than one filament cost changes,
 * mixes take turns layer by layer (Orca, Bambu) or print from one slot
 * (Prusa), and spans are cut by layer mid-heights like a slicer.
 */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import type { FilamentMix, Sticker } from '../types'
import {
  clampChangeSeconds,
  defaultChangeSeconds,
  formatDuration,
  estimateFilamentChanges,
  extentAlong,
  paintPrintSpans,
  stickerPrintSpans,
  type PrintSpan,
} from './filamentChanges'
import type { ResolvedStackLayer } from './stickerStack'

function mix(id: string, components: [number, number][]): FilamentMix {
  return {
    id,
    color: '#000000',
    apparentColor: '#000000',
    components: components.map(([filamentIndex, ratio]) => ({ filamentIndex, ratio })),
    isPure: components.length === 1,
  }
}

const black = mix('b', [[1, 1]])
const red = mix('r', [[2, 1]])
const pink = mix('p', [
  [0, 0.5],
  [2, 0.5],
])

const base = { modelRange: [0, 10] as [number, number], objectFilamentIndex: 0, layerHeightMm: 0.2 }

// No stickers: one filament, no changes.
{
  const r = estimateFilamentChanges({ ...base, spans: [], layeredMixes: true })
  assert.equal(r.layers, 50)
  assert.equal(r.changes, 0)
  assert.equal(r.multiFilamentLayers, 0)
}

// A black band from 2 to 4 mm on a white model: 10 layers of two filaments.
// The first takes one change to black, then each layer starts on black and
// changes back to white once: 10 changes, plus one back to white above it.
{
  const spans: PrintSpan[] = [{ zMin: 2, zMax: 4, mix: black }]
  const r = estimateFilamentChanges({ ...base, spans, layeredMixes: true })
  assert.equal(r.multiFilamentLayers, 10)
  assert.equal(r.changes, 10)
}

// A raised sticker on the top face prints above the model alone: one change.
{
  const spans: PrintSpan[] = [{ zMin: 10, zMax: 10.4, mix: black }]
  const r = estimateFilamentChanges({ ...base, spans, layeredMixes: true })
  assert.equal(r.layers, 52)
  assert.equal(r.multiFilamentLayers, 0)
  assert.equal(r.changes, 1)
}

// A span thinner than half a layer between mid-heights prints on no layer.
{
  const spans: PrintSpan[] = [{ zMin: 2.01, zMax: 2.09, mix: black }]
  assert.equal(estimateFilamentChanges({ ...base, spans, layeredMixes: true }).changes, 0)
}

// Three filaments on a layer: two changes each, ending on one the next layer needs.
{
  const spans: PrintSpan[] = [
    { zMin: 2, zMax: 4, mix: black },
    { zMin: 2, zMax: 4, mix: red },
  ]
  const r = estimateFilamentChanges({ ...base, spans, layeredMixes: true })
  assert.equal(r.multiFilamentLayers, 10)
  assert.equal(r.changes, 20)
}

// A 50/50 mix of white and red on Orca alternates: red on every other layer.
// With sub-layers both print on every layer. On Prusa it is one more slot.
{
  const spans: PrintSpan[] = [{ zMin: 2, zMax: 4, mix: pink }]
  const layered = estimateFilamentChanges({ ...base, spans, layeredMixes: true })
  assert.equal(layered.multiFilamentLayers, 5)
  const sub = estimateFilamentChanges({ ...base, spans, layeredMixes: true, sublayers: true })
  assert.equal(sub.multiFilamentLayers, 10)
  const prusa = estimateFilamentChanges({ ...base, spans, layeredMixes: false })
  assert.equal(prusa.multiFilamentLayers, 10)
}

// Extent along a direction.
{
  const g = new THREE.BoxGeometry(2, 4, 6)
  assert.deepEqual(extentAlong(g, [0, 0, 1]), [-3, 3])
  assert.deepEqual(extentAlong(g, [0, 1, 0]), [-2, 2])
}

// Spans from a resolved layer: a cell on a flat top spans its thickness up
// from the surface (On top) or down into it (Flush); on a wall it spans its
// own height.
{
  const hit = (z: number, n: [number, number, number]) => ({
    point: new THREE.Vector3(0, 0, z),
    normal: new THREE.Vector3(...n),
    u: 0,
    v: 0,
    dist: 0,
  })
  const cell = { recipeHex: '#000', compositedHex: '#000', td: 1, thicknessMm: 0.4, alpha: 255, mixIndex: 0, autoMixIndex: 0 }
  const layer = (mode: 'raise' | 'inset') =>
    ({
      sticker: { mode, raiseMm: 0.4, insetMm: 0.6 } as Sticker,
      field: { gridW: 3, gridH: 1, cellW: 1, cellH: 1, hits: [hit(10, [0, 0, 1]), hit(5, [1, 0, 0]), null] },
      mixes: [black],
      cells: [cell, cell, cell],
      lifts: new Float32Array(3),
    }) as unknown as ResolvedStackLayer
  const top = stickerPrintSpans(layer('raise'), [0, 0, 1])
  assert.equal(top.length, 2)
  assert.ok(Math.abs(top[0]!.zMin - 10) < 1e-6 && Math.abs(top[0]!.zMax - 10.4) < 1e-6)
  assert.ok(Math.abs(top[1]!.zMin - 4.5) < 1e-6 && Math.abs(top[1]!.zMax - 5.5) < 1e-6)
  const flush = stickerPrintSpans(layer('inset'), [0, 0, 1])
  assert.ok(Math.abs(flush[0]!.zMin - 9.4) < 1e-6 && Math.abs(flush[0]!.zMax - 10) < 1e-6)
}

// Paint on the model costs changes too: a painted top takes the top layer.
{
  const filaments = [
    { id: 'white', color: '#ffffff' },
    { id: 'red', color: '#ff0000' },
  ]
  const painted = (z: number, up: boolean) => ({
    positions: new Float32Array([0, 0, z, 1, 0, z, 0, 1, z]),
    indices: new Uint32Array(up ? [0, 1, 2] : [0, 2, 1]),
    colors: ['red'],
  })
  const count = (mesh: ReturnType<typeof painted>) =>
    estimateFilamentChanges({
      modelRange: [0, 10],
      spans: paintPrintSpans(mesh, filaments, [0, 0, 1], 0.2),
      objectFilamentIndex: 0,
      layerHeightMm: 0.2,
      layeredMixes: true,
    })
  for (const mesh of [painted(10, true), painted(0, false)]) {
    assert.deepEqual(count(mesh), { changes: 1, layers: 50, multiFilamentLayers: 1 })
  }
}

console.log('filamentChanges tests passed')

// Typical seconds per change for each setup, and how a time reads.
assert.equal(defaultChangeSeconds('tools-4', 4), 20)
assert.equal(defaultChangeSeconds('tools-4', 4, 'snapmaker-u1'), 10)
assert.equal(defaultChangeSeconds('ams-2', 8), 90)
assert.equal(defaultChangeSeconds('ams-lite', 4), 75)
assert.equal(defaultChangeSeconds('mmu3', 5), 80)
assert.equal(defaultChangeSeconds('none', 2), 30)
assert.equal(defaultChangeSeconds('none', 1), 90)
assert.equal(defaultChangeSeconds(null, 1), 90)
assert.equal(clampChangeSeconds(0), 1)
assert.equal(clampChangeSeconds(1e6), 600)
assert.equal(clampChangeSeconds(Number.NaN), 90)
assert.equal(formatDuration(45), '45 s')
assert.equal(formatDuration(59.6), '1 min')
assert.equal(formatDuration(12 * 60), '12 min')
assert.equal(formatDuration(3599), '1 h 00 min')
assert.equal(formatDuration(65 * 60), '1 h 05 min')
console.log('change time: ok')
