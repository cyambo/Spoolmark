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

function project(modelName: string, modelDataUrl: string, stickers: Sticker[]): SpoolmarkProject {
  return {
    version: PROJECT_VERSION,
    slicerTarget: 'orca',
    baseFilamentId: 'white',
    filaments: FILAMENTS,
    stickers,
    modelName,
    modelDataUrl,
    printUp: null,
    layerHeightMm: 0.2,
    mixSublayers: false,
  }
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
]

fs.mkdirSync(OUT, { recursive: true })
for (const p of prints) {
  const bytes = packProject(p.build())
  const file = path.join(OUT, `${p.file}.spoolmark`)
  fs.writeFileSync(file, bytes)
  console.log(`${file}  ${(bytes.length / 1024).toFixed(0)} KB`)
}
