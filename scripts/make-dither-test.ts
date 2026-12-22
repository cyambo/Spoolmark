/**
 * An experiment, not a Spoolmark feature: the same painting and gradient
 * posterized (as Spoolmark matches them, without Smoothing or Remove specks)
 * and error-diffusion dithered, side by side, on a top face and on a wall.
 * Writes test-prints/dither/. Run with: npx tsx scripts/make-dither-test.ts
 */
import fs from 'node:fs'
import { chromium } from '@playwright/test'
import { unzipSync } from 'fflate'
import * as THREE from 'three'
import {
  apparentOverBase, buildFilamentMixPalette, filamentTd, hexToRgb, linearToSrgb, matchColorHex,
  MIX_CANDIDATE_LIMIT, nearestLabIndex, rgbToOklab, selectMixIndicesForPixels, srgbToLinear,
} from '../src/lib/color'
import { buildBbsProjectSettings, package3mf, type ExportPart } from '../src/lib/export3mf'
import type { Filament, FilamentMix } from '../src/types'

const OUT = 'test-prints/dither'
const CELL = 0.4
const DEPTH = 0.8
/** Keeps neighboring boxes from sharing vertices, far under any slicer's gap closing. */
const EPS = 0.001

const FILAMENTS: Filament[] = (
  [['white', 'White', '#F4F4F0'], ['cyan', 'Cyan', '#00A3E0'], ['magenta', 'Magenta', '#D6007E'],
    ['yellow', 'Yellow', '#F7D117'], ['black', 'Black', '#1A1A1A']] as const
).map(([id, name, color]) => ({ id, name, color, material: 'PLA', source: 'manual' }))
const WHITE = FILAMENTS[0]!
const BLACK_SLOT = 5

type Cells = { w: number; h: number; rgb: Uint8ClampedArray }

/** The painting and a hue gradient fading to white, one pixel per printed cell. */
async function sources(widthMm: number): Promise<Cells[]> {
  const w = Math.round(widthMm / CELL)
  const jpg = fs.readFileSync('test-prints/images/the-harbor.jpg').toString('base64')
  const browser = await chromium.launch()
  const page = await browser.newPage()
  const photo = await page.evaluate(
    async ({ src, w }) => {
      const img = new Image()
      img.src = src
      await img.decode()
      const h = Math.round((w * img.height) / img.width)
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')!
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, w, h)
      return { h, data: [...ctx.getImageData(0, 0, w, h).data] }
    },
    { src: `data:image/jpeg;base64,${jpg}`, w },
  )
  await browser.close()
  const rgb = new Uint8ClampedArray(w * photo.h * 3)
  for (let i = 0; i < w * photo.h; i++) rgb.set(photo.data.slice(i * 4, i * 4 + 3), i * 3)

  const gh = Math.round(w / 5)
  const grad = new Uint8ClampedArray(w * gh * 3)
  const color = new THREE.Color()
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < w; x++) {
      color.setHSL((x / w) * 0.85, 1, 0.5 + (0.4 * y) / gh, THREE.SRGBColorSpace)
      const c = color.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace)
      grad.set([c.r * 255, c.g * 255, c.b * 255], (y * w + x) * 3)
    }
  }
  return [{ w, h: photo.h, rgb }, { w, h: gh, rgb: grad }]
}

/** Nearest of the chosen mixes per cell: what Spoolmark prints. */
function posterize(src: Cells, mixes: FilamentMix[]): number[] {
  const labs = mixes.map((m) => rgbToOklab(hexToRgb(matchColorHex(m))))
  return Array.from({ length: src.w * src.h }, (_, i) =>
    nearestLabIndex(rgbToOklab({ r: src.rgb[i * 3]!, g: src.rgb[i * 3 + 1]!, b: src.rgb[i * 3 + 2]! }), labs),
  )
}

