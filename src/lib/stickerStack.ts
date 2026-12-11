import * as THREE from 'three'
import type { Filament, FilamentMix, Sticker } from '../types'
import {
  apparentOverBase,
  apparentOverBaseWithAlpha,
  buildFilamentMixPalette,
  colorDistance,
  coverOver,
  filamentTd,
  hexToRgb,
  loadImage,
  MIX_CANDIDATE_LIMIT,
  mixEffectiveTd,
  blendLayersAt,
  mixPrintableInLayers,
  rgbToHex,
  selectMixIndicesForPixels,
  UNLIMITED_LAYERS,
  type MixPrintSettings,
} from './color'
import { projectStickerFieldCached, type ProjectionField } from './stickerProjection'
import { stickerMatchThicknessMm } from './stickerFrame'

async function projectField(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
): Promise<ProjectionField> {
  return projectStickerFieldCached(baseGeometry, sticker)
}

/** Air gap between stacked sticker shells (mm). */
export const STACK_GAP_MM = 0.02


export type StackLayerCell = {
  /** Mix recipe / display color for this cell (filament recipe hex, or sampled RGB). */
  recipeHex: string
  /** Appearance after this layer over everything below. */
  compositedHex: string
  td: number
  thicknessMm: number
  alpha: number
  mixIndex: number
}

export type ResolvedStackLayer = {
  sticker: Sticker
  field: ProjectionField
  mixes: FilamentMix[]
  /** gridW * gridH; null = transparent / no hit */
  cells: (StackLayerCell | null)[]
  /**
   * gridW * gridH: how far (mm) each cell's shell is lifted off the model —
   * over lower stickers and over earlier laps of this same sticker.
   */
  lifts: Float32Array
}

const imageDataCache = new Map<string, Promise<ImageData>>()

export async function loadImageData(dataUrl: string): Promise<ImageData> {
  let pending = imageDataCache.get(dataUrl)
  if (!pending) {
    pending = (async () => {
      const img = await loadImage(dataUrl)
      const w = img.naturalWidth || img.width
      const h = img.naturalHeight || img.height
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) throw new Error('Canvas unavailable')
      ctx.drawImage(img, 0, 0)
      return ctx.getImageData(0, 0, w, h)
    })()
    imageDataCache.set(dataUrl, pending)
  }
  return pending
}

export function sampleImageData(
  data: ImageData,
  u: number,
  v: number,
): { r: number; g: number; b: number; a: number } {
  const x = Math.max(0, Math.min(data.width - 1, Math.round(u * (data.width - 1))))
  const y = Math.max(0, Math.min(data.height - 1, Math.round(v * (data.height - 1))))
  const o = (y * data.width + x) * 4
  return { r: data.data[o], g: data.data[o + 1], b: data.data[o + 2], a: data.data[o + 3] }
}

/** Stickers below `index` in array order (lower index = bottom). */
export function stickersBelow(stickers: Sticker[], index: number): Sticker[] {
  if (index <= 0) return []
  return stickers.slice(0, index)
}

export function stickerIndex(stickers: Sticker[], id: string): number {
  return stickers.findIndex((s) => s.id === id)
}

/** Centre and normal of each printable cell (≥ 3 corner hits), or null. */
export function fieldCellCenters(field: ProjectionField): ({ c: THREE.Vector3; n: THREE.Vector3 } | null)[] {
  const cols = field.gridW + 1
  const out: ({ c: THREE.Vector3; n: THREE.Vector3 } | null)[] = new Array(field.gridW * field.gridH).fill(null)
  for (let gy = 0; gy < field.gridH; gy++) {
    for (let gx = 0; gx < field.gridW; gx++) {
      const corners = [
        field.hits[gy * cols + gx],
        field.hits[gy * cols + gx + 1],
        field.hits[(gy + 1) * cols + gx],
        field.hits[(gy + 1) * cols + gx + 1],
      ].filter(Boolean) as { point: THREE.Vector3; normal: THREE.Vector3 }[]
      if (corners.length < 3) continue
      const c = new THREE.Vector3()
      const n = new THREE.Vector3()
      for (const h of corners) {
        c.add(h.point)
        n.add(h.normal)
      }
      out[gy * field.gridW + gx] = { c: c.multiplyScalar(1 / corners.length), n: n.normalize() }
    }
  }
  return out
}

type CellLookup = {
  size: number
  radiusSq: number
  buckets: Map<string, number[]>
  centers: ({ c: THREE.Vector3; n: THREE.Vector3 } | null)[]
}

