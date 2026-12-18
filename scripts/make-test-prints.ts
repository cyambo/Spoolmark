/**
 * Builds the test-print projects in test-prints/: ready-to-open .spoolmark
 * files (model, stickers and filaments) for checking a printer, its
 * filaments and Spoolmark's matching on real prints. See test-prints/README.md
 * for what each one tests.
 *
 *   npm run test-prints
 *
 * Models are built here with three.js (Benchy comes from public/fixtures),
 * sticker images are drawn here pixel by pixel, and each project is packed
 * with the app's own packProject, so the files open as if saved by the app.
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import * as THREE from 'three'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import { packProject } from '../src/lib/projectArchive'
import { PROJECT_VERSION, type SpoolmarkProject } from '../src/lib/projectFile'
import { defaultStickerFields } from '../src/lib/stickerDefaults'
import type { Filament, Sticker } from '../src/types'

const OUT = 'test-prints'
const NOZZLE_MM = 0.4

// --- Filaments: a CMY set over white, the usual full-colour setup ---

const FILAMENTS: Filament[] = [
  { id: 'white', name: 'White', color: '#F4F4F0', material: 'PLA', source: 'manual' },
  { id: 'cyan', name: 'Cyan', color: '#00A3E0', material: 'PLA', source: 'manual' },
  { id: 'magenta', name: 'Magenta', color: '#D6007E', material: 'PLA', source: 'manual' },
  { id: 'yellow', name: 'Yellow', color: '#F7D117', material: 'PLA', source: 'manual' },
]

/** The same set plus Black, for pictures: CMY over white cannot reach a painting's darks. */
const FILAMENTS_WITH_BLACK: Filament[] = [
  ...FILAMENTS,
  { id: 'black', name: 'Black', color: '#1A1A1A', material: 'PLA', source: 'manual' },
]

// --- PNG images ---

type Rgba = [number, number, number, number]

class Img {
  readonly data: Uint8ClampedArray
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.data = new Uint8ClampedArray(w * h * 4)
  }
  /** Paint (x, y) with colour c at coverage a (0…1), over what is there. */
  blend(x: number, y: number, c: Rgba, a = 1) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return
    const o = (y * this.w + x) * 4
    const sa = (c[3] / 255) * a
    const da = this.data[o + 3]! / 255
    const out = sa + da * (1 - sa)
    for (let k = 0; k < 3; k++) {
      this.data[o + k] = out > 0 ? (c[k]! * sa + this.data[o + k]! * da * (1 - sa)) / out : 0
    }
    this.data[o + 3] = out * 255
  }
  rect(x: number, y: number, w: number, h: number, c: Rgba) {
    for (let j = Math.max(0, Math.floor(y)); j < Math.min(this.h, Math.ceil(y + h)); j++) {
      for (let i = Math.max(0, Math.floor(x)); i < Math.min(this.w, Math.ceil(x + w)); i++) {
        // Coverage of the pixel by the rectangle, so edges off the pixel grid stay exact.
        const cx = Math.min(i + 1, x + w) - Math.max(i, x)
        const cy = Math.min(j + 1, y + h) - Math.max(j, y)
        this.blend(i, j, c, Math.max(0, cx) * Math.max(0, cy))
      }
    }
  }
  circle(cx: number, cy: number, r: number, c: Rgba) {
    for (let j = Math.floor(cy - r - 1); j <= Math.ceil(cy + r + 1); j++) {
      for (let i = Math.floor(cx - r - 1); i <= Math.ceil(cx + r + 1); i++) {
        const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cy)
        this.blend(i, j, c, Math.max(0, Math.min(1, r - d + 0.5)))
      }
    }
  }
  /** Each pixel from f(u, v), u and v in 0…1 across the image. */
  paint(f: (u: number, v: number) => Rgba | null) {
    for (let j = 0; j < this.h; j++) {
      for (let i = 0; i < this.w; i++) {
        const c = f((i + 0.5) / this.w, (j + 0.5) / this.h)
        if (c) this.blend(i, j, c)
      }
    }
  }
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function pngBytes(img: Img): Uint8Array {
  const raw = Buffer.alloc((img.w * 4 + 1) * img.h)
  for (let y = 0; y < img.h; y++) {
    raw[y * (img.w * 4 + 1)] = 0
    Buffer.from(img.data.buffer, y * img.w * 4, img.w * 4).copy(raw, y * (img.w * 4 + 1) + 1)
  }
  const chunk = (type: string, body: Buffer) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(body.length, 0)
    head.write(type, 4, 'ascii')
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0)
    return Buffer.concat([head, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(img.w, 0)
  ihdr.writeUInt32BE(img.h, 4)
  ihdr.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const pngUrl = (img: Img) => `data:image/png;base64,${Buffer.from(pngBytes(img)).toString('base64')}`

/** HSV (h in degrees) to RGB 0…255. */
function hsv(h: number, s: number, v: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h / 60) % 6
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))))
  }
  return [f(5), f(3), f(1)]
}

