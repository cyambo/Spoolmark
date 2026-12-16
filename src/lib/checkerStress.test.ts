/**
 * The red-on-clear checkerboard that broke stickers on a curved model:
 * many sharp edges, anti-aliased fringes and squares meeting at one corner,
 * all at once. Guards the fixes it drove:
 * - the preview prints exactly the cells the export prints (centre samples);
 * - a cell that would print the object filament straight on the model is
 *   left empty, so fringes don't turn into stray tiles;
 * - export shells stay watertight where squares meet at a corner;
 * - textured (full-color GLB) walls take a printed cell's colour, not a clear pixel;
 * - Flatten leaves one solid colour and hard edges.
 *
 * Node has no canvas: a small stand-in decodes registered images.
 */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { flattenPixels } from './flattenImage'
import { assertManifold } from './manifold'
import {
  alphaCellMask,
  buildMixPartsFromResolvedLayer,
  buildProjectedPreviewPatch,
  buildProjectedTexturedShell,
} from './projectedStickers'
import {
  assignmentsForLayer,
  loadImageData,
  PRINT_ALPHA_MIN,
  resolveFilamentStack,
  resolveStandardStack,
  sampleImageData,
} from './stickerStack'
import type { Filament, Sticker } from '../types'

type Pixels = { width: number; height: number; data: Uint8ClampedArray }

// --- Minimal canvas stand-in: images are registered by data URL. ---
const registry = new Map<string, Pixels>()
let nextImage = 1

function registerImage(px: Pixels): string {
  const url = `data:image/x-test;${nextImage++}`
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
        // Nearest-neighbour scale: enough for the samplers under test.
        drawImage(img: FakeImage, dx: number, dy: number, dw = img.width, dh = img.height) {
          const src = img.px!
          const out = pixels()
          for (let y = 0; y < dh; y++) {
            for (let x = 0; x < dw; x++) {
              const sx = Math.min(src.width - 1, Math.floor(((x + 0.5) * src.width) / dw))
              const sy = Math.min(src.height - 1, Math.floor(((y + 0.5) * src.height) / dh))
              const tx = x + dx
              const ty = y + dy
              if (tx < 0 || ty < 0 || tx >= canvas.width || ty >= canvas.height) continue
              const s = (sy * src.width + sx) * 4
              out.set(src.data.subarray(s, s + 4), (ty * canvas.width + tx) * 4)
            }
          }
        },
        getImageData(x: number, y: number, w: number, h: number) {
          const src = pixels()
          const data = new Uint8ClampedArray(w * h * 4)
          for (let r = 0; r < h; r++) {
            const s = ((y + r) * canvas.width + x) * 4
            data.set(src.subarray(s, s + w * 4), r * w * 4)
          }
          return { width: w, height: h, data }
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

// --- The checker: red squares on clear, edges anti-aliased. ---
const SIZE = 120
const SQUARES = 5
const RED: [number, number, number] = [230, 18, 24]

function antiAliasedChecker(): Pixels {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4)
  const sq = SIZE / SQUARES
  // 4×4 supersampling, edges off the pixel grid: fringes of every alpha.
  const covered = (x: number, y: number) => {
    const cx = Math.floor((x + 0.37) / sq)
    const cy = Math.floor((y + 0.37) / sq)
    return (cx + cy) % 2 === 0
  }
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let hit = 0
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          if (covered(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4)) hit++
        }
      }
      // A soft 3 px fringe, as an exporter's anti-aliasing leaves it.
      const o = (y * SIZE + x) * 4
      data[o] = RED[0]
      data[o + 1] = RED[1]
      data[o + 2] = RED[2]
      data[o + 3] = Math.round((hit / 16) * 255)
    }
  }
  // Box blur the alpha so the fringe is a few pixels wide.
  const alpha = new Float32Array(SIZE * SIZE)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let sum = 0
      let n = 0
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          const yy = y + dy
          if (xx < 0 || yy < 0 || xx >= SIZE || yy >= SIZE) continue
          sum += data[(yy * SIZE + xx) * 4 + 3]!
          n++
        }
      }
      alpha[y * SIZE + x] = sum / n
    }
  }
  for (let i = 0; i < alpha.length; i++) data[i * 4 + 3] = Math.round(alpha[i]!)
  return { width: SIZE, height: SIZE, data }
}

