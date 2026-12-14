/**
 * Venn-diagram colour mixing on a sphere: three translucent circle stickers
 * (cyan, then magenta, then yellow on top) overlap in a triangle, so every
 * mix of the four colours shows somewhere on the part:
 *
 *   outside      the sphere's own filament (white or black)
 *   one circle   C, M or Y over the sphere
 *   two circles  C+M, C+Y, M+Y over the sphere
 *   the centre   C+M+Y over the sphere: all four colours at once
 *
 * Run twice: CMYW (white sphere) and CMYK (black sphere). Checks the stack
 * resolves each region to the layer-by-layer TD composite, that the regions
 * have the circles' shapes across the whole Venn, that the upper
 * circles lift over the lower ones only where they overlap, that dropping
 * any one colour changes the centre, that the pairs lean the CMY way (C+M
 * toward blue, C+Y toward green, M+Y toward red) and that the black sphere
 * darkens every region it shows through.
 *
 * Node has no canvas: a small stand-in decodes registered images.
 */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { apparentOverBase, colorDistance, hexToRgb, type Rgb } from './color'
import { stickerMatchThicknessMm } from './stickerFrame'
import {
  PRINT_ALPHA_MIN,
  STACK_GAP_MM,
  resolveFilamentStack,
  sampleResolvedLayerAt,
  stackLiftAtPoint,
  undercolorAtPoint,
  type ResolvedStackLayer,
} from './stickerStack'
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

// --- The scene ---

const SPHERE_R = 30
/** Circle sticker diameter (mm). */
const CIRCLE_D = 20
/** How far each circle's centre sits from the middle of the Venn (mm). */
const VENN_OFFSET = 6
/** Thin, translucent layers so the colours below show through and mix. */
const LAYER_MM = 0.2

/** A filled circle on clear, edges anti-aliased. */
function circleImage(size = 96): Pixels {
  const data = new Uint8ClampedArray(size * size * 4)
  const r = size / 2 - 1
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2)
      const a = Math.max(0, Math.min(1, r - d + 0.5))
      const o = (y * size + x) * 4
      data[o] = data[o + 1] = data[o + 2] = 255
      data[o + 3] = Math.round(a * 255)
    }
  }
  return { width: size, height: size, data }
}
const circleUrl = registerImage(circleImage())

function sphere() {
  const geometry = new THREE.SphereGeometry(SPHERE_R, 128, 96)
  // Poles on ±y: the Venn (on +z) sits on even, unpinched faces.
  geometry.computeVertexNormals()
  return geometry
}

/** Unit direction in the Venn plane (x right, y up) for an angle in degrees. */
function dir2(deg: number): [number, number] {
  const a = (deg * Math.PI) / 180
  return [Math.cos(a), Math.sin(a)]
}

/** A point of the Venn plane (z toward the viewer) dropped onto the sphere. */
function onSphere([x, y]: [number, number]): THREE.Vector3 {
  return new THREE.Vector3(x, y, Math.sqrt(SPHERE_R * SPHERE_R - x * x - y * y))
}

const CIRCLE_ANGLES = { C: 90, M: 210, Y: 330 } as const
type Ink = keyof typeof CIRCLE_ANGLES
const INKS: Ink[] = ['C', 'M', 'Y'] // bottom → top

function circleCentre(ink: Ink): [number, number] {
  const [x, y] = dir2(CIRCLE_ANGLES[ink])
  return [x * VENN_OFFSET, y * VENN_OFFSET]
}

function circleSticker(ink: Ink, filamentId: string): Sticker {
  const p = onSphere(circleCentre(ink))
  const n = p.clone().normalize()
  return {
    id: ink,
    name: `${ink} circle`,
    imageDataUrl: circleUrl,
    position: [p.x, p.y, p.z],
    normal: [n.x, n.y, n.z],
    rotation: 0,
    width: CIRCLE_D,
    height: CIRCLE_D,
    mode: 'raise',
    raiseMm: LAYER_MM,
    shellMm: LAYER_MM,
    maxColors: 4,
    wrapDeg: 95,
    solidFilamentId: filamentId,
  }
}