const WHITE: Rgba = [255, 255, 255, 255]
const BLACK: Rgba = [20, 20, 20, 255]
const hex = (h: string, a = 255): Rgba => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
  a,
]

/** Pixels per mm for drawn images: fine enough for 0.2 mm features. */
const PX = 10

/** 12 hues × 4 tints toward white, as square swatches with clear gaps between. */
function swatchImage(cols = 12, rows = 4, cellMm = 7.5, gapMm = 1): Img {
  const img = new Img(cols * cellMm * PX, rows * cellMm * PX)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const [R, G, B] = hsv((c * 360) / cols, 1, 1)
      const t = r / rows // 0 = full colour, then lighter
      const mix = (x: number) => Math.round(x + (255 - x) * t)
      img.rect(
        (c * cellMm + gapMm / 2) * PX,
        (r * cellMm + gapMm / 2) * PX,
        (cellMm - gapMm) * PX,
        (cellMm - gapMm) * PX,
        [mix(R), mix(G), mix(B), 255],
      )
    }
  }
  return img
}

/** A smooth hue band, with the full colours across and a tint row under it. */
function hueBandImage(wMm: number, hMm: number): Img {
  const img = new Img(wMm * PX, hMm * PX)
  img.paint((u, v) => {
    const [R, G, B] = hsv(u * 360, 1, 1)
    const t = v < 0.5 ? 0 : 0.5
    const m = (x: number) => Math.round(x + (255 - x) * t)
    return [m(R), m(G), m(B), 255]
  })
  return img
}

/** Bars, gaps and dots of set widths (mm), left to right, for what the nozzle resolves. */
const LADDER_MM = [0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1.0, 1.2, 1.6, 2.0]
function detailLadderImage(): { img: Img; wMm: number; hMm: number } {
  // Each column holds three bars a width apart (5 widths) or a ring, plus margins.
  const cols = LADDER_MM.map((mm) => Math.max(6, 5 * mm + 2))
  const wMm = Math.ceil(cols.reduce((a, b) => a + b, 0) + 2)
  const hMm = 44
  const img = new Img(wMm * PX, hMm * PX)
  let x0 = 1
  LADDER_MM.forEach((mm, i) => {
    const colMm = cols[i]!
    const left = x0 + (colMm - 5 * mm) / 2
    // Row 1: three bars of this width, a width apart.
    for (let k = 0; k < 3; k++) img.rect((left + k * 2 * mm) * PX, 1 * PX, mm * PX, 11 * PX, BLACK)
    // Row 2: three gaps of this width cut into a solid block.
    img.rect((x0 + 0.5) * PX, 14 * PX, (colMm - 1) * PX, 11 * PX, BLACK)
    for (let k = 0; k < 3; k++) {
      const gx = (left + k * 2 * mm) * PX
      for (let j = 15 * PX; j < 24 * PX; j++) {
        for (let p = Math.round(gx); p < Math.round(gx + mm * PX); p++) img.data[(j * img.w + p) * 4 + 3] = 0
      }
    }
    // Row 3: a dot of this diameter. Row 4: a ring of this line width.
    const cx = (x0 + colMm / 2) * PX
    img.circle(cx, 30 * PX, (mm / 2) * PX, BLACK)
    const R = (1.6 + mm / 2) * PX
    for (let j = 34 * PX; j < 44 * PX; j++) {
      for (let p = Math.floor(x0 * PX); p < (x0 + colMm) * PX; p++) {
        const d = Math.hypot(p + 0.5 - cx, j + 0.5 - 38.5 * PX)
        img.blend(p, j, BLACK, Math.max(0, Math.min(1, (mm * PX) / 2 - Math.abs(d - R) + 0.5)))
      }
    }
    x0 += colMm
  })
  return { img, wMm, hMm }
}