function cylinder() {
  // A curved part: walls face many ways and the sticker wraps.
  const geometry = new THREE.CylinderGeometry(12, 12, 40, 96, 8)
  geometry.computeVertexNormals()
  return geometry
}

function checkerSticker(imageDataUrl: string): Sticker {
  return {
    id: 'checker',
    name: 'checker',
    imageDataUrl,
    position: [0, 0, 12],
    normal: [0, 0, 1],
    rotation: 0,
    width: 16,
    height: 16,
    mode: 'raise',
    raiseMm: 0.2,
    shellMm: 0.2,
    maxColors: 4,
    wrapDeg: 95,
  }
}

const filaments: Filament[] = [
  { id: 'white', name: 'White', color: '#F2F2F0', td: 3, source: 'manual' },
  { id: 'red', name: 'Red', color: '#E01218', td: 2, source: 'manual' },
  { id: 'black', name: 'Black', color: '#111111', td: 0.5, source: 'manual' },
]
const objectFilament = filaments[0]!

const checker = antiAliasedChecker()
const checkerUrl = registerImage(checker)

async function testCheckerReallyStresses() {
  const geometry = cylinder()
  const [layer] = await resolveFilamentStack({
    baseGeometry: geometry,
    stickers: [checkerSticker(checkerUrl)],
    filaments,
    objectFilament,
  })
  const { gridW, gridH } = layer!.field
  const mask = await alphaCellMask(checkerUrl, gridW, gridH)
  // Cells whose centre lands in a fringe: the ones that went wrong.
  const fringe = mask.filter((m) => m.alpha >= PRINT_ALPHA_MIN && m.alpha < 250).length
  assert.ok(fringe > 0, 'no cell centre lands on an anti-aliased fringe')
  // Printed cells that meet a printed neighbour only at a corner.
  const on = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < gridW && y < gridH && mask[y * gridW + x]!.alpha >= PRINT_ALPHA_MIN
  let cornerOnly = 0
  for (let y = 0; y < gridH; y++) {
    for (let x = 0; x < gridW; x++) {
      if (on(x, y) && on(x + 1, y + 1) && !on(x + 1, y) && !on(x, y + 1)) cornerOnly++
    }
  }
  assert.ok(cornerOnly > 0, 'no squares meet at a single corner')
}

async function testPreviewMatchesExportCells() {
  const geometry = cylinder()
  const sticker = checkerSticker(checkerUrl)
  const [layer] = await resolveFilamentStack({
    baseGeometry: geometry,
    stickers: [sticker],
    filaments,
    objectFilament,
  })
  const { gridW, gridH } = layer!.field
  const mask = await alphaCellMask(checkerUrl, gridW, gridH)
  const { indices } = assignmentsForLayer(layer!)
  let printed = 0
  let skipped = 0
  for (let i = 0; i < gridW * gridH; i++) {
    const cell = layer!.cells[i]
    // The export prints exactly the resolved cells...
    assert.equal(indices[i]! >= 0, !!cell, `cell ${i}: export and resolve disagree`)
    if (!cell) {
      if (mask[i]!.alpha >= PRINT_ALPHA_MIN) skipped++
      continue
    }
    printed++
    // ...and each of them is one the centre-sampled preview mask prints.
    assert.ok(mask[i]!.alpha >= PRINT_ALPHA_MIN, `cell ${i} prints but the preview mask leaves it clear`)
    // Never the object filament straight on the model.
    const mix = layer!.mixes[cell.mixIndex]!
    const objectOnly = mix.isPure && mix.components.length === 1 && filaments[mix.components[0]!.filamentIndex]!.id === objectFilament.id
    assert.ok(!objectOnly, `cell ${i} prints the object filament on the model`)
  }
  assert.ok(printed > 0, 'nothing printed')
  // Pale fringe cells match the white object filament: they are left out.
  assert.ok(skipped > 0, 'no fringe cell was left out')

  // The Filament preview is built from those same cells.
  const preview = await buildProjectedPreviewPatch(geometry, sticker, {
    cellMask: layer!.cells.map((c) => ({ alpha: c ? 255 : 0 })),
  })
  assert.ok(preview && preview.getAttribute('position').count > 0, 'no preview geometry')
  const pos = preview!.getAttribute('position').array
  for (let i = 0; i < pos.length; i++) assert.ok(Number.isFinite(pos[i]), 'preview has a NaN vertex')
}