/**
 * Sample points well inside each Venn region (2D, then onto the sphere).
 * One circle: out past its centre. Two circles: between them, opposite the
 * third. All three: the middle. Outside: past every circle.
 */
type Region = { name: string; inks: Ink[]; at: [number, number] }
function vennRegions(): Region[] {
  const out: Region[] = [{ name: 'outside', inks: [], at: [0, -22] }]
  for (const ink of INKS) {
    const [x, y] = dir2(CIRCLE_ANGLES[ink])
    out.push({ name: ink, inks: [ink], at: [x * 13, y * 13] })
  }
  for (const [a, b] of [
    ['C', 'M'],
    ['C', 'Y'],
    ['M', 'Y'],
  ] as [Ink, Ink][]) {
    const third = INKS.find((i) => i !== a && i !== b)!
    const [x, y] = dir2(CIRCLE_ANGLES[third])
    out.push({ name: a + b, inks: [a, b], at: [-x * 7, -y * 7] })
  }
  out.push({ name: 'CMY', inks: ['C', 'M', 'Y'], at: [0, 0] })
  return out
}

// Typical printed CMY: bright, fairly translucent at 0.2 mm.
const cyan: Filament = { id: 'cyan', name: 'Cyan', color: '#00A3E0', td: 5, source: 'manual' }
const magenta: Filament = { id: 'magenta', name: 'Magenta', color: '#E0007A', td: 4.5, source: 'manual' }
const yellow: Filament = { id: 'yellow', name: 'Yellow', color: '#FFE600', td: 6, source: 'manual' }
const white: Filament = { id: 'white', name: 'White', color: '#F5F5F2', td: 2.5, source: 'manual' }
const black: Filament = { id: 'black', name: 'Black', color: '#141414', td: 0.4, source: 'manual' }
const INK_FILAMENT: Record<Ink, Filament> = { C: cyan, M: magenta, Y: yellow }

type Scene = {
  label: string
  base: Filament
  layers: ResolvedStackLayer[]
  colours: Map<string, string>
}

async function buildScene(label: string, base: Filament): Promise<Scene> {
  const filaments = [base, cyan, magenta, yellow]
  const stickers = INKS.map((ink) => circleSticker(ink, INK_FILAMENT[ink].id))
  const layers = await resolveFilamentStack({
    baseGeometry: sphere(),
    stickers,
    filaments,
    objectFilament: base,
  })
  assert.equal(layers.length, 3)
  const colours = new Map<string, string>()
  for (const region of vennRegions()) {
    const p = onSphere(region.at)
    colours.set(region.name, undercolorAtPoint(layers, p, base.color, p.clone().normalize()))
  }
  return { label, base, layers, colours }
}

/** The colour a region should be: each of its circles over the last, bottom → top. */
function expectedColour(base: Filament, inks: Ink[]): string {
  const t = stickerMatchThicknessMm({ mode: 'raise', raiseMm: LAYER_MM, shellMm: LAYER_MM })
  let hex = base.color
  for (const ink of INKS) {
    if (!inks.includes(ink)) continue
    const f = INK_FILAMENT[ink]
    hex = apparentOverBase(f.color, hex, f.td!, t)
  }
  return hex
}

