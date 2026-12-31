/**
 * Layer-limited mixes: a mix gives each filament a share of the layers, so a
 * thin shell on a flat top can only print coarse ratios, while the same
 * shell on a wall (or turned on its side by the print orientation) spans
 * enough layers for fine ones.
 *
 * Node has no canvas: a small stand-in decodes registered images.
 */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { buildFilamentMixPalette, selectMixIndicesForPixels } from './color'
import {
  blendLayersAt,
  mixPrintableInLayers,
  mixPrintKey,
  mixPrintSettingsFor,
  UNLIMITED_LAYERS,
  type MixPrintSettings,
} from './mixLayers'
import { fieldCellCenters, resolveFilamentStack } from './stickerStack'
import { colourPreview } from './colourPreview'
import type { Filament, Sticker } from '../types'

type Pixels = { width: number; height: number; data: Uint8ClampedArray }

// --- Minimal canvas stand-in: images are registered by data URL. ---
const registry = new Map<string, Pixels>()
let nextImage = 1

function registerImage(px: Pixels): string {
  const url = `data:image/x-venn;${nextImage++}`
  registry.set(url, px)
  return url
}

class FakeImage {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  px: Pixels | null = null
  get width() {
    return this.px?.width ?? 0
  }
  get height() {
    return this.px?.height ?? 0
  }
  get naturalWidth() {
    return this.width
  }
  get naturalHeight() {
    return this.height
  }
  set src(url: string) {
    this.px = registry.get(url) ?? null
    queueMicrotask(() => (this.px ? this.onload?.() : this.onerror?.()))
  }
}

function fakeCanvas() {
  const canvas = {
    width: 0,
    height: 0,
    buf: null as Uint8ClampedArray | null,
    getContext() {
      const pixels = () => (canvas.buf ??= new Uint8ClampedArray(canvas.width * canvas.height * 4))
      return {
        drawImage(img: FakeImage) {
          pixels().set(img.px!.data)
        },
        getImageData(_x: number, _y: number, w: number, h: number) {
          return { width: w, height: h, data: new Uint8ClampedArray(pixels().subarray(0, w * h * 4)) }
        },
      }
    },
  }
  return canvas
}

const g = globalThis as Record<string, unknown>
g.Image ??= FakeImage
g.document ??= {
  createElement: (tag: string) => {
    if (tag !== 'canvas') throw new Error(`no ${tag} in tests`)
    return fakeCanvas()
  },
}

// --- Layer arithmetic ---

const flat: MixPrintSettings = { up: [0, 0, 1], layerHeightMm: 0.2, sublayers: false }
const top = { x: 0, y: 0, z: 1 }
const wall = { x: 1, y: 0, z: 0 }

function testBlendLayers() {
  assert.equal(blendLayersAt(0.4, top, flat), 2, '0.4 mm on a flat top at 0.2 mm: 2 layers')
  assert.equal(blendLayersAt(0.4, top, { ...flat, sublayers: true }), 4, 'sub-layers double it')
  assert.equal(blendLayersAt(0.8, top, flat), 4, 'a thicker shell has more layers')
  assert.equal(blendLayersAt(0.4, wall, flat), UNLIMITED_LAYERS, 'a wall spans many layers')
  const slope = { x: Math.sin(Math.PI / 3), y: 0, z: Math.cos(Math.PI / 3) }
  assert.equal(blendLayersAt(0.4, slope, flat), 4, 'a 60° slope is twice as deep vertically')
  assert.equal(blendLayersAt(0.4, top, null), UNLIMITED_LAYERS, 'no settings: no limit')
  const sideways = { ...flat, up: [1, 0, 0] as [number, number, number] }
  assert.equal(blendLayersAt(0.4, top, sideways), UNLIMITED_LAYERS, 'turned on its side, the top is a wall')
  assert.equal(blendLayersAt(0.4, wall, sideways), 2, '…and the wall a top')
  console.log('ok - blend layers follow thickness, slope, sub-layers and print orientation')
}