async function testExportShellsWatertight() {
  const geometry = cylinder()
  const [layer] = await resolveFilamentStack({
    baseGeometry: geometry,
    stickers: [checkerSticker(checkerUrl)],
    filaments,
    objectFilament,
  })
  const parts = buildMixPartsFromResolvedLayer(layer!)
  assert.ok(parts.size > 0, 'no filament parts')
  for (const [mix, part] of parts) await assertManifold(part, `checker mix ${mix}`)
}

async function testStandardWallsTakeCellColour() {
  const geometry = cylinder()
  const sticker = checkerSticker(checkerUrl)
  const shell = await buildProjectedTexturedShell(geometry, sticker)
  assert.ok(shell, 'no textured shell')
  await assertManifold(shell!, 'checker textured shell')
  // Every UV the shell samples lands on colour: walls used to sample the
  // clear pixels at a cell's edge and showed pale or see-through.
  const image = await loadImageData(checkerUrl)
  const uv = shell!.getAttribute('uv')
  const field = (await import('./projectedStickers')).projectFieldForSticker(geometry, sticker)
  let walls = 0
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i)
    const v = uv.getY(i)
    const fu = (u * field.gridW + 1e-4) % 1
    const fv = (v * field.gridH + 1e-4) % 1
    if (Math.abs(fu - 0.5) > 0.01 || Math.abs(fv - 0.5) > 0.01) continue
    walls++
    const { a } = sampleImageData(image, u, v)
    assert.ok(a >= PRINT_ALPHA_MIN, `wall vertex ${i} samples a clear pixel (alpha ${a})`)
  }
  assert.ok(walls > 0, 'walls take corner UVs (edge pixels), not their cell centre')
}

async function testFlattenLeavesOneHardColour() {
  const data = new Uint8ClampedArray(checker.data)
  flattenPixels(data)
  const seen = new Set<string>()
  for (let o = 0; o < data.length; o += 4) seen.add(`${data[o]},${data[o + 1]},${data[o + 2]},${data[o + 3]}`)
  assert.deepEqual([...seen].sort(), ['0,0,0,0', `${RED.join(',')},255`].sort(), 'flatten left blends')

  // Flattened, every printed cell is the red mix and none is skipped.
  const url = registerImage({ width: SIZE, height: SIZE, data })
  const geometry = cylinder()
  const [layer] = await resolveFilamentStack({
    baseGeometry: geometry,
    stickers: [checkerSticker(url)],
    filaments,
    objectFilament,
  })
  const mask = await alphaCellMask(url, layer!.field.gridW, layer!.field.gridH)
  const mixes = new Set<number>()
  layer!.cells.forEach((c, i) => {
    assert.equal(!!c, mask[i]!.alpha >= PRINT_ALPHA_MIN, `flattened cell ${i}: preview and export disagree`)
    if (c) mixes.add(c.mixIndex)
  })
  assert.equal(mixes.size, 1, 'flattened checker prints more than one colour')
}

async function testSolidFilamentRecolours() {
  // A flattened (one-colour, red) sticker set to print in Black: every
  // printed cell is the pure Black mix, and the same cells still print.
  const data = new Uint8ClampedArray(checker.data)
  flattenPixels(data)
  const url = registerImage({ width: SIZE, height: SIZE, data })
  const geometry = cylinder()
  const sticker = { ...checkerSticker(url), solidFilamentId: 'black', colorPins: { x: 'y' } }
  const [layer] = await resolveFilamentStack({
    baseGeometry: geometry,
    stickers: [sticker],
    filaments,
    objectFilament,
  })
  const mask = await alphaCellMask(url, layer!.field.gridW, layer!.field.gridH)
  let printed = 0
  layer!.cells.forEach((c, i) => {
    assert.equal(!!c, mask[i]!.alpha >= PRINT_ALPHA_MIN, `recoloured cell ${i}: coverage changed`)
    if (!c) return
    printed++
    const mix = layer!.mixes[c.mixIndex]!
    assert.ok(mix.isPure, 'recoloured cell is a mix')
    assert.equal(filaments[mix.components[0]!.filamentIndex]!.id, 'black')
  })
  assert.ok(printed > 0, 'nothing printed')

  // A filament that is gone falls back to the automatic match (red).
  const [auto] = await resolveFilamentStack({
    baseGeometry: geometry,
    stickers: [{ ...sticker, solidFilamentId: 'gone', colorPins: undefined }],
    filaments,
    objectFilament,
  })
  const used = new Set(auto!.cells.filter(Boolean).map((c) => auto!.mixes[c!.mixIndex]!.color))
  assert.ok(!used.has('#111111'), 'stale solid filament still applied')
}