// Resolved layers are rebuilt whenever anything changes, so caching by object is safe.
const lookupCache = new WeakMap<ResolvedStackLayer, CellLookup>()

function cellLookup(layer: ResolvedStackLayer): CellLookup {
  const cached = lookupCache.get(layer)
  if (cached) return cached
  const { field } = layer
  // A point is covered by a cell when it sits within about half a cell of its
  // centre on the surface. Works the same for wrapped and projected stickers.
  const radius = 0.6 * Math.hypot(field.cellW, field.cellH)
  const centers = fieldCellCenters(field)
  const buckets = new Map<string, number[]>()
  centers.forEach((cell, i) => {
    if (!cell || !layer.cells[i] || layer.cells[i]!.alpha < 24) return
    const key = `${Math.floor(cell.c.x / radius)},${Math.floor(cell.c.y / radius)},${Math.floor(cell.c.z / radius)}`
    const list = buckets.get(key)
    if (list) list.push(i)
    else buckets.set(key, [i])
  })
  const lookup = { size: radius, radiusSq: radius * radius, buckets, centers }
  lookupCache.set(layer, lookup)
  return lookup
}

/**
 * The topmost opaque cell of a resolved layer covering a surface point (the
 * outermost lap when a wrapped sticker overlaps itself), or null. `normal`
 * keeps a sticker on one side of a thin wall from covering the other side.
 */
export function sampleResolvedLayerAt(
  layer: ResolvedStackLayer,
  point: THREE.Vector3,
  normal?: THREE.Vector3,
): { cell: StackLayerCell; lift: number } | null {
  const lookup = cellLookup(layer)
  const hx = Math.floor(point.x / lookup.size)
  const hy = Math.floor(point.y / lookup.size)
  const hz = Math.floor(point.z / lookup.size)
  let best: { cell: StackLayerCell; lift: number } | null = null
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = lookup.buckets.get(`${hx + dx},${hy + dy},${hz + dz}`)
        if (!list) continue
        for (const i of list) {
          const center = lookup.centers[i]!
          if (center.c.distanceToSquared(point) > lookup.radiusSq) continue
          if (normal && center.n.dot(normal) < 0.3) continue
          const lift = layer.lifts[i] ?? 0
          if (!best || lift > best.lift) best = { cell: layer.cells[i]!, lift }
        }
      }
    }
  }
  return best
}

/** Undercolor at a point: composited appearance of the outermost covering lower cell. */
export function undercolorAtPoint(
  lowerLayers: ResolvedStackLayer[],
  point: THREE.Vector3,
  objectColorHex: string,
  normal?: THREE.Vector3,
): string {
  let best: { cell: StackLayerCell; lift: number } | null = null
  for (const layer of lowerLayers) {
    const hit = sampleResolvedLayerAt(layer, point, normal)
    // Later layers win ties: they sit on top.
    if (hit && (!best || hit.lift >= best.lift)) best = hit
  }
  return best ? best.cell.compositedHex : objectColorHex
}

/** How far (mm) a shell at this point must lift to clear every lower sticker. */
export function stackLiftAtPoint(
  lowerLayers: ResolvedStackLayer[],
  point: THREE.Vector3,
  normal?: THREE.Vector3,
): number {
  let lift = 0
  for (const layer of lowerLayers) {
    const hit = sampleResolvedLayerAt(layer, point, normal)
    if (!hit) continue
    lift = Math.max(lift, hit.lift + hit.cell.thicknessMm + STACK_GAP_MM)
  }
  return lift
}

/**
 * Per-cell lift (mm) for a sticker: clear the lower stickers under each cell,
 * then one more layer per lap of itself (wrap overlap).
 */
export function cellLiftsFor(
  field: ProjectionField,
  sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'shellMm'>,
  lowerLayers: ResolvedStackLayer[],
): Float32Array {
  const lifts = new Float32Array(field.gridW * field.gridH)
  const lap = stickerMatchThicknessMm(sticker) + STACK_GAP_MM
  const centers = lowerLayers.length ? fieldCellCenters(field) : null
  for (let i = 0; i < lifts.length; i++) {
    const center = centers?.[i]
    const under = center ? stackLiftAtPoint(lowerLayers, center.c, center.n) : 0
    lifts[i] = under + (field.overlapLayer?.[i] ?? 0) * lap
  }
  return lifts
}

function mixTd(mix: FilamentMix, filaments: Filament[]): number {
  return mixEffectiveTd(mix.components, filaments)
}

/**
 * Resolve filament stickers bottom→top with TD/alpha compositing and per-cell data
 * for offset-stack export.
 */