const luma = ({ r, g, b }: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b

let scenes: Scene[] | null = null
async function allScenes(): Promise<Scene[]> {
  scenes ??= [await buildScene('CMYW', white), await buildScene('CMYK', black)]
  for (const s of scenes) {
    const row = [...s.colours].map(([k, v]) => `${k} ${v}`).join(', ')
    if (!logged.has(s.label)) console.log(`  ${s.label}: ${row}`)
    logged.add(s.label)
  }
  return scenes
}
const logged = new Set<string>()

/** Each circle prints solid in its filament, and only inside its circle. */
async function testCirclesPrintSolid() {
  for (const s of await allScenes()) {
    s.layers.forEach((layer, i) => {
      const ink = INKS[i]!
      const printed = layer.cells.filter((c) => c && c.alpha >= PRINT_ALPHA_MIN)
      assert.ok(printed.length > 100, `${s.label} ${ink}: only ${printed.length} cells`)
      for (const cell of printed) {
        assert.equal(cell!.recipeHex.toUpperCase(), INK_FILAMENT[ink].color, `${s.label} ${ink} recipe`)
      }
      // Roughly a disc: π/4 of the square frame.
      const share = printed.length / (layer.field.gridW * layer.field.gridH)
      assert.ok(Math.abs(share - Math.PI / 4) < 0.08, `${s.label} ${ink}: disc covers ${share}`)
    })
  }
}

/** Every Venn region resolves to its circles composited over the sphere, in stack order. */
async function testRegionsMatchLayeredComposite() {
  for (const s of await allScenes()) {
    for (const region of vennRegions()) {
      const got = s.colours.get(region.name)!
      const want = expectedColour(s.base, region.inks)
      assert.equal(got.toUpperCase(), want.toUpperCase(), `${s.label} ${region.name}: ${got} ≠ ${want}`)
    }
    // Every region is its own colour: eight distinct swatches.
    const all = [...s.colours.values()]
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const d = colorDistance(hexToRgb(all[i]!), hexToRgb(all[j]!))
        assert.ok(d > 3, `${s.label}: ${all[i]} and ${all[j]} too close (${d.toFixed(1)})`)
      }
    }
  }
}

/** The centre shows all four colours: the sphere and every circle each change it. */
async function testCentreMixesAllFour() {
  const [w, k] = await allScenes()
  const centre = (s: Scene) => s.colours.get('CMY')!
  // The sphere shows through all three layers.
  assert.notEqual(centre(w!), centre(k!))
  assert.ok(luma(hexToRgb(centre(k!))) < luma(hexToRgb(centre(w!))), 'black base should darken the centre')
  for (const s of [w!, k!]) {
    // Dropping any one circle changes the centre.
    for (const ink of INKS) {
      const without = expectedColour(s.base, INKS.filter((i) => i !== ink))
      const d = colorDistance(hexToRgb(centre(s)), hexToRgb(without))
      assert.ok(d > 3, `${s.label}: centre barely depends on ${ink} (${d.toFixed(1)})`)
    }
    // Yellow is on top, so it leads, but the centre is no plain yellow.
    const d = colorDistance(hexToRgb(centre(s)), hexToRgb(yellow.color))
    assert.ok(d > 5, `${s.label}: centre is just yellow`)
  }
}

/** Two circles lean the CMY way: C+M toward blue, C+Y toward green, M+Y toward red. */
async function testPairsMixLikeCmy() {
  for (const s of await allScenes()) {
    const rgb = (name: string) => hexToRgb(s.colours.get(name)!)
    const cm = rgb('CM')
    const cy = rgb('CY')
    const my = rgb('MY')
    assert.ok(cm.b > cm.g, `${s.label} C+M ${s.colours.get('CM')} should lean blue`)
    assert.ok(cy.g > cy.b && cy.g > rgb('C').g * 0.8, `${s.label} C+Y ${s.colours.get('CY')} should lean green`)
    assert.ok(my.r > my.b, `${s.label} M+Y ${s.colours.get('MY')} should lean red`)
  }
}

/** Over the black sphere every region is darker than over white; outside is the sphere. */
async function testBlackBaseDarkens() {
  const [w, k] = await allScenes()
  assert.equal(w!.colours.get('outside'), white.color)
  assert.equal(k!.colours.get('outside'), black.color)
  for (const region of vennRegions()) {
    const lw = luma(hexToRgb(w!.colours.get(region.name)!))
    const lk = luma(hexToRgb(k!.colours.get(region.name)!))
    assert.ok(lk < lw, `${region.name}: CMYK ${lk.toFixed(0)} not darker than CMYW ${lw.toFixed(0)}`)
  }
}