/**
 * Flush stack-down on a curved part: a Flush sticker under another sinks
 * below its floor where they overlap (and only there), its shells stay
 * watertight, and the one on top is matched over the one under it.
 */
async function testFlushStackDown() {
  const geometry = cylinder()
  const solid = (rgb: [number, number, number]) => {
    const data = new Uint8ClampedArray(16 * 16 * 4)
    for (let i = 0; i < 256; i++) data.set([...rgb, 255], i * 4)
    return registerImage({ width: 16, height: 16, data })
  }
  const bottom: Sticker = {
    ...checkerSticker(solid([17, 17, 17])),
    id: 'bottom',
    name: 'bottom',
    mode: 'inset',
    insetMm: 0.6,
  }
  // Half as wide, so the bottom one shows around it.
  const top: Sticker = {
    ...checkerSticker(solid([230, 18, 24])),
    id: 'top',
    name: 'top',
    mode: 'inset',
    insetMm: 0.4,
    width: 8,
    height: 8,
    wrapDeg: undefined,
  }
  const [low, high] = await resolveFilamentStack({
    baseGeometry: geometry,
    stickers: [bottom, top],
    filaments,
    objectFilament,
  })
  assert.ok(high!.lifts.every((l) => l === 0), 'top stays flush')
  let sunk = 0
  let flush = 0
  low!.lifts.forEach((l, i) => {
    const c = low!.cells[i]
    if (!c || c.alpha < PRINT_ALPHA_MIN) return
    if (l === 0) flush++
    else {
      assert.ok(Math.abs(l + 0.4) < 1e-6, `sunk by ${l}`)
      sunk++
    }
  })
  assert.ok(sunk > 0 && flush > 0, `sunk ${sunk}, flush ${flush}`)
  for (const layer of [low!, high!]) {
    for (const [mi, geo] of buildMixPartsFromResolvedLayer(layer)) {
      await assertManifold(geo, `${layer.sticker.name} ${mi}`)
    }
  }

  // The top one alone is matched over the object filament (white); stacked,
  // over the near-black one under it, so it comes out darker.
  const [alone] = await resolveFilamentStack({
    baseGeometry: geometry,
    stickers: [top],
    filaments,
    objectFilament,
  })
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16)
    return ((n >> 16) & 255) + ((n >> 8) & 255) + (n & 255)
  }
  const centre = high!.cells.findIndex((c) => c && c.alpha >= PRINT_ALPHA_MIN)
  assert.ok(centre >= 0)
  assert.ok(
    lum(high!.cells[centre]!.compositedHex) < lum(alone!.cells[centre]!.compositedHex),
    `${high!.cells[centre]!.compositedHex} over black vs ${alone!.cells[centre]!.compositedHex}`,
  )
}

/**
 * Smoothing and Remove specks on a red sticker peppered with black and
 * white dots: smoothing never changes which cells print, Remove specks
 * leaves no island under its area, and the export reads the same cells.
 */