/** A filled square with a round hole and a cross: edges in every direction. */
function badgeImage(sizeMm: number, colour: Rgba): Img {
  const n = sizeMm * PX
  const img = new Img(n, n)
  img.rect(0, 0, n, n, colour)
  const hole = new Img(n, n)
  hole.circle(n / 2, n / 2, n * 0.28, WHITE)
  for (let o = 0; o < n * n * 4; o += 4) img.data[o + 3] = Math.max(0, img.data[o + 3]! - hole.data[o + 3]!)
  img.rect(n / 2 - n * 0.05, n * 0.3, n * 0.1, n * 0.4, colour)
  img.rect(n * 0.3, n / 2 - n * 0.05, n * 0.4, n * 0.1, colour)
  return img
}

/**
 * A band for wrapping: colour stripes with a slit cut every 10 mm (longer
 * every 50 mm), and pointed ends whose tips face each other across the seam.
 * Cut out rather than drawn, so the object filament shows through whatever
 * the filaments are.
 */
function wrapBandImage(wMm: number, hMm: number): Img {
  const img = new Img(Math.round(wMm * PX), hMm * PX)
  const bands = [hex('#00A3E0'), hex('#D6007E'), hex('#F7D117')]
  bands.forEach((c, i) => img.rect(0, (i * hMm * PX) / 3, img.w, (hMm * PX) / 3, c))
  const clear = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < img.w && y < img.h) img.data[(y * img.w + x) * 4 + 3] = 0
  }
  for (let mm = 10; mm < wMm - 5; mm += 10) {
    const len = hMm * PX * (mm % 50 ? 0.4 : 0.7)
    for (let y = 0; y < len; y++) for (let x = mm * PX - 3; x < mm * PX + 3; x++) clear(x, y)
  }
  // Pointed ends: cut the corners away over the last 4 mm.
  const tip = 4 * PX
  for (let y = 0; y < img.h; y++) {
    const d = Math.abs(y + 0.5 - img.h / 2) / (img.h / 2)
    for (let x = 0; x < d * tip; x++) {
      clear(x, y)
      clear(img.w - 1 - x, y)
    }
  }
  return img
}

function circleImage(dMm: number): Img {
  const n = dMm * PX
  const img = new Img(n, n)
  img.circle(n / 2, n / 2, n / 2 - 1, WHITE)
  return img
}

/**
 * A 5 × 7 block font, enough for the legibility rows: each glyph is 7 rows of
 * 5 bits, top row first. Drawn as squares so stroke width is exactly 1/7 of
 * the cap height, whatever the font a browser would pick.
 */
const GLYPHS: Record<string, string[]> = {
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
}

/** A line of block text, capHeightMm tall, in one colour on a clear ground. */
function textImage(text: string, capHeightMm: number, colour: Rgba): { img: Img; wMm: number } {
  const modulePx = Math.max(1, Math.round((capHeightMm / 7) * PX * 2)) / 2
  const cols = text.length * 6 - 1
  const img = new Img(Math.ceil(cols * modulePx), Math.ceil(7 * modulePx))
  ;[...text].forEach((ch, i) => {
    const g = GLYPHS[ch]
    if (!g) throw new Error(`No glyph for ${ch}`)
    g.forEach((row, r) => {
      for (let c = 0; c < 5; c++) {
        if (row[c] === '1') img.rect((i * 6 + c) * modulePx, r * modulePx, modulePx, modulePx, colour)
      }
    })
  })
  return { img, wMm: img.w / PX }
}