function testPrintable() {
  const mix = (...r: number[]) => r.map((ratio) => ({ ratio }))
  assert.ok(mixPrintableInLayers(mix(1), 1), 'a pure filament always prints')
  assert.ok(mixPrintableInLayers(mix(0.5, 0.5), 2))
  assert.ok(!mixPrintableInLayers(mix(0.5, 0.5), 1), 'a mix needs a layer per filament')
  assert.ok(!mixPrintableInLayers(mix(0.75, 0.25), 2), '75/25 in 2 layers prints 50/50')
  assert.ok(mixPrintableInLayers(mix(0.75, 0.25), 3), '75/25 in 3 layers is close enough (67/33)')
  assert.ok(!mixPrintableInLayers(mix(0.625, 0.375), 2))
  assert.ok(!mixPrintableInLayers(mix(1 / 3, 1 / 3, 1 / 3), 2))
  assert.ok(mixPrintableInLayers(mix(1 / 3, 1 / 3, 1 / 3), 3))
  assert.ok(!mixPrintableInLayers(mix(0.875, 0.125), 4))
  assert.ok(mixPrintableInLayers(mix(0.875, 0.125), UNLIMITED_LAYERS))
  console.log('ok - mixes print only where the layers can share out their ratios')
}

function testSettings() {
  const base = { printUp: null, layerHeightMm: 0.2, sublayers: false }
  assert.equal(mixPrintSettingsFor({ ...base, slicerTarget: 'prusa' }), null, 'Prusa prints mixes as solid slots')
  const orca = mixPrintSettingsFor({ ...base, slicerTarget: 'orca' })
  assert.deepEqual(orca, { up: [0, 0, 1], layerHeightMm: 0.2, sublayers: false, cadence: 'turns' })
  assert.equal(mixPrintSettingsFor({ ...base, slicerTarget: 'snapmaker' })!.cadence, 'bed')
  assert.equal(mixPrintSettingsFor({ ...base, slicerTarget: 'bambu', layerHeightMm: 5 })!.layerHeightMm, 0.6)
  assert.equal(
    mixPrintSettingsFor({ ...base, slicerTarget: 'snapmaker', sublayers: true })!.sublayers,
    false,
    'Snapmaker Orca gives each mix filament whole layers',
  )
  assert.equal(mixPrintSettingsFor({ ...base, slicerTarget: 'orca', sublayers: true })!.sublayers, true)
  const keys = new Set([
    mixPrintKey(null),
    mixPrintKey(orca),
    mixPrintKey({ ...orca!, layerHeightMm: 0.12 }),
    mixPrintKey({ ...orca!, sublayers: true }),
    mixPrintKey({ ...orca!, up: [1, 0, 0] }),
  ])
  assert.equal(keys.size, 5, 'every setting changes the cache key')
  console.log('ok - settings: none for Prusa, clamped, and all in the cache key')
}

// --- Mix choice and the stack ---

const red: Filament = { id: 'red', name: 'Red', color: '#D0202A', td: 3, source: 'manual' }
const white: Filament = { id: 'white', name: 'White', color: '#F4F4F0', td: 3, source: 'manual' }
const blue: Filament = { id: 'blue', name: 'Blue', color: '#1D4FB8', td: 3, source: 'manual' }
const filaments = [white, red, blue]

/** A left-to-right gradient red → white → blue: every blend ratio is wanted somewhere. */
function gradient(w = 96, h = 24): Pixels {
  const data = new Uint8ClampedArray(w * h * 4)
  const a = [0xd0, 0x20, 0x2a]
  const m = [0xf4, 0xf4, 0xf0]
  const b = [0x1d, 0x4f, 0xb8]
  for (let x = 0; x < w; x++) {
    const t = x / (w - 1)
    const [p, q, s] = t < 0.5 ? [a, m, t * 2] : [m, b, t * 2 - 1]
    for (let y = 0; y < h; y++) {
      const o = (y * w + x) * 4
      for (let c = 0; c < 3; c++) data[o + c] = Math.round(p[c]! + (q[c]! - p[c]!) * s)
      data[o + 3] = 255
    }
  }
  return { width: w, height: h, data }
}
const gradientUrl = registerImage(gradient())

function testSelection() {
  const palette = buildFilamentMixPalette(filaments, 40, { objectFilament: white, thicknessMm: 0.4 })
  const px = gradient(48, 4).data
  const two = new Uint8Array(px.length / 4).fill(2)
  const free = selectMixIndicesForPixels(px, palette, 10)
  const limited = selectMixIndicesForPixels(px, palette, 10, two)
  assert.ok(
    free.some((i) => !mixPrintableInLayers(palette[i]!.components, 2)),
    'without a limit the gradient picks fine mixes',
  )
  for (const i of limited) {
    assert.ok(mixPrintableInLayers(palette[i]!.components, 2), `slot ${palette[i]!.id} prints in 2 layers`)
  }
  console.log('ok - with 2 layers everywhere, no slot goes to a mix 2 layers cannot print')
}