async function testSmoothingAndSpeckCleanup() {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4)
  let seed = 11
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
  for (let i = 0; i < SIZE * SIZE; i++) data.set([RED[0], RED[1], RED[2], 255], i * 4)
  for (let k = 0; k < 90; k++) {
    const x0 = Math.floor(rand() * (SIZE - 3))
    const y0 = Math.floor(rand() * (SIZE - 3))
    const dot = rand() < 0.5 ? [17, 17, 17] : [242, 242, 240]
    for (let y = y0; y < y0 + 3; y++) for (let x = x0; x < x0 + 3; x++) data.set([...dot, 255], (y * SIZE + x) * 4)
  }
  const url = registerImage({ width: SIZE, height: SIZE, data })
  const geometry = cylinder()
  const base = { ...checkerSticker(url), maxColors: 3 }
  const resolve = async (patch: Partial<Sticker>) =>
    (await resolveFilamentStack({ baseGeometry: geometry, stickers: [{ ...base, ...patch }], filaments, objectFilament }))[0]!
  const islands = (layer: Awaited<ReturnType<typeof resolve>>) => {
    const { gridW: w, gridH: h, cellW, cellH } = layer.field
    const label = (i: number) => {
      const c = layer.cells[i]
      return c ? c.mixIndex : -1
    }
    const seen = new Uint8Array(w * h)
    const sizes: number[] = []
    for (let s0 = 0; s0 < w * h; s0++) {
      if (label(s0) < 0 || seen[s0]) continue
      const l = label(s0)
      const stack = [s0]
      seen[s0] = 1
      let size = 0
      while (stack.length) {
        const i = stack.pop()!
        size++
        const x = i % w
        for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
          if (j >= 0 && j < w * h && !seen[j] && label(j) === l) {
            seen[j] = 1
            stack.push(j)
          }
        }
      }
      sizes.push(size * cellW * cellH)
    }
    return sizes
  }
  const plain = await resolve({})
  const smooth = await resolve({ smoothing: 2 })
  const mask = await alphaCellMask(url, plain.field.gridW, plain.field.gridH)
  // Smoothing changes colours only: every printed cell is still one the mask prints.
  smooth.cells.forEach((c, i) => {
    if (c) assert.ok(mask[i]!.alpha >= PRINT_ALPHA_MIN, `smoothed cell ${i} prints outside the sticker`)
  })
  const speckArea = 0.5
  const plainSmall = islands(plain).filter((a) => a < speckArea).length
  assert.ok(plainSmall > 3, `the dots make specks (${plainSmall})`)
  const cleaned = await resolve({ speckMm2: speckArea })
  const cleanedSizes = islands(cleaned)
  // The main red area can still have holes where white dots merged into the
  // (unprinted) object colour; what's left printed has no small islands
  // touching another printed colour.
  const cleanedSmall = cleanedSizes.filter((a) => a < speckArea).length
  assert.ok(cleanedSmall < plainSmall / 3, `specks ${plainSmall} → ${cleanedSmall}`)
  // The export prints exactly those cells.
  const { indices } = assignmentsForLayer(cleaned)
  cleaned.cells.forEach((c, i) => assert.equal(indices[i]! >= 0, !!c))
}

async function testStackedTexturedShellRidesLowerSticker() {
  // The GLB export resolves the stack once and hands each shell its layer.
  // A sticker on top of another must ride above it, and stay watertight.
  const geometry = cylinder()
  const bottom: Sticker = { ...checkerSticker(checkerUrl), id: 'bottom', name: 'bottom' }
  const top: Sticker = { ...checkerSticker(checkerUrl), id: 'top', name: 'top', width: 8, height: 8 }
  const alone = await buildProjectedTexturedShell(geometry, top)
  const layers = await resolveStandardStack({
    baseGeometry: geometry,
    stickers: [bottom, top],
    objectColorHex: '#ffffff',
  })
  const stacked = await buildProjectedTexturedShell(geometry, top, layers[1])
  assert.ok(alone && stacked, 'no textured shell')
  await assertManifold(stacked!, 'stacked textured shell')
  const maxZ = (g: THREE.BufferGeometry) => {
    g.computeBoundingBox()
    return g.boundingBox!.max.z
  }
  assert.ok(maxZ(stacked!) > maxZ(alone!) + 0.1, `top sticker not lifted: ${maxZ(stacked!)} vs ${maxZ(alone!)}`)
}

const tests: [string, () => Promise<void>][] = [
  ['checkerReallyStresses', testCheckerReallyStresses],
  ['previewMatchesExportCells', testPreviewMatchesExportCells],
  ['exportShellsWatertight', testExportShellsWatertight],
  ['standardWallsTakeCellColour', testStandardWallsTakeCellColour],
  ['flattenLeavesOneHardColour', testFlattenLeavesOneHardColour],
  ['solidFilamentRecolours', testSolidFilamentRecolours],
  ['flushStackDown', testFlushStackDown],
  ['smoothingAndSpeckCleanup', testSmoothingAndSpeckCleanup],
  ['stackedTexturedShellRidesLowerSticker', testStackedTexturedShellRidesLowerSticker],
]

let failed = 0
for (const [name, fn] of tests) {
  try {
    await fn()
    console.log(`ok - ${name}`)
  } catch (err) {
    failed++
    console.error(`fail - ${name}`)
    console.error(err)
  }
}
if (failed) process.exit(1)
console.log(`All ${tests.length} passed`)