/** Serpentine Floyd-Steinberg over pure filaments, the error carried in linear light. */
function dither(src: Cells): number[] {
  const shown = FILAMENTS.map((f) => hexToRgb(apparentOverBase(f.color, WHITE.color, filamentTd(f), DEPTH)))
  const labs = shown.map(rgbToOklab)
  const linear = shown.map((c) => [srgbToLinear(c.r), srgbToLinear(c.g), srgbToLinear(c.b)])
  const want = new Float64Array(src.w * src.h * 3)
  for (let i = 0; i < want.length; i++) want[i] = srgbToLinear(src.rgb[i]!)
  const out = new Array<number>(src.w * src.h)
  for (let y = 0; y < src.h; y++) {
    const dir = y % 2 ? -1 : 1
    for (let n = 0; n < src.w; n++) {
      const x = dir > 0 ? n : src.w - 1 - n
      const i = y * src.w + x
      // Clamped, so colors out of reach don't pile up error and smear.
      const v = [0, 1, 2].map((k) => Math.min(1, Math.max(0, want[i * 3 + k]!)))
      const pick = nearestLabIndex(
        rgbToOklab({ r: linearToSrgb(v[0]!), g: linearToSrgb(v[1]!), b: linearToSrgb(v[2]!) }),
        labs,
      )
      out[i] = pick
      for (const [dx, dy, share] of [[1, 0, 7], [-1, 1, 3], [0, 1, 5], [1, 1, 1]] as const) {
        const xx = x + dx * dir
        const yy = y + dy
        if (xx < 0 || xx >= src.w || yy >= src.h) continue
        for (let k = 0; k < 3; k++) want[(yy * src.w + xx) * 3 + k] += ((v[k]! - linear[pick]![k]!) * share) / 16
      }
    }
  }
  return out
}

/** A closed box from `min` to `max`, shrunk by EPS. */
function box(min: number[], max: number[]): THREE.BufferGeometry {
  const size = [0, 1, 2].map((k) => max[k]! - min[k]! - 2 * EPS)
  const g = new THREE.BoxGeometry(size[0], size[1], size[2])
  g.translate((min[0]! + max[0]!) / 2, (min[1]! + max[1]!) / 2, (min[2]! + max[2]!) / 2)
  g.deleteAttribute('normal')
  g.deleteAttribute('uv')
  return g
}