/** A box with its top at z = 10, and a gradient sticker on the top. */
function scene() {
  const geometry = new THREE.BoxGeometry(60, 60, 20, 6, 6, 2)
  geometry.computeVertexNormals()
  const sticker: Sticker = {
    id: 'g',
    name: 'Gradient',
    imageDataUrl: gradientUrl,
    position: [0, 0, 10],
    normal: [0, 0, 1],
    rotation: 0,
    width: 40,
    height: 10,
    mode: 'raise',
    raiseMm: 0.4,
    maxColors: 10,
    wrapDeg: 95,
  }
  return { geometry, sticker }
}

async function mixesUsed(print: MixPrintSettings | null) {
  const { geometry, sticker } = scene()
  const [layer] = await resolveFilamentStack({
    baseGeometry: geometry,
    stickers: [sticker],
    filaments,
    objectFilament: white,
    print,
  })
  const used = new Set<number>()
  for (const cell of layer!.cells) if (cell) used.add(cell.mixIndex)
  assert.ok(used.size > 0, 'the sticker prints')
  return [...used].map((i) => layer!.mixes[i]!)
}

async function testStack() {
  const free = await mixesUsed(null)
  assert.ok(
    free.some((m) => !mixPrintableInLayers(m.components, 2)),
    'without a limit the flat top uses fine mixes',
  )
  const limited = await mixesUsed(flat)
  for (const m of limited) {
    assert.ok(mixPrintableInLayers(m.components, 2), `${m.id} prints in a 0.4 mm shell at 0.2 mm`)
  }
  assert.ok(limited.some((m) => !m.isPure), 'it still uses the 50/50 mixes')
  const sideways = await mixesUsed({ ...flat, up: [1, 0, 0] })
  assert.ok(
    sideways.some((m) => !mixPrintableInLayers(m.components, 2)),
    'turned on its side the top is a wall: fine mixes again',
  )
  console.log('ok - the stack matches only mixes each cell can print, by print orientation')
}

/**
 * Over a cylinder the layer count changes from cell to cell, so Remove specks
 * must not hand a flatter cell the fine mix its steeper neighbor prints.
 */
async function testSpecksKeepToPrintableMixes() {
  const geometry = new THREE.CylinderGeometry(8, 8, 60, 96, 30)
  geometry.computeVertexNormals()
  const sticker: Sticker = { ...scene().sticker, position: [0, 0, 8], width: 17.6, height: 12.8, speckMm2: 1 }
  const print = { ...flat, layerHeightMm: 0.15 }
  const [layer] = await resolveFilamentStack({
    baseGeometry: geometry,
    stickers: [sticker],
    filaments,
    objectFilament: white,
    print,
  })
  const centers = fieldCellCenters(layer!.field)
  const counts = new Set<number>()
  let bad = 0
  layer!.cells.forEach((cell, i) => {
    if (!cell) return
    const layers = blendLayersAt(0.4, centers[i]!.n, print)
    counts.add(layers)
    if (!mixPrintableInLayers(layer!.mixes[cell.mixIndex]!.components, layers)) bad++
  })
  assert.ok(counts.size > 1, 'the surface has cells with different layer counts')
  assert.equal(bad, 0, `${bad} cells got a mix their layers cannot print`)
  console.log('ok - Remove specks gives no cell a mix its layers cannot print')
}

/** Choose colors' preview: one layer count for every cell. */
async function testPreview() {
  const preview = (layers?: number) =>
    colourPreview({
      image: gradient(),
      filaments,
      objectFilament: white,
      thicknessMm: 0.4,
      widthMm: 40,
      heightMm: 10,
      cellMm: 0.4,
      nozzleMm: 0.4,
      settings: { maxColors: 16, smoothing: 0, speckMm2: 0 },
      layers,
    })
  const free = await preview()
  const two = await preview(2)
  // Pure white, red and blue (white is the object: it prints nothing) plus
  // the three 50/50s: at most 5 colors print.
  assert.ok(two.colours <= 5, `2 layers: ${two.colours} colors`)
  assert.ok(free.colours > two.colours, `no limit: ${free.colours} colors`)
  assert.equal((await preview(UNLIMITED_LAYERS)).colours, free.colours, 'enough layers: no limit')
  console.log('ok - the Choose colors preview keeps to the mixes its layers can print')
}

testBlendLayers()
testPrintable()
testSettings()
testSelection()
await testStack()
await testSpecksKeepToPrintableMixes()
await testPreview()