export async function resolveFilamentStack(options: {
  baseGeometry: THREE.BufferGeometry
  stickers: Sticker[]
  filaments: Filament[]
  objectFilament: Filament | null
  /** Layer height etc. Omit = no layer limit on blend ratios. */
  print?: MixPrintSettings
}): Promise<ResolvedStackLayer[]> {
  const { baseGeometry, stickers, filaments, objectFilament, print } = options
  const objectColor = objectFilament?.color ?? '#CCCCCC'
  const resolved: ResolvedStackLayer[] = []

  for (let si = 0; si < stickers.length; si++) {
    const sticker = stickers[si]
    const thicknessMm = stickerMatchThicknessMm(sticker)
    const field = await projectField(baseGeometry, sticker)
    const image = await loadImageData(sticker.imageDataUrl)
    const nCells = field.gridW * field.gridH
    const centers = fieldCellCenters(field)

    // Sample every printable cell once: its pixel and how many blend layers
    // the shell spans there (file Z is the build axis in the exported 3MF).
    const rgbaCells = new Uint8ClampedArray(nCells * 4)
    const layers = new Uint8Array(nCells)
    for (let gy = 0; gy < field.gridH; gy++) {
      for (let gx = 0; gx < field.gridW; gx++) {
        const i = gy * field.gridW + gx
        const center = centers[i]
        if (!center) continue
        const rgba = sampleImageData(image, (gx + 0.5) / field.gridW, (gy + 0.5) / field.gridH)
        rgbaCells.set([rgba.r, rgba.g, rgba.b, rgba.a], i * 4)
        layers[i] = print ? blendLayersAt(thicknessMm, center.n.z, print) : UNLIMITED_LAYERS
      }
    }

    // Choose this sticker's mixes from its own cells, so a blend only earns a
    // slot where the shell has the layers to print it.
    const basePalette = buildFilamentMixPalette(filaments, MIX_CANDIDATE_LIMIT, {
      objectFilament,
      thicknessMm,
    })
    const k = Math.min(32, Math.max(filaments.length, sticker.maxColors))
    const mixes = selectMixIndicesForPixels(rgbaCells, basePalette, k, layers).map(
      (i) => basePalette[i],
    )
    const mixTds = mixes.map((m) => mixTd(m, filaments))
    const printableAt = new Map<number, boolean[]>()
    const printable = (L: number) => {
      let row = printableAt.get(L)
      if (!row) {
        row = mixes.map((m) => mixPrintableInLayers(m.components, L))
        printableAt.set(L, row)
      }
      return row
    }

    const cells: (StackLayerCell | null)[] = new Array(nCells).fill(null)
    for (let i = 0; i < nCells; i++) {
      const center = centers[i]
      const o = i * 4
      if (!center || rgbaCells[o + 3] < 24) continue
      const rgba = { r: rgbaCells[o], g: rgbaCells[o + 1], b: rgbaCells[o + 2], a: rgbaCells[o + 3] }
      const under = undercolorAtPoint(resolved, center.c, objectColor, center.n)
      const ok = printable(layers[i])

      // Every cell with alpha ≥ 24 prints as a full-thickness shell: there is
      // no partial coverage on the part. So match what the artist sees (the
      // pixel over the undercolour, by its alpha) against what the shell
      // really prints (the mix over the undercolour at full coverage).
      const target = hexToRgb(coverOver(rgbToHex(rgba), under, rgba.a))
      let best = -1
      let bestDist = Infinity
      let bestHex = under
      for (let mi = 0; mi < mixes.length; mi++) {
        if (!ok[mi]) continue
        const apparent = apparentOverBase(mixes[mi].color, under, mixTds[mi], thicknessMm)
        const d = colorDistance(target, hexToRgb(apparent))
        if (d < bestDist) {
          bestDist = d
          best = mi
          bestHex = apparent
        }
      }
      if (best < 0) continue // no filaments at all

      cells[i] = {
        recipeHex: mixes[best].color,
        compositedHex: bestHex,
        td: mixTds[best],
        thicknessMm,
        alpha: rgba.a,
        mixIndex: best,
      }
    }

    resolved.push({ sticker, field, mixes, cells, lifts: cellLiftsFor(field, sticker, resolved) })
  }

  return resolved
}

/**
 * Posterize one sticker's image using stack undercolors at its projection field,
 * returning a PNG data URL for preview textures.
 */