/** Each circle lifts over the ones below it in the overlaps, and sits on the sphere elsewhere. */
async function testUpperCirclesLiftOverLower() {
  const [s] = await allScenes()
  const layers = s!.layers
  const lift = (layerIndex: number, at: [number, number]) => {
    const p = onSphere(at)
    const hit = sampleResolvedLayerAt(layers[layerIndex]!, p, p.clone().normalize())
    assert.ok(hit, `layer ${INKS[layerIndex]} missing at ${at}`)
    return hit!.lift
  }
  const step = LAYER_MM + STACK_GAP_MM
  const region = (name: string) => vennRegions().find((r) => r.name === name)!.at
  const near = (a: number, b: number, what: string) =>
    assert.ok(Math.abs(a - b) < 0.05, `${what}: lift ${a.toFixed(3)}, want ${b.toFixed(3)}`)

  near(lift(0, region('C')), 0, 'C alone')
  near(lift(1, region('M')), 0, 'M alone')
  near(lift(2, region('Y')), 0, 'Y alone')
  near(lift(1, region('CM')), step, 'M over C')
  near(lift(2, region('MY')), step, 'Y over M')
  near(lift(2, region('CY')), step, 'Y over C')
  near(lift(2, region('CMY')), 2 * step, 'Y over M over C')

  // The stack's outer surface in the centre clears all three layers.
  const p = onSphere([0, 0])
  near(stackLiftAtPoint(layers, p, p.clone().normalize()), 3 * step, 'stack top')
}

/** Which circles hold a point on the sphere, and how near it is to any circle's edge (mm). */
function idealInks(p: THREE.Vector3): { inks: Ink[]; edgeMm: number } {
  const inks: Ink[] = []
  let edgeMm = Infinity
  for (const ink of INKS) {
    // Distance from the sticker's centre across its own tangent plane: the
    // projector shoots along the sticker's normal.
    const c = onSphere(circleCentre(ink))
    const n = c.clone().normalize()
    const d = p.clone().sub(c)
    d.addScaledVector(n, -d.dot(n))
    const r = d.length()
    if (r < CIRCLE_D / 2) inks.push(ink)
    edgeMm = Math.min(edgeMm, Math.abs(r - CIRCLE_D / 2))
  }
  return { inks, edgeMm }
}

/**
 * The regions have the right shapes: across a grid over the whole Venn,
 * every point takes the colour of the circles that cover it. Points within
 * about a cell of a circle's edge are skipped (cells step along the edge).
 */
async function testRegionShapesFollowTheCircles() {
  const STEP_MM = 0.5
  const EDGE_MARGIN_MM = 0.6 // a 0.4 mm cell's half-diagonal, plus slack
  for (const s of await allScenes()) {
    const perRegion = new Map<string, number>()
    const wrong: string[] = []
    for (let y = -20; y <= 20; y += STEP_MM) {
      for (let x = -20; x <= 20; x += STEP_MM) {
        const p = onSphere([x, y])
        const { inks, edgeMm } = idealInks(p)
        if (edgeMm < EDGE_MARGIN_MM) continue
        const name = inks.join('') || 'outside'
        perRegion.set(name, (perRegion.get(name) ?? 0) + 1)
        const got = undercolorAtPoint(s.layers, p, s.base.color, p.clone().normalize())
        const want = expectedColour(s.base, inks)
        if (got.toUpperCase() !== want.toUpperCase()) {
          wrong.push(`(${x}, ${y}) ${name}: ${got} ≠ ${want}`)
        }
      }
    }
    // Every region is sampled well, the small centre included.
    for (const region of vennRegions()) {
      const n = perRegion.get(region.name) ?? 0
      assert.ok(n >= 30, `${s.label} ${region.name}: only ${n} points checked`)
    }
    assert.equal(wrong.length, 0, `${s.label}: ${wrong.length} points off\n  ${wrong.slice(0, 10).join('\n  ')}`)
  }
}

const tests: [string, () => Promise<void>][] = [
  ['circlesPrintSolid', testCirclesPrintSolid],
  ['regionsMatchLayeredComposite', testRegionsMatchLayeredComposite],
  ['centreMixesAllFour', testCentreMixesAllFour],
  ['pairsMixLikeCmy', testPairsMixLikeCmy],
  ['blackBaseDarkens', testBlackBaseDarkens],
  ['upperCirclesLiftOverLower', testUpperCirclesLiftOverLower],
  ['regionShapesFollowTheCircles', testRegionShapesFollowTheCircles],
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
if (failed) {
  console.error(`${failed} failed`)
  process.exit(1)
}
console.log(`All ${tests.length} passed`)