function merge(boxes: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const positions: number[] = []
  for (const b of boxes) {
    const flat = b.toNonIndexed()
    positions.push(...flat.getAttribute('position').array)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  return g
}

/** (u across, v down the face) in mm to the model, for a lying plate or a standing wall. */
type Face = (u0: number, v0: number, u1: number, v1: number) => THREE.BufferGeometry

async function build(face: 'top' | 'wall') {
  const colW = face === 'top' ? 40 : 30
  const srcs = await sources(colW)
  const palette = buildFilamentMixPalette(FILAMENTS, MIX_CANDIDATE_LIMIT, { objectFilament: WHITE, thicknessMm: DEPTH })
  // One set of mixes for both pictures, printable in the top face's layers.
  const pixels: number[] = []
  for (const s of srcs) for (let i = 0; i < s.w * s.h; i++) pixels.push(...s.rgb.slice(i * 3, i * 3 + 3), 255)
  const layers = new Array<number>(pixels.length / 4).fill(DEPTH / 0.2)
  const chosen = selectMixIndicesForPixels(pixels, palette, 16, layers).map((i) => palette[i]!)
  const pures = palette.filter((m) => m.isPure)
  const slots = [...pures, ...chosen.filter((m) => !m.isPure)]
  if (pures.some((m, i) => m.components[0]!.filamentIndex !== i)) throw new Error('Pure filaments out of order')

  const margin = 4
  const width = 2 * colW + 3 * margin
  const rows = srcs.map((s) => s.h * CELL)
  const height = 2 * margin + 3 + rows[0]! + 3 + rows[1]!
  const at: Face = face === 'top'
    ? (u0, v0, u1, v1) => box([u0, height - v1, 2 - DEPTH], [u1, height - v0, 2])
    : (u0, v0, u1, v1) => box([u0, 0, 1 + height - v1], [u1, DEPTH, 1 + height - v0])

  const bySlot = new Map<number, THREE.BufferGeometry[]>()
  const add = (slot: number, g: THREE.BufferGeometry) => bySlot.set(slot, [...(bySlot.get(slot) ?? []), g])
  const pictures: { x: number; y: number; w: number; h: number; colors: string[] }[] = []
  for (const [column, method] of [posterize, dither].entries()) {
    const u = margin + column * (colW + margin)
    // One square above the posterized column, two above the dithered one.
    for (let m = 0; m <= column; m++) add(BLACK_SLOT, at(u + m * 3.2, margin, u + m * 3.2 + 2, margin + 2))
    let v = margin + 3
    for (const src of srcs) {
      const picks = method === posterize ? posterize(src, chosen) : dither(src)
      const slotOf = picks.map((p) => (method === posterize ? slots.findIndex((m) => m.id === chosen[p]!.id) : p) + 1)
      for (let y = 0; y < src.h; y++) {
        for (let x = 0; x < src.w; ) {
          const slot = slotOf[y * src.w + x]!
          let end = x + 1
          while (end < src.w && slotOf[y * src.w + end] === slot) end++
          add(slot, at(u + x * CELL, v + y * CELL, u + end * CELL, v + (y + 1) * CELL))
          x = end
        }
      }
      pictures.push({ x: u, y: v, w: src.w, h: src.h, colors: slotOf.map((s) => matchColorHex(slots[s - 1]!)) })
      v += src.h * CELL + 3
    }
  }

  const base = face === 'top'
    ? merge([box([0, 0, 0], [width, height, 2])])
    // A foot keeps the thin wall standing.
    : merge([box([0, -4, 0], [width, 7, 1]), box([0, 0, 1], [width, 3, 1 + height + 1])])
  const name = `dither-${face}`
  const parts: ExportPart[] = [{ name, extruder: 1, geometry: base }]
  for (const [slot, boxes] of [...bySlot].sort((a, b) => a[0] - b[0])) {
    parts.push({ name: `${name}-slot-${slot}`, extruder: slot, geometry: merge(boxes) })
  }
  for (const slicer of ['orca', 'bambu'] as const) {
    const settings = buildBbsProjectSettings(FILAMENTS, slots, slicer)
    const bytes = package3mf({
      objectName: name, parts, slicer,
      extraMetadata: { 'project_settings.config': JSON.stringify(settings, null, 2) },
    })
    unzipSync(bytes)
    fs.writeFileSync(`${OUT}/${name}-${slicer}.3mf`, bytes)
  }
  // A PrusaSlicer copy of the same geometry, only to check that it slices.
  if (process.env.SLICE_CHECK) {
    fs.writeFileSync(`${process.env.SLICE_CHECK}/${name}-prusa.3mf`, package3mf({ objectName: name, parts, slicer: 'prusa' }))
  }
  await preview(`${OUT}/${name}-preview.png`, width, height, pictures)
  console.log(name, `${width.toFixed(1)} x ${height.toFixed(1)} mm`, `${slots.length} slots`, `${parts.length} parts`)
}

/** What Spoolmark's color model predicts. It can't show how the dots really print. */
async function preview(file: string, width: number, height: number, pictures: { x: number; y: number; w: number; h: number; colors: string[] }[]) {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: Math.ceil(width * 10), height: Math.ceil(height * 10) } })
  await page.setContent('<body style="margin:0;background:#f4f4f0"><canvas></canvas></body>')
  await page.evaluate(
    ({ width, height, pictures, cell }) => {
      const canvas = document.querySelector('canvas')!
      canvas.width = width * 10
      canvas.height = height * 10
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#f4f4f0'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      for (const p of pictures) {
        p.colors.forEach((color, i) => {
          ctx.fillStyle = color
          ctx.fillRect((p.x + (i % p.w) * cell) * 10, (p.y + Math.floor(i / p.w) * cell) * 10, cell * 10, cell * 10)
        })
      }
    },
    { width, height, pictures, cell: CELL },
  )
  await page.screenshot({ path: file })
  await browser.close()
}

fs.mkdirSync(OUT, { recursive: true })
await build('top')
await build('wall')