export async function posterizeStickerInStack(options: {
  baseGeometry: THREE.BufferGeometry
  stickers: Sticker[]
  stickerId: string
  filaments: Filament[]
  objectFilament: Filament | null
  print?: MixPrintSettings
}): Promise<string> {
  const { baseGeometry, stickers, stickerId, filaments, objectFilament, print } = options
  const index = stickerIndex(stickers, stickerId)
  if (index < 0) throw new Error('Sticker not in stack')

  // Resolve only up through this sticker
  const slice = stickers.slice(0, index + 1)
  const layers = await resolveFilamentStack({
    baseGeometry,
    stickers: slice,
    filaments,
    objectFilament,
    print,
  })
  const layer = layers[layers.length - 1]
  const { field, cells } = layer

  const img = await loadImage(layer.sticker.imageDataUrl)
  const w = img.naturalWidth || img.width
  const h = img.naturalHeight || img.height
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(img, 0, 0)
  const imageData = ctx.getImageData(0, 0, w, h)
  const { data } = imageData

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const o = (py * w + px) * 4
      if (data[o + 3] < 24) continue
      const u = w <= 1 ? 0 : px / (w - 1)
      const v = h <= 1 ? 0 : py / (h - 1)
      const gx = Math.min(field.gridW - 1, Math.max(0, Math.floor(u * field.gridW)))
      const gy = Math.min(field.gridH - 1, Math.max(0, Math.floor(v * field.gridH)))
      const cell = cells[gy * field.gridW + gx]
      if (!cell) continue
      const rgb = hexToRgb(cell.compositedHex)
      data[o] = rgb.r
      data[o + 1] = rgb.g
      data[o + 2] = rgb.b
      // Keep original alpha so soft edges still fade in the viewer
    }
  }

  ctx.putImageData(imageData, 0, 0)
  return canvas.toDataURL('image/png')
}

/** Mix index per cell (−1 = empty) and its shell lift, for one resolved layer. */
export function assignmentsForLayer(layer: ResolvedStackLayer): {
  indices: Int16Array
  lifts: Float32Array
} {
  const indices = new Int16Array(layer.cells.length)
  for (let i = 0; i < indices.length; i++) {
    const cell = layer.cells[i]
    indices[i] = cell && cell.alpha >= 24 ? cell.mixIndex : -1
  }
  return { indices, lifts: layer.lifts }
}

/**
 * Resolve stack for standard (full-color) mode — samples image colors, composites
 * with estimated TD, for offset-stack textured export / preview lift.
 */
export async function resolveStandardStack(options: {
  baseGeometry: THREE.BufferGeometry
  stickers: Sticker[]
  objectColorHex: string
}): Promise<ResolvedStackLayer[]> {
  const { baseGeometry, stickers, objectColorHex } = options
  const resolved: ResolvedStackLayer[] = []

  for (const sticker of stickers) {
    const thicknessMm = stickerMatchThicknessMm(sticker)
    const field = await projectField(baseGeometry, sticker)
    const image = await loadImageData(sticker.imageDataUrl)
    const cells: (StackLayerCell | null)[] = new Array(field.gridW * field.gridH).fill(null)
    const centers = fieldCellCenters(field)
    const mixes: FilamentMix[] = []

    for (let gy = 0; gy < field.gridH; gy++) {
      for (let gx = 0; gx < field.gridW; gx++) {
        const u = (gx + 0.5) / field.gridW
        const v = (gy + 0.5) / field.gridH
        const rgba = sampleImageData(image, u, v)
        if (rgba.a < 24) continue

        const center = centers[gy * field.gridW + gx]
        if (!center) continue
        const recipeHex = rgbToHex({ r: rgba.r, g: rgba.g, b: rgba.b })
        const td = estimateTdFromHex(recipeHex)
        const under = undercolorAtPoint(resolved, center.c, objectColorHex, center.n)
        const compositedHex = apparentOverBaseWithAlpha(
          recipeHex,
          under,
          td,
          thicknessMm,
          rgba.a,
        )
        cells[gy * field.gridW + gx] = {
          recipeHex,
          compositedHex,
          td,
          thicknessMm,
          alpha: rgba.a,
          mixIndex: 0,
        }
      }
    }

    resolved.push({ sticker, field, mixes, cells, lifts: cellLiftsFor(field, sticker, resolved) })
  }

  return resolved
}

function estimateTdFromHex(hex: string): number {
  return filamentTd({ id: 'x', name: 'x', color: hex, source: 'manual' })
}

/** Clear cached decoded images (tests / HMR). */
export function clearStickerStackImageCache() {
  imageDataCache.clear()
}