/** Grid lines every stepMm: squares that should stay square on the surface. */
function gridImage(wMm: number, hMm: number, stepMm: number, lineMm = 0.8): Img {
  const img = new Img(wMm * PX, hMm * PX)
  const colours = [hex('#00A3E0'), hex('#D6007E')]
  for (let x = 0; x <= wMm + 1e-6; x += stepMm) {
    img.rect(Math.min(x, wMm - lineMm) * PX, 0, lineMm * PX, img.h, colours[0]!)
  }
  for (let y = 0; y <= hMm + 1e-6; y += stepMm) {
    img.rect(0, Math.min(y, hMm - lineMm) * PX, img.w, lineMm * PX, colours[1]!)
  }
  return img
}

/** The three filaments over the two-filament 50/50 mixes, 6 mm squares: pure colours and mixes to compare. */
function filamentMixImage(): Img {
  const [c, m, y] = ['#00A3E0', '#D6007E', '#F7D117'].map((h) => hex(h))
  const avg = (a: Rgba, b: Rgba): Rgba => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, 255]
  const cells = [c!, m!, y!, avg(m!, y!), avg(c!, y!), avg(c!, m!)]
  const cell = 6
  const img = new Img(3 * cell * PX, 2 * cell * PX)
  cells.forEach((col, i) => img.rect((i % 3) * cell * PX + 5, Math.floor(i / 3) * cell * PX + 5, cell * PX - 10, cell * PX - 10, col))
  return img
}

/** Small deterministic random numbers, so rebuilding gives the same files. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A hue gradient with photo-like grain and stray specks, for Smoothing and Remove specks. */
function noisyGradientImage(wMm: number, hMm: number): Img {
  const img = new Img(wMm * PX, hMm * PX)
  const rand = rng(7)
  img.paint((u, v) => {
    const [R, G, B] = hsv(200 + u * 140, 0.85, 0.95 - v * 0.25)
    const n = (rand() - 0.5) * 70
    return [R + n, G + n, B + n, 255]
  })
  // Specks about 0.3–0.6 mm across: the size Remove specks is for.
  for (let k = 0; k < 120; k++) {
    const c: Rgba = rand() < 0.5 ? hex('#F7D117') : BLACK
    img.circle(rand() * img.w, rand() * img.h, (0.15 + rand() * 0.15) * PX, c)
  }
  return img
}

// --- Models ---

function stlUrl(geometry: THREE.BufferGeometry): string {
  const view = new STLExporter().parse(new THREE.Mesh(geometry), { binary: true }) as DataView
  return `data:model/stl;base64,${Buffer.from(view.buffer, view.byteOffset, view.byteLength).toString('base64')}`
}

/** A box standing on z = 0, centred on x and y. */
function box(w: number, d: number, h: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, d, h).translate(0, 0, h / 2)
}

/** An upright cylinder (axis z) standing on z = 0. */
function cylinder(r: number, h: number): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(r, r, h, 160, 1).rotateX(Math.PI / 2).translate(0, 0, h / 2)
}

/**
 * A solid dome (half sphere) standing on z = 0: a quarter circle turned
 * round the z axis, closed by its flat base.
 */
function dome(r: number): THREE.BufferGeometry {
  const steps = 64
  const profile = [new THREE.Vector2(0, 0)]
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * (Math.PI / 2)
    profile.push(new THREE.Vector2(Math.max(1e-4, r * Math.cos(a)), r * Math.sin(a)))
  }
  profile[profile.length - 1]!.x = 0
  const g = new THREE.LatheGeometry(profile, 160).rotateX(Math.PI / 2)
  return outward(g)
}

