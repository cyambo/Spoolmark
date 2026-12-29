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
  estimateFilamentChanges,
  extentAlong,
  formatDuration,
  stickerPrintSpans,
  type PrintSpan,
} from './printTime'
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

// Change times by setup, and clamping.
assert.equal(defaultChangeSeconds('tools-4', 4), 20)
assert.equal(defaultChangeSeconds('tools-4', 4, 'snapmaker-u1'), 10)
assert.equal(defaultChangeSeconds('tools-5', 5, 'prusa-xl-5t'), 20)
assert.equal(defaultChangeSeconds('ams-2', 8), 90)
assert.equal(defaultChangeSeconds('none', 2), 30)
assert.equal(defaultChangeSeconds(null, 1), 90)
assert.equal(clampChangeSeconds(0), 1)
assert.equal(clampChangeSeconds(Number.NaN), 90)
assert.equal(formatDuration(45), '45 s')
assert.equal(formatDuration(12 * 60), '12 min')
assert.equal(formatDuration(65 * 60), '1 h 05 min')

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

console.log('printTime tests passed')