/** Flip the winding if the mesh is inside out (negative signed volume). */
function outward(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g
  const p = geo.getAttribute('position')
  let vol = 0
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i)
    b.fromBufferAttribute(p, i + 1)
    c.fromBufferAttribute(p, i + 2)
    vol += a.dot(b.clone().cross(c)) / 6
  }
  if (vol < 0) {
    for (let i = 0; i < p.count; i += 3) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
      p.setXYZ(i, p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1))
      p.setXYZ(i + 1, x, y, z)
    }
  }
  geo.deleteAttribute('normal')
  geo.computeVertexNormals()
  return geo
}

const fixtureUrl = (file: string) =>
  `data:model/stl;base64,${fs.readFileSync(path.join('public/fixtures', file)).toString('base64')}`

// --- Stickers and projects ---

let nextId = 1
function sticker(
  name: string,
  imageDataUrl: string,
  at: { position: [number, number, number]; normal: [number, number, number] },
  size: [number, number],
  patch: Partial<Sticker> = {},
): Sticker {
  const base = defaultStickerFields(imageDataUrl, name, FILAMENTS.length, NOZZLE_MM)
  return {
    ...base,
    id: `sticker-${nextId++}`,
    position: at.position,
    normal: at.normal,
    width: size[0],
    height: size[1],
    ...patch,
  }
}

/** Thickness: On top height and colour shell move together, as in the app. */
const thick = (mm: number): Partial<Sticker> => ({ raiseMm: mm, shellMm: mm })
const top = (x: number, y: number, z: number) => ({
  position: [x, y, z] as [number, number, number],
  normal: [0, 0, 1] as [number, number, number],
})

function project(
  modelName: string,
  modelDataUrl: string,
  stickers: Sticker[],
  printUp: [number, number, number] | null = null,
  filaments: Filament[] = FILAMENTS,
): SpoolmarkProject {
  return {
    version: PROJECT_VERSION,
    slicerTarget: 'orca',
    baseFilamentId: 'white',
    filaments,
    stickers,
    modelName,
    modelDataUrl,
    printUp,
    layerHeightMm: 0.2,
    mixSublayers: false,
  }
}

// --- Pictures: real artworks on a plaque, a cylinder and a dome ---

/**
 * One picture as three prints: flat on a plaque, wrapped round a cylinder
 * (curved one way) and on the side of a dome (curved both ways, so Wrap
 * has to bend it). The image is in test-prints/images/; see the README for
 * where each comes from.
 */
function picturePrints(
  first: number,
  slug: string,
  short: string,
  name: string,
  aspect: number,
  filaments: Filament[],
): { file: string; build: () => SpoolmarkProject }[] {
  const url = () => `data:image/jpeg;base64,${fs.readFileSync(path.join(OUT, `images/${slug}.jpg`)).toString('base64')}`
  const num = (k: number) => String(first + k).padStart(2, '0')
  // 1.2 mm is 6 layers: enough for the finer mixes a picture needs.
  const look: Partial<Sticker> = { ...thick(1.2), maxColors: 16 }
  const wrapped: Partial<Sticker> = { ...look, mapping: 'wrap', rotation: Math.PI / 2 }
  return [
    {
      file: `${num(0)}-${slug}`,
      build: () => {
        const w = 120
        return project(
          `${slug}.stl`,
          stlUrl(box(130, Math.ceil(w / aspect + 10), 2)),
          [sticker(name, url(), top(0, 0, 2), [w, w / aspect], look)],
          null,
          filaments,
        )
      },
    },
    {
      file: `${num(1)}-${slug}-cylinder`,
      build: () => {
        // A 50 mm cylinder is 157 mm round, so the 100 mm picture wraps a
        // bit under two thirds of the way round, upright.
        const w = 100
        return project(
          `${short}-cylinder.stl`,
          stlUrl(cylinder(25, 70)),
          [sticker(name, url(), { position: [25, 0, 35], normal: [1, 0, 0] }, [w, w / aspect], wrapped)],
          null,
          filaments,
        )
      },
    },
    {
      file: `${num(2)}-${slug}-dome`,
      build: () => {
        const r = 30
        // 40° up keeps the picture's lower edge clear of the base.
        const e = (40 * Math.PI) / 180
        const n: [number, number, number] = [Math.cos(e), 0, Math.sin(e)]
        const w = 45
        return project(
          `${short}-dome.stl`,
          stlUrl(dome(r)),
          [sticker(name, url(), { position: n.map((v) => v * r) as [number, number, number], normal: n }, [w, w / aspect], wrapped)],
          null,
          filaments,
        )
      },
    },
  ]
}


const prints: { file: string; build: () => SpoolmarkProject }[] = [
  {
    file: '01-colour-swatches',
    build: () => {
      const url = pngUrl(swatchImage())
      return project('colour-swatches.stl', stlUrl(box(100, 80, 2)), [
        // 10 colours each keeps both within 16 slots (4 filaments + mixes).
        sticker('Swatches 0.4 mm', url, top(0, 18, 2), [90, 30], { ...thick(0.4), maxColors: 10 }),
        sticker('Swatches 1.2 mm', url, top(0, -18, 2), [90, 30], { ...thick(1.2), maxColors: 10 }),
      ])
    },
  },
  {
    file: '02-detail-ladder',
    build: () => {
      const { img, wMm, hMm } = detailLadderImage()
      return project('detail-ladder.stl', stlUrl(box(wMm + 10, hMm + 10, 2)), [
        sticker('Detail ladder', pngUrl(img), top(0, 0, 2), [wMm, hMm], {
          ...thick(0.6),
          solidFilamentId: 'magenta',
          // Every feature as drawn: no speck removal, cells finer than the thinnest bar.
          speckMm2: 0,
          cellMm: 0.1,
        }),
      ])
    },
  },
  {
    file: '03-thickness-ladder',
    build: () => {
      const url = pngUrl(hueBandImage(60, 8))
      const steps = [0.2, 0.4, 0.6, 0.8, 1.2]
      return project(
        'thickness-ladder.stl',
        stlUrl(box(70, 62, 2)),
        steps.map((mm, i) =>
          sticker(`Hue band ${mm} mm`, url, top(0, 24 - i * 12, 2), [60, 8], { ...thick(mm), maxColors: 8 }),
        ),
      )
    },
  },
  {
    file: '04-flush-and-chamfer',
    build: () => {
      const cyan = pngUrl(badgeImage(14, hex('#00A3E0')))
      const magenta = pngUrl(badgeImage(14, hex('#D6007E')))
      const depths = [0.4, 0.8, 1.2, 2.0]
      const chamfers = [0, 0.4, 0.8, 1.2]
      return project('flush-and-chamfer.stl', stlUrl(box(90, 50, 5)), [
        ...depths.map((mm, i) =>
          sticker(`Flush ${mm} mm`, cyan, top(-31.5 + i * 21, 12, 5), [14, 14], {
            mode: 'inset',
            insetMm: mm,
            solidFilamentId: 'cyan',
          }),
        ),
        ...chamfers.map((mm, i) =>
          sticker(`Chamfer ${mm} mm`, magenta, top(-31.5 + i * 21, -12, 5), [14, 14], {
            ...thick(1.2),
            chamferMm: mm,
            solidFilamentId: 'magenta',
          }),
        ),
      ])
    },
  },
  {
    file: '05-cylinder-wrap',
    build: () => {
      // A 40 mm cylinder is 125.7 mm round: a 120 mm band leaves a 5.7 mm gap.
      const band = 120
      return project('cylinder-wrap.stl', stlUrl(cylinder(20, 50)), [
        sticker('Band 120 mm', pngUrl(wrapBandImage(band, 18)), { position: [20, 0, 25], normal: [1, 0, 0] }, [band, 18], {
          ...thick(0.6),
          mapping: 'wrap',
          rotation: Math.PI / 2,
          maxColors: 8,
        }),
      ])
    },
  },
  {
    file: '06-walls-vs-top',
    build: () => {
      const url = pngUrl(hueBandImage(24, 12))
      const s = 30
      return project('walls-vs-top.stl', stlUrl(box(s, s, s)), [
        sticker('Top', url, top(0, 0, s), [24, 12], { ...thick(0.4), maxColors: 10 }),
        sticker('Wall +X', url, { position: [s / 2, 0, s / 2], normal: [1, 0, 0] }, [24, 12], {
          ...thick(0.4),
          maxColors: 10,
          rotation: Math.PI / 2,
        }),
        sticker('Wall -Y', url, { position: [0, -s / 2, s / 2], normal: [0, -1, 0] }, [24, 12], {
          ...thick(0.4),
          maxColors: 10,
          rotation: Math.PI / 2,
        }),
      ])
    },
  },
  {
    file: '07-overlap-stack',
    build: () => {
      const url = pngUrl(circleImage(30))
      const at = (deg: number) => {
        const a = (deg * Math.PI) / 180
        return top(Math.cos(a) * 9, Math.sin(a) * 9, 2)
      }
      const circle = (name: string, deg: number, filament: string) =>
        sticker(name, url, at(deg), [30, 30], { ...thick(0.2), solidFilamentId: filament })
      return project('overlap-stack.stl', stlUrl(box(70, 70, 2)), [
        circle('Cyan circle', 90, 'cyan'),
        circle('Magenta circle', 210, 'magenta'),
        circle('Yellow circle', 330, 'yellow'),
      ])
    },
  },
  {
    file: '08-benchy',
    build: () => {
      const n = new THREE.Vector3(-0.1, -0.93, -0.35).normalize()
      return project('benchy.stl', fixtureUrl('benchy.stl'), [
        // On the cabin roof, clear of the chimney's base (x below about -1).
        sticker('Roof swatches', pngUrl(swatchImage(3, 3, 3.5, 0.9)), top(5.5, 0, 39.3), [10.5, 10.5], {
          ...thick(0.4),
          mapping: 'wrap',
          maxColors: 16,
        }),
        sticker(
          'Hull band',
          pngUrl(wrapBandImage(20, 6)),
          // Mid-hull, where the side is flattest.
          { position: [-5, -13.62, 10], normal: [n.x, n.y, n.z] },
          [20, 6],
          { ...thick(0.4), mapping: 'wrap', rotation: Math.PI / 2, maxColors: 8 },
        ),
      ])
    },
  },
  {
    file: '09-text-legibility',
    build: () => {
      const heights = [2, 3, 4, 5, 6, 8]
      const stickers: Sticker[] = []
      // On top (magenta) in the upper half, Flush (cyan) in the lower half, smallest in the middle.
      const rows = (mode: 'raise' | 'inset', colour: Rgba, filament: string, sign: number) => {
        let y = sign * 3
        for (const h of heights) {
          const { img, wMm } = textImage(`${h} SPOOLMARK`, h, colour)
          y += sign * (h / 2)
          const patch: Partial<Sticker> =
            mode === 'raise'
              ? { ...thick(0.6), solidFilamentId: filament, speckMm2: 0 }
              : { mode: 'inset', insetMm: 0.6, solidFilamentId: filament, speckMm2: 0 }
          stickers.push(
            sticker(`${mode === 'raise' ? 'On top' : 'Flush'} ${h} mm`, pngUrl(img), top(0, y, 3), [wMm, h], patch),
          )
          y += sign * (h / 2 + 2)
        }
      }
      rows('raise', hex('#D6007E'), 'magenta', 1)
      rows('inset', hex('#00A3E0'), 'cyan', -1)
      return project('text-legibility.stl', stlUrl(box(85, 108, 3)), stickers)
    },
  },
  {
    file: '10-dome-project-vs-wrap',
    build: () => {
      const r = 25
      const ring = (deg: number, elev: number) => {
        const a = (deg * Math.PI) / 180
        const e = (elev * Math.PI) / 180
        const n: [number, number, number] = [Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)]
        return { position: n.map((v) => v * r) as [number, number, number], normal: n }
      }
      return project('dome.stl', stlUrl(dome(r)), [
        // Straight down from above, wider than the angle limit lets through:
        // squares stretch toward the edge, and the grid stops where the dome
        // turns more than 60° from the projector.
        sticker('Project grid', pngUrl(gridImage(48, 48, 6)), top(0, 0, r), [48, 48], {
          ...thick(0.4),
          mapping: 'project',
          wrapDeg: 60,
          maxColors: 6,
        }),
        // Low on the side, clear of the top grid: Wrap keeps the squares square.
        sticker('Wrap grid', pngUrl(gridImage(30, 10, 5)), ring(0, 14), [30, 10], {
          ...thick(0.4),
          mapping: 'wrap',
          rotation: Math.PI / 2,
          maxColors: 6,
        }),
      ])
    },
  },
  {
    file: '11-level-top',
    build: () => {
      const strip = pngUrl(hueBandImage(56, 10))
      const badge = pngUrl(badgeImage(14, hex('#D6007E')))
      // The strip is first, so it is lowest; each badge lies half over it.
      return project('level-top.stl', stlUrl(box(70, 40, 2)), [
        sticker('Strip 0.6 mm', strip, top(0, -3, 2), [56, 10], { ...thick(0.6), maxColors: 8 }),
        sticker('Stepped', badge, top(-15, 3, 2), [14, 14], { ...thick(0.8), solidFilamentId: 'magenta' }),
        sticker('Level top', badge, top(15, 3, 2), [14, 14], {
          ...thick(0.8),
          solidFilamentId: 'magenta',
          levelTop: true,
        }),
      ])
    },
  },
  {
    file: '12-smoothing-and-specks',
    build: () => {
      const url = pngUrl(noisyGradientImage(40, 16))
      const settings: [string, number, number][] = [
        ['Raw', 0, 0],
        ['Smoothing 2', 2, 2 * NOZZLE_MM * NOZZLE_MM],
        ['Smoothing 4, specks 2 mm²', 4, 2],
      ]
      return project(
        'smoothing-and-specks.stl',
        stlUrl(box(50, 66, 2)),
        settings.map(([name, smoothing, speckMm2], i) =>
          sticker(name, url, top(0, 20 - i * 20, 2), [40, 16], {
            ...thick(0.6),
            maxColors: 10,
            smoothing,
            speckMm2,
          }),
        ),
      )
    },
  },
  {
    file: '13-print-on-side',
    build: () => {
      // A 70 × 34 plaque standing on its long edge in the file; the print
      // orientation lays it on its back so the stickered face prints up,
      // where Orca and Bambu can blend mixes layer by layer.
      const url = pngUrl(filamentMixImage())
      const groupId = 'group-side'
      const at = (x: number, z: number) => ({
        position: [x, -3, z] as [number, number, number],
        normal: [0, -1, 0] as [number, number, number],
      })
      const copies = [
        [-22, 25],
        [0, 25],
        [22, 25],
        [-22, 9],
        [0, 9],
        [22, 9],
      ].map(([x, z]) =>
        sticker('Mix stamp', url, at(x!, z!), [18, 12], { ...thick(0.6), maxColors: 8, mapping: 'project', rotation: Math.PI / 2, groupId }),
      )
      return project('print-on-side.stl', stlUrl(box(70, 6, 34)), copies, [0, -1, 0])
    },
  },
  // The Harbor by Josef Presser: dark and busy, so it needs Black.
  ...picturePrints(14, 'the-harbor', 'harbor', 'The Harbor', 1200 / 775, FILAMENTS_WITH_BLACK),
  // The Great Wave by Hokusai: deep blues, a graded sky and fine foam. The
  // image is colour-corrected so the paper is white, and Black gives the navy.
  ...picturePrints(17, 'the-great-wave', 'great-wave', 'The Great Wave', 1400 / 943, FILAMENTS_WITH_BLACK),
]

fs.mkdirSync(OUT, { recursive: true })
for (const p of prints) {
  const bytes = packProject(p.build())
  const file = path.join(OUT, `${p.file}.spoolmark`)
  fs.writeFileSync(file, bytes)
  console.log(`${file}  ${(bytes.length / 1024).toFixed(0)} KB`)
}
