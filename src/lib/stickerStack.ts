import * as THREE from 'three'
import type { Filament, FilamentMix, Sticker } from '../types'
import {
  apparentOverBase,
  apparentOverBaseWithAlpha,
  buildFilamentMixPalette,
  coverOver,
  filamentTd,
  hexToRgb,
  loadImage,
  matchDistancesLab,
  MIX_CANDIDATE_LIMIT,
  mixEffectiveTd,
  rgbToHex,
  rgbToOklab,
  selectMixesForPixels,
  type Lab,
  type Rgb,
} from './color'
import {
  cellColors,
  cleanLabels,
  selectionSample,
  selectionSampleValues,
  stickerSmoothing,
  stickerSpeckMm2,
} from './cellColors'
import {
  cellTopDrops,
  ensureBoundsTree,
  projectStickerFieldCached,
  shellChamferFor,
  type ProjectionField,
} from './stickerProjection'
import {
  RAISE_OVERSHOOT_MM,
  isInsetSticker,
  stickerInsetMm,
  stickerMatchThicknessMm,
} from './stickerFrame'
import { applyColorPins, mixKey, solidFilamentMix } from './colorPins'
import { colorHeightFraction, colorMatchMm, colorSkipped, stickerHasColorHeights } from './colorHeights'
import { adjustKey, adjustPixels } from './imageAdjust'
import { reliefHeightsFromRgba, reliefMapUrl, stickerHasRelief } from './stickerRelief'
import { cellSplits, triangleAt, type CellSplits } from './cellSplits'
import { MAX_MIX_COLORS, PRINT_ALPHA_MIN } from './limits'
import { layeredMixHex } from './mixCadence'
import {
  blendLayersAt,
  printableByLayers,
  UNLIMITED_LAYERS,
  type MixPrintSettings,
} from './mixLayers'
import { cellHash } from './cellHash'
import { yieldToPage } from './yieldToPage'
import { cacheRoom, makeRoomForStickers } from './cacheRoom'

async function projectField(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
): Promise<ProjectionField> {
  return projectStickerFieldCached(baseGeometry, sticker)
}

/** Cell alpha (0–255) from which a cell prints (same cutoff as alphaCellMask). */
export { PRINT_ALPHA_MIN }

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
  /** Index into the layer's mixes of the color this cell prints in. */
  mixIndex: number
  /**
   * The mix the automatic match picked, before color pins
   * (same as mixIndex when unpinned).
   */
  autoMixIndex?: number
}

export type ResolvedStackLayer = {
  sticker: Sticker
  field: ProjectionField
  /**
   * Mixes cells can print in: the automatic choice first (`autoMixCount` of
   * them), then colors only a pin uses.
   */
  mixes: FilamentMix[]
  /** How many of `mixes` the automatic match chose. */
  autoMixCount?: number
  /** Cells left unprinted per automatic mix, for colors set to Skip. */
  skipped?: Map<number, number>
  /** gridW * gridH; null = transparent / no hit */
  cells: (StackLayerCell | null)[]
  /**
   * gridW * gridH: how far (mm) each cell's shell is lifted off the model —
   * over lower stickers and over earlier laps of this same sticker.
   */
  lifts: Float32Array
  /**
   * gridW * gridH: how far (mm) a chamfered raise lowers each cell's top below
   * its full thickness, or absent for square edges.
   */
  topDrops?: Float32Array | null
  /**
   * gridW * gridH, 0 … 1: each cell's Relief height (0 = base, 1 = full
   * thickness), or absent for a flat sticker. The shells and the viewer's
   * top follow it.
   */
  relief?: Float32Array | null
  /** Level top: the object-filament riser under the sticker, or null. */
  riser?: StickerRiser | null
  /** Some printed cell lies over a lower sticker (so Level top has work to do). */
  overLower?: boolean
}

/**
 * Finish a resolved layer: its lifts over the layers below (and level-top
 * riser), its chamfer (over exactly the cells it prints) and
 * how much that lowers each cell's top for stickers stacked above.
 */
function finishLayer(
  layer: Omit<ResolvedStackLayer, 'topDrops' | 'lifts' | 'riser' | 'overLower'>,
  lowerLayers: ResolvedStackLayer[],
): ResolvedStackLayer {
  const printed = (i: number) => {
    const cell = layer.cells[i]
    return !!cell && cell.alpha >= PRINT_ALPHA_MIN
  }
  const { lifts, riser, overLower } = stickerLifts(layer.field, layer.sticker, lowerLayers, printed)
  const chamfer = shellChamferFor(layer.field, layer.sticker, printed, 'none', layer.relief)
  return { ...layer, lifts, riser, overLower, topDrops: cellTopDrops(layer.field, chamfer) }
}

/**
 * Decoded sticker images, least recently used first. Bounded: every flip,
 * background drop or replace makes a new data URL, and each decoded image
 * holds width × height × 4 bytes.
 */
const imageDataCache = new Map<string, Promise<ImageData>>()
const IMAGE_DATA_CACHE_SIZE = 12

/** Adjusted copies of decoded images (see imageAdjust), least recently used first. */
const adjustedCache = new Map<string, Promise<ImageData>>()

/**
 * A sticker's image as its colors are read: decoded, then with its
 * Edit image sliders applied. Every path that reads a
 * sticker's colors (stack resolve, full-color GLB) goes through this.
 */
export async function loadStickerImageData(sticker: Pick<Sticker, 'imageDataUrl' | 'adjust'>): Promise<ImageData> {
  const key = adjustKey(sticker.adjust)
  if (!key) return loadImageData(sticker.imageDataUrl)
  const cacheKey = `${key}|${sticker.imageDataUrl}`
  let pending = adjustedCache.get(cacheKey)
  if (pending) {
    adjustedCache.delete(cacheKey)
    adjustedCache.set(cacheKey, pending)
    return pending
  }
  pending = loadImageData(sticker.imageDataUrl).then((src) => {
    const copy = new ImageData(new Uint8ClampedArray(src.data), src.width, src.height)
    adjustPixels(copy.data, sticker.adjust)
    return copy
  })
  const entry = pending
  entry.catch(() => {
    if (adjustedCache.get(cacheKey) === entry) adjustedCache.delete(cacheKey)
  })
  adjustedCache.set(cacheKey, entry)
  while (adjustedCache.size > IMAGE_DATA_CACHE_SIZE) {
    const oldest = adjustedCache.keys().next().value
    if (oldest === undefined) break
    adjustedCache.delete(oldest)
  }
  return entry
}

const adjustedUrlCache = new Map<string, Promise<string>>()

/**
 * The sticker's image as a data URL with its adjustments applied, for what
 * draws the image itself (the full-color GLB texture and view). The image
 * unchanged when it has none.
 */
export async function adjustedImageDataUrl(sticker: Pick<Sticker, 'imageDataUrl' | 'adjust'>): Promise<string> {
  const key = adjustKey(sticker.adjust)
  if (!key) return sticker.imageDataUrl
  const cacheKey = `${key}|${sticker.imageDataUrl}`
  let pending = adjustedUrlCache.get(cacheKey)
  if (!pending) {
    pending = loadStickerImageData(sticker).then((data) => {
      const canvas = document.createElement('canvas')
      canvas.width = data.width
      canvas.height = data.height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Canvas unavailable')
      ctx.putImageData(data, 0, 0)
      return canvas.toDataURL('image/png')
    })
    const entry = pending
    entry.catch(() => {
      if (adjustedUrlCache.get(cacheKey) === entry) adjustedUrlCache.delete(cacheKey)
    })
    adjustedUrlCache.set(cacheKey, entry)
    while (adjustedUrlCache.size > IMAGE_DATA_CACHE_SIZE) {
      const oldest = adjustedUrlCache.keys().next().value
      if (oldest === undefined) break
      adjustedUrlCache.delete(oldest)
    }
  }
  return pending
}

export async function loadImageData(dataUrl: string): Promise<ImageData> {
  let pending = imageDataCache.get(dataUrl)
  if (pending) {
    // Refresh its place in the LRU order.
    imageDataCache.delete(dataUrl)
    imageDataCache.set(dataUrl, pending)
  } else {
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
    const entry = pending
    // A failed decode must not stick: the next call retries.
    entry.catch(() => {
      if (imageDataCache.get(dataUrl) === entry) imageDataCache.delete(dataUrl)
    })
    imageDataCache.set(dataUrl, entry)
    while (imageDataCache.size > IMAGE_DATA_CACHE_SIZE) {
      imageDataCache.delete(imageDataCache.keys().next().value!)
    }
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

export function stickerIndex(stickers: Sticker[], id: string): number {
  return stickers.findIndex((s) => s.id === id)
}

/** Center and normal of each printable cell (≥ 3 corner hits), or null. */
export function fieldCellCenters(field: ProjectionField): ({ c: THREE.Vector3; n: THREE.Vector3 } | null)[] {
  const cols = field.gridW + 1
  const out: ({ c: THREE.Vector3; n: THREE.Vector3 } | null)[] = new Array(field.gridW * field.gridH).fill(null)
  for (let gy = 0; gy < field.gridH; gy++) {
    for (let gx = 0; gx < field.gridW; gx++) {
      // Left out of the sticker (see ProjectionField.crumpled): covers nothing.
      if (field.crumpled?.[gy * field.gridW + gx]) continue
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

// Fields are cached and rebuilt on any change, so caching by field is safe.
const wallCache = new WeakMap<ProjectionField, Float32Array>()

/**
 * How thick the model is (mm) straight in from each cell's center: the
 * distance along the inward normal to where it leaves the model. NaN
 * where the cell has no center or the ray leaves without a hit (open mesh).
 * Used to warn when a flush sticker's pocket would reach the far side.
 */
export function cellWallThicknessMm(
  baseGeometry: THREE.BufferGeometry,
  field: ProjectionField,
): Float32Array {
  const cached = wallCache.get(field)
  if (cached) return cached
  const bvh = ensureBoundsTree(baseGeometry)
  const centers = fieldCellCenters(field)
  const out = new Float32Array(centers.length).fill(NaN)
  // Start a hair inside so the ray doesn't hit the face it starts on.
  const start = 1e-3
  const ray = new THREE.Ray()
  centers.forEach((cell, i) => {
    if (!cell) return
    ray.direction.copy(cell.n).negate()
    ray.origin.copy(cell.c).addScaledVector(ray.direction, start)
    // Only faces the ray leaves the model through. A cell center is the mean
    // of its corner hits, so on a concave surface it sits just outside the
    // model and a double-sided ray would stop at the near surface (~0 mm).
    const hit = bvh.raycastFirst(ray, THREE.BackSide)
    if (hit) out[i] = hit.distance + start
  })
  wallCache.set(field, out)
  return out
}

type CellLookup = {
  size: number
  radiusSq: number
  buckets: Map<number, number[]>
  /** The box around the covering centers, a radius wider: nothing outside it is covered. */
  bounds: THREE.Box3
  centers: ({ c: THREE.Vector3; n: THREE.Vector3 } | null)[]
}

// Resolved layers are rebuilt whenever anything changes, so caching by object is safe.
const lookupCache = new WeakMap<ResolvedStackLayer, CellLookup>()

function cellLookup(layer: ResolvedStackLayer): CellLookup {
  const cached = lookupCache.get(layer)
  if (cached) return cached
  const { field } = layer
  // A point is covered by a cell when it sits within about half a cell of its
  // center on the surface. Works the same for wrapped and projected stickers.
  const radius = 0.6 * Math.hypot(field.cellW, field.cellH)
  const centers = fieldCellCenters(field)
  const buckets = new Map<number, number[]>()
  const bounds = new THREE.Box3()
  centers.forEach((cell, i) => {
    if (!cell || !layer.cells[i] || layer.cells[i]!.alpha < PRINT_ALPHA_MIN) return
    bounds.expandByPoint(cell.c)
    const key = cellHash(Math.floor(cell.c.x / radius), Math.floor(cell.c.y / radius), Math.floor(cell.c.z / radius))
    const list = buckets.get(key)
    if (list) list.push(i)
    else buckets.set(key, [i])
  })
  bounds.expandByScalar(radius)
  const lookup = { size: radius, radiusSq: radius * radius, buckets, bounds, centers }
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
): { cell: StackLayerCell; lift: number; index: number } | null {
  const lookup = cellLookup(layer)
  if (!lookup.bounds.containsPoint(point)) return null
  const hx = Math.floor(point.x / lookup.size)
  const hy = Math.floor(point.y / lookup.size)
  const hz = Math.floor(point.z / lookup.size)
  let best: { cell: StackLayerCell; lift: number; index: number } | null = null
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = lookup.buckets.get(cellHash(hx + dx, hy + dy, hz + dz))
        if (!list) continue
        for (const i of list) {
          const center = lookup.centers[i]!
          if (center.c.distanceToSquared(point) > lookup.radiusSq) continue
          if (normal && center.n.dot(normal) < 0.3) continue
          const lift = layer.lifts[i] ?? 0
          if (!best || lift > best.lift) best = { cell: layer.cells[i]!, lift, index: i }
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

/**
 * How deep (mm below the surface) a flush layer's pocket floor reaches at a
 * surface point: the deepest covering cell's sink plus the Flush depth, or 0
 * where the layer doesn't cover the point.
 */
export function flushFloorDepthAt(
  layer: ResolvedStackLayer,
  point: THREE.Vector3,
  normal?: THREE.Vector3,
): number {
  const lookup = cellLookup(layer)
  if (!lookup.bounds.containsPoint(point)) return 0
  const depth = stickerInsetMm(layer.sticker)
  const hx = Math.floor(point.x / lookup.size)
  const hy = Math.floor(point.y / lookup.size)
  const hz = Math.floor(point.z / lookup.size)
  let deepest = 0
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = lookup.buckets.get(cellHash(hx + dx, hy + dy, hz + dz))
        if (!list) continue
        for (const i of list) {
          const center = lookup.centers[i]!
          if (center.c.distanceToSquared(point) > lookup.radiusSq) continue
          if (normal && center.n.dot(normal) < 0.3) continue
          deepest = Math.max(deepest, depth - (layer.lifts[i] ?? 0))
        }
      }
    }
  }
  return deepest
}

// The same layer under the same ones sinks the same way, so each request for
// one sticker of a resolved stack doesn't work the whole stack out again.
const sunkCache = new WeakMap<ResolvedStackLayer, { above: ResolvedStackLayer[]; sunk: ResolvedStackLayer }>()

function sameLayers(a: ResolvedStackLayer[], b: ResolvedStackLayer[]): boolean {
  return a.length === b.length && a.every((layer, i) => layer === b[i])
}

/** A Flush layer sunk below the floors of the layers above it, where they cover it. */
function sinkUnder(layer: ResolvedStackLayer, above: ResolvedStackLayer[]): ResolvedStackLayer {
  const cached = sunkCache.get(layer)
  if (cached && sameLayers(cached.above, above)) return cached.sunk
  const centers = fieldCellCenters(layer.field)
  const lifts = Float32Array.from(layer.lifts)
  let changed = false
  for (let i = 0; i < lifts.length; i++) {
    const cell = layer.cells[i]
    const center = centers[i]
    if (!cell || cell.alpha < PRINT_ALPHA_MIN || !center) continue
    let sink = 0
    for (const upper of above) sink = Math.max(sink, flushFloorDepthAt(upper, center.c, center.n))
    if (sink > 0) {
      lifts[i] = Math.min(lifts[i]!, -sink)
      changed = true
    }
  }
  const sunk = changed ? { ...layer, lifts } : layer
  sunkCache.set(layer, { above: above.slice(), sunk })
  return sunk
}

/**
 * Flush stack-down: where Flush stickers overlap, the one highest in the
 * stack stays level with the surface and each one under it sinks below the
 * floor of the ones above (a negative lift), so every visible top is flush.
 * Worked from the top of the stack down; other stickers are left as they are.
 * A sunk sticker's top reaches a hair into the floor above it (its `outer`
 * offset), the overlap the slicer gives to the later part: the one above.
 */
export function applyFlushStackDown(layers: ResolvedStackLayer[]): ResolvedStackLayer[] {
  const out = layers.slice()
  const above: ResolvedStackLayer[] = []
  for (let li = out.length - 1; li >= 0; li--) {
    const layer = out[li]!
    if (!isInsetSticker(layer.sticker)) continue
    if (above.length) out[li] = sinkUnder(layer, above)
    above.push(out[li]!)
  }
  return out
}

/**
 * The resolved layers to stand under one sticker: those below it, and for a
 * Flush sticker the Flush stickers above it too (they decide how deep it
 * sinks). Index of the last sticker to resolve.
 */
export function stackResolveEnd(stickers: Pick<Sticker, 'mode'>[], index: number): number {
  const sticker = stickers[index]
  if (!sticker || !isInsetSticker(sticker)) return index
  let end = index
  for (let j = index + 1; j < stickers.length; j++) if (isInsetSticker(stickers[j]!)) end = j
  return end
}

/** How far (mm) a shell at this point must lift to clear every lower sticker. */
export function stackLiftAtPoint(
  lowerLayers: ResolvedStackLayer[],
  point: THREE.Vector3,
  normal?: THREE.Vector3,
): number {
  let lift = 0
  for (const layer of lowerLayers) {
    // An inset sticker is sunk into the model, so nothing has to clear it.
    if (isInsetSticker(layer.sticker)) continue
    const hit = sampleResolvedLayerAt(layer, point, normal)
    if (!hit) continue
    // A chamfered edge sits lower than the full raise, so less to clear there.
    const top = hit.cell.thicknessMm - (layer.topDrops?.[hit.index] ?? 0)
    lift = Math.max(lift, hit.lift + top + STACK_GAP_MM)
  }
  return lift
}

/**
 * Level top: the riser a sticker sits on, built in the object filament, so
 * its top is level instead of stepping up over the stickers below it.
 * `level` is the lift every printed cell gets (the most any of them needs to
 * clear the stickers below); `under` is what each cell needs on its own.
 * Cells where `level − under` is more than RISER_MIN_MM get a riser from the
 * model up to the sticker's floor.
 */
export type StickerRiser = {
  level: number
  under: Float32Array
}

/** Thinnest riser printed under a level-top cell (mm): below this the sticker just sits there. */
export const RISER_MIN_MM = 0.05

/** A sticker that sinks into the model has no top to level. */
export function stickerLevelsTop(sticker: Pick<Sticker, 'mode' | 'levelTop'>): boolean {
  return !!sticker.levelTop && !isInsetSticker(sticker)
}

/** Lift (mm) each cell needs to clear the lower stickers alone (laps not counted). */
function cellUnderLifts(field: ProjectionField, lowerLayers: ResolvedStackLayer[]): Float32Array {
  const under = new Float32Array(field.gridW * field.gridH)
  if (!lowerLayers.length) return under
  const centers = fieldCellCenters(field)
  for (let i = 0; i < under.length; i++) {
    const center = centers[i]
    if (center) under[i] = stackLiftAtPoint(lowerLayers, center.c, center.n)
  }
  return under
}

/**
 * Per-cell lift (mm) for a sticker, and its level-top riser (if any): clear
 * the lower stickers under each cell, then one more layer per lap of itself
 * (wrap overlap). With Level top, every printed cell (`printed`; all cells
 * when not given) rides the highest of those lifts. Inset stickers stay in
 * their pocket (all zero) here: how far they sink under the Flush stickers
 * above them is worked out once the whole stack is resolved
 * (applyFlushStackDown). Where they overlap an On top sticker, the part
 * exported later is the one the slicer keeps.
 */
export function stickerLifts(
  field: ProjectionField,
  sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'insetMm' | 'levelTop'>,
  lowerLayers: ResolvedStackLayer[],
  printed?: (i: number) => boolean,
): { lifts: Float32Array; riser: StickerRiser | null; overLower: boolean } {
  const lifts = new Float32Array(field.gridW * field.gridH)
  if (isInsetSticker(sticker)) return { lifts, riser: null, overLower: false }
  // Each lap of a wrap clears the one below it, including the hair an On top
  // shell sinks into what it sits on: a part must not cut into itself.
  const lap = stickerMatchThicknessMm(sticker) + STACK_GAP_MM + RAISE_OVERSHOOT_MM
  const under = cellUnderLifts(field, lowerLayers)
  let highest = 0
  for (let i = 0; i < under.length; i++) {
    if ((!printed || printed(i)) && under[i]! > highest) highest = under[i]!
  }
  const level = stickerLevelsTop(sticker) ? highest : 0
  for (let i = 0; i < lifts.length; i++) {
    lifts[i] = Math.max(under[i]!, level) + (field.overlapLayer?.[i] ?? 0) * lap
  }
  return { lifts, riser: level > 0 ? { level, under } : null, overLower: highest > 0 }
}

/** Per-cell lift (mm) for a sticker (see stickerLifts). */
export function cellLiftsFor(
  field: ProjectionField,
  sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'insetMm' | 'levelTop'>,
  lowerLayers: ResolvedStackLayer[],
  printed?: (i: number) => boolean,
): Float32Array {
  return stickerLifts(field, sticker, lowerLayers, printed).lifts
}

/** Cells that get a level-top riser (printed, and lifted clear of what is under them). */
export function riserCells(
  riser: StickerRiser,
  printed: (i: number) => boolean,
): Uint8Array {
  const out = new Uint8Array(riser.under.length)
  for (let i = 0; i < out.length; i++) {
    if (printed(i) && riser.level - riser.under[i]! > RISER_MIN_MM) out[i] = 1
  }
  return out
}

function mixTd(mix: FilamentMix, filaments: Filament[]): number {
  return mixEffectiveTd(mix.components, filaments)
}

/**
 * Which object-filament cells to leave empty (1) on a gridW × gridH cell grid.
 *
 * A cell that would print the object filament straight on the model adds
 * only a raised step in the model's own color, so around the picture
 * (white background, pale fringes) it is better left out: the sticker then
 * stands up from the model with clean edges. Inside the picture (white foam,
 * a highlight) leaving it out sinks a pit into the sticker's top, so there it
 * prints. The difference is reach: an object cell is left out when it
 * connects, through other object cells, to a cell that doesn't print or to
 * the grid's edge.
 *
 * `objectCell` marks the object-filament cells; `printing` marks every cell
 * that prints something (object cells included).
 */
export function objectCellsToLeaveOut(
  objectCell: Uint8Array,
  printing: Uint8Array,
  gridW: number,
  gridH: number,
): Uint8Array {
  const n = gridW * gridH
  const out = new Uint8Array(n)
  const stack: number[] = []
  const reach = (i: number) => {
    if (objectCell[i] && !out[i]) {
      out[i] = 1
      stack.push(i)
    }
  }
  for (let i = 0; i < n; i++) {
    if (!objectCell[i]) continue
    const x = i % gridW
    const y = (i - x) / gridW
    const open = (j: number) => !printing[j]
    if (
      x === 0 ||
      y === 0 ||
      x === gridW - 1 ||
      y === gridH - 1 ||
      open(i - 1) ||
      open(i + 1) ||
      open(i - gridW) ||
      open(i + gridW)
    ) {
      reach(i)
    }
  }
  while (stack.length) {
    const i = stack.pop()!
    const x = i % gridW
    if (x > 0) reach(i - 1)
    if (x < gridW - 1) reach(i + 1)
    if (i >= gridW) reach(i - gridW)
    if (i < n - gridW) reach(i + gridW)
  }
  return out
}

/**
 * A sticker's Relief heights per cell (0 … 1), or null for a flat sticker.
 * Read from the same smoothed cell colors the match reads, so the viewer, the
 * print check and every export get one answer.
 */
export function stickerReliefHeights(
  sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'relief' | 'smoothing'>,
  image: { width: number; height: number; data: ArrayLike<number> },
  field: Pick<ProjectionField, 'gridW' | 'gridH'>,
  /** The decoded height map, for a sticker whose Relief reads a separate image. */
  map?: { width: number; height: number; data: ArrayLike<number> } | null,
): Float32Array | null {
  if (!stickerHasRelief(sticker)) return null
  const cells = field.gridW * field.gridH
  if (sticker.relief!.source === 'image') {
    if (!map) return null
    // The map is stretched over the sticker, read at each cell's center.
    const rgba = cellColors(map, field.gridW, field.gridH, 0)
    return reliefHeightsFromRgba(rgba, cells, !!sticker.relief!.invert, true)
  }
  const rgba = cellColors(image, field.gridW, field.gridH, stickerSmoothing(sticker))
  return reliefHeightsFromRgba(rgba, cells, !!sticker.relief!.invert)
}

/**
 * stickerReliefHeights, decoding the separate height map first when the
 * sticker has one. Every path that needs heights goes through this.
 */
export async function loadStickerReliefHeights(
  sticker: Pick<Sticker, 'mode' | 'raiseMm' | 'relief' | 'smoothing' | 'imageDataUrl' | 'adjust'>,
  field: Pick<ProjectionField, 'gridW' | 'gridH'>,
  image?: { width: number; height: number; data: ArrayLike<number> },
): Promise<Float32Array | null> {
  if (!stickerHasRelief(sticker)) return null
  const url = reliefMapUrl(sticker)
  const map = url ? await loadImageData(url) : null
  // A sticker's own brightness needs its (adjusted) image; a map doesn't.
  const source = image ?? (url ? map! : await loadStickerImageData(sticker))
  return stickerReliefHeights(sticker, source, field, map)
}

type MemoEntry = {
  geometry: THREE.BufferGeometry
  sticker: Sticker
  settings: string
  lower: ResolvedStackLayer[]
  layer: Promise<ResolvedStackLayer>
}

/**
 * Layers already resolved, least recently used first. A request for one
 * sticker resolves the stack under it, so without this the viewer, thumbnails,
 * print check and export each did the lower stickers again. Stickers are
 * replaced, never edited in place, so the object stands for its settings.
 */
const layerMemo: MemoEntry[] = []

function cachedLayer(
  geometry: THREE.BufferGeometry,
  sticker: Sticker,
  settings: string,
  lower: ResolvedStackLayer[],
  resolve: () => Promise<ResolvedStackLayer>,
): Promise<ResolvedStackLayer> {
  const at = layerMemo.findIndex(
    (e) =>
      e.geometry === geometry && e.sticker === sticker && e.settings === settings && sameLayers(e.lower, lower),
  )
  if (at >= 0) {
    const [hit] = layerMemo.splice(at, 1)
    layerMemo.push(hit!)
    return hit!.layer
  }
  const entry: MemoEntry = { geometry, sticker, settings, lower: lower.slice(), layer: resolve() }
  // A failed resolve (an image that didn't decode) is tried again next time.
  entry.layer.catch(() => {
    const i = layerMemo.indexOf(entry)
    if (i >= 0) layerMemo.splice(i, 1)
  })
  layerMemo.push(entry)
  if (layerMemo.length > 2 * cacheRoom()) layerMemo.shift()
  return entry.layer
}

/**
 * A face within this of level shows its top layer only; past it, the edges of
 * the layers below come into view and a mix reads as its blend.
 */
const FLAT_TOP_COS = Math.cos((10 * Math.PI) / 180)

/** The model's lowest point along the build direction: where the bed is. */
function bedHeight(geometry: THREE.BufferGeometry, up: [number, number, number]): number {
  const position = geometry.getAttribute('position')
  let low = Infinity
  for (let i = 0; i < position.count; i++) {
    low = Math.min(low, position.getX(i) * up[0] + position.getY(i) * up[1] + position.getZ(i) * up[2])
  }
  return low
}

/**
 * Per cell, on a flat top: the number (from the bed) of the shell's bottom
 * layer; -1 where the cell isn't one, or there's no layer limit.
 */
function flatFirstLayers(
  geometry: THREE.BufferGeometry,
  sticker: Sticker,
  centers: ReturnType<typeof fieldCellCenters>,
  under: Float32Array,
  print: MixPrintSettings | null | undefined,
): Int32Array {
  const first = new Int32Array(centers.length).fill(-1)
  if (!print) return first
  const [x, y, z] = print.up
  const bed = bedHeight(geometry, print.up)
  // A Flush shell ends at the surface; an On top one starts there.
  const sunk = isInsetSticker(sticker) ? stickerMatchThicknessMm(sticker) : 0
  centers.forEach((center, i) => {
    if (!center) return
    const { c, n } = center
    if (n.x * x + n.y * y + n.z * z < FLAT_TOP_COS) return
    const height = c.x * x + c.y * y + c.z * z - bed + under[i]! - sunk
    first[i] = Math.max(0, Math.round(height / print.layerHeightMm))
  })
  return first
}

/** One sticker's layer over the ones it is printed on (`below`). */
async function resolveOneLayer(options: {
  baseGeometry: THREE.BufferGeometry
  sticker: Sticker
  filaments: Filament[]
  objectFilament: Filament | null
  print?: MixPrintSettings | null
  /** Every lower layer, which this one lifts over. */
  lower: ResolvedStackLayer[]
  /** The ones it is matched over (see layersUnder). */
  below: ResolvedStackLayer[]
}): Promise<ResolvedStackLayer> {
  const { baseGeometry, sticker, filaments, objectFilament, print, lower, below } = options
  const objectColor = objectFilament?.color ?? '#CCCCCC'
  const thicknessMm = stickerMatchThicknessMm(sticker)
  const matchMm = colorMatchMm(sticker, thicknessMm)
  const field = await projectField(baseGeometry, sticker)
  const image = await loadStickerImageData(sticker)
  await yieldToPage()

  const averaged = buildFilamentMixPalette(filaments, MIX_CANDIDATE_LIMIT, {
    objectFilament,
    thicknessMm: matchMm,
  })
  const k = Math.min(MAX_MIX_COLORS, Math.max(filaments.length, sticker.maxColors))
  // The image's color per cell, smoothed when Smoothing is on: what the
  // match reads (and, smoothed, what the mixes are chosen for).
  const smoothing = solidFilamentMix(sticker, averaged, filaments) ? 0 : stickerSmoothing(sticker)
  const cellRgba = cellColors(image, field.gridW, field.gridH, smoothing)
  const centers = fieldCellCenters(field)
  const firstLayers = flatFirstLayers(
    baseGeometry,
    sticker,
    centers,
    isInsetSticker(sticker) ? new Float32Array(centers.length) : cellUnderLifts(field, lower),
    print,
  )
  /** What a mix looks like over `under` in a cell whose first layer is `first`. */
  const lookOf = (mix: FilamentMix, under: string, first: number) =>
    first < 0
      ? apparentOverBase(mix.color, under, mixTd(mix, filaments), matchMm)
      : layeredMixHex({
          components: mix.components,
          filaments,
          underHex: under,
          thicknessMm: matchMm,
          layerHeightMm: print!.layerHeightMm,
          cadence: print!.cadence ?? 'turns',
          firstLayer: first,
          sublayers: print!.sublayers,
        })
  // Mixes are chosen, and named in swatches, by the look most cells have.
  const counts = new Map<number, number>()
  firstLayers.forEach((first, i) => {
    if (cellRgba[i * 4 + 3]! >= 24 && centers[i]) counts.set(first, (counts.get(first) ?? 0) + 1)
  })
  const usual = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1
  const basePalette =
    usual < 0 ? averaged : averaged.map((m) => ({ ...m, apparentColor: lookOf(m, objectColor, usual) }))
  // A single filament chosen for the whole sticker replaces the match.
  const solid = solidFilamentMix(sticker, basePalette, filaments)
  // Blend layers the shell spans at each cell (all of them without a limit).
  const cellLayers = new Uint8Array(field.gridW * field.gridH).fill(UNLIMITED_LAYERS)
  if (print) {
    for (let i = 0; i < cellLayers.length; i++) {
      const center = centers[i]
      if (center) cellLayers[i] = blendLayersAt(matchMm, center.n, print)
    }
  }
  // Mixes are chosen from the cells as they print: a blend only earns a
  // slot where the shell has the layers for it.
  const chosen = solid
    ? [solid]
    : selectMixesForPixels(
        selectionSample(cellRgba, field.gridW, field.gridH),
        basePalette,
        k,
        print ? selectionSampleValues(cellLayers, field.gridW, field.gridH) : undefined,
      )
  // Color pins: cells matched to a pinned color print in its target.
  // Matching still runs over the automatic choice only.
  const { mixes, target: pinTarget } = applyColorPins(
    chosen,
    basePalette,
    solid ? undefined : sticker.colorPins,
    filaments,
  )
  const autoMixCount = chosen.length
  // Mixes that are just the object filament: printed straight on the model
  // they add a raised step in the model's own color and no color at all,
  // so around the picture those cells print nothing (see the cell loop).
  const objectIndex = objectFilament ? filaments.findIndex((f) => f.id === objectFilament.id) : -1
  const objectOnly = mixes.map(
    (m) =>
      objectIndex >= 0 &&
      m.isPure &&
      m.components.length === 1 &&
      m.components[0]!.filamentIndex === objectIndex,
  )

  const mixTds = mixes.map((m) => mixTd(m, filaments))
  const cells: (StackLayerCell | null)[] = new Array(field.gridW * field.gridH).fill(null)
    const printableAt = print ? printableByLayers(mixes.slice(0, autoMixCount)) : null

  // Cells mostly sit over a handful of undercolors and repeat pixel
  // colors: work out each mix's printed look per undercolor once, and the
  // best match per (undercolor, pixel) once. Same arithmetic as before.
  const apparentByUnder = new Map<string, { hex: string; rgb: Rgb; lab: Lab }[]>()
  const apparentOver = (under: string, first: number) => {
    const key = `${under}|${first}`
    let list = apparentByUnder.get(key)
    if (!list) {
      list = mixes.map((m) => {
        const hex = lookOf(m, under, first)
        const rgb = hexToRgb(hex)
        return { hex, rgb, lab: rgbToOklab(rgb) }
      })
      apparentByUnder.set(key, list)
    }
    return list
  }
  // The automatic mixes' looks over an undercolor, in OKLab, for matching.
  const autoLabsByUnder = new Map<string, Lab[]>()
  const autoLabs = (under: string, first: number) => {
    const key = `${under}|${first}`
    let labs = autoLabsByUnder.get(key)
    if (!labs) {
      labs = apparentOver(under, first).slice(0, autoMixCount).map((o) => o.lab)
      autoLabsByUnder.set(key, labs)
    }
    return labs
  }
  // Per undercolor and first layer, keyed by the pixel and the cell's layer count as one number.
  const matchMemo = new Map<string, Map<number, { best: number; final: number }>>()

  // Pass 1: match every cell (pins applied), and remember what it is over.
  const n = field.gridW * field.gridH
  const unders: (string | null)[] = new Array(n).fill(null)
  const finals = new Int32Array(n).fill(-1)
  const bests = new Int32Array(n).fill(-1)
  for (let i = 0; i < n; i++) {
    const o = i * 4
    const a = cellRgba[o + 3]!
    if (a < 24) continue
    const center = centers[i]
    if (!center) continue
    // Inset sits in a pocket of the model: the object filament is under
    // it, or a Flush sticker lower in the stack sunk beneath it.
    const under = undercolorAtPoint(below, center.c, objectColor, center.n)
    const rgba = { r: cellRgba[o]!, g: cellRgba[o + 1]!, b: cellRgba[o + 2]!, a }

    // Every cell with alpha ≥ 24 prints as a full-thickness shell: there is
    // no partial coverage on the part. So match what the artist sees (the
    // pixel over the undercolor, by its alpha) against what the shell
    // really prints (the mix over the undercolor at full coverage).
    const L = cellLayers[i]!
    const memoKey = (((rgba.r << 24) | (rgba.g << 16) | (rgba.b << 8) | rgba.a) >>> 0) * 256 + L
    const first = firstLayers[i]!
    const overKey = `${under}|${first}`
    let memo = matchMemo.get(overKey)
    if (!memo) matchMemo.set(overKey, (memo = new Map()))
    let match = memo.get(memoKey)
    if (!match) {
      const target = rgbToOklab(hexToRgb(coverOver(rgbToHex(rgba), under, rgba.a)))
      const options = autoLabs(under, first)
      // Only mixes this cell's layers can print; any mix if none can.
      const ok = printableAt?.[L]
      const canPrint = ok && ok.some(Boolean) ? ok : null
      const dists = matchDistancesLab(target, options, canPrint)
      let best = 0
      let bestDist = Infinity
      for (let mi = 0; mi < autoMixCount; mi++) {
        if (dists[mi]! < bestDist) {
          bestDist = dists[mi]!
          best = mi
        }
      }
      match = { best, final: pinTarget[best] ?? best }
      memo.set(memoKey, match)
    }
    unders[i] = under
    bests[i] = match.best
    finals[i] = match.final
  }

  // Pass 2: Remove specks. Islands of one printed color under the set
  // area join their neighbor; they take the automatic color most of
  // that neighbor's cells came from, so Colors still adds up.
  const speckMm2 = solid ? 0 : stickerSpeckMm2(sticker)
  if (speckMm2 > 0) {
    // A cell only takes a neighbor's color its layers can print, as in the
    // match. A pin's target is the user's own choice and stays open.
    const byLayers = print ? printableByLayers(mixes) : null
    const pinned = new Set(Array.from(pinTarget).filter((to, from) => to !== from))
    const canTake = (i: number, label: number) => {
      const L = cellLayers[i]!
      // No mix prints here: the match ignored the limit, so this does too.
      if (!byLayers || !printableAt![L]!.some(Boolean)) return true
      return pinned.has(label) || byLayers[L]![label]!
    }
    const looks = mixes.map((m) => rgbToOklab(hexToRgb(m.apparentColor || m.color)))
    const merged = cleanLabels(finals, field, speckMm2, looks, canTake)
    const autoVotes = new Map<number, Map<number, number>>()
    for (let i = 0; i < n; i++) {
      if (finals[i]! < 0) continue
      let votes = autoVotes.get(finals[i]!)
      if (!votes) autoVotes.set(finals[i]!, (votes = new Map()))
      votes.set(bests[i]!, (votes.get(bests[i]!) ?? 0) + 1)
    }
    const autoFor = new Map<number, number>()
    for (const [final, votes] of autoVotes) {
      let top = final
      let most = -1
      for (const [auto, count] of votes) {
        if (count > most) {
          most = count
          top = auto
        }
      }
      autoFor.set(final, top)
    }
    for (let i = 0; i < n; i++) {
      if (merged[i] === finals[i]) continue
      finals[i] = merged[i]!
      bests[i] = autoFor.get(merged[i]!) ?? merged[i]!
    }
  }

  // Pass 3: the cells as they print. Object-filament cells straight on the
  // model are left empty only where they reach the sticker's outside
  // (see objectCellsToLeaveOut); enclosed ones print, so the top stays flat.
  const objectOnModel = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const final = finals[i]!
    if (final < 0 || unders[i] == null || !objectOnly[final]) continue
    const center = centers[i]!
    // Over a lower sticker it always prints: there it covers that sticker's color.
    if (!below.some((L) => sampleResolvedLayerAt(L, center.c, center.n))) objectOnModel[i] = 1
  }
  const leaveOut = objectCellsToLeaveOut(
    objectOnModel,
    Uint8Array.from(finals, (f, i) => (f >= 0 && unders[i] != null ? 1 : 0)),
    field.gridW,
    field.gridH,
  )
  // Colors set to Skip print nothing; by the automatic color, as pins are.
  const autoKeys = solid ? [] : mixes.map((m) => mixKey(m, filaments))
  const skipped = new Map<number, number>()
  for (let i = 0; i < n; i++) {
    const final = finals[i]!
    const under = unders[i]
    if (final < 0 || under == null) continue
    if (leaveOut[i]) continue
    if (colorSkipped(sticker, autoKeys[bests[i]!] ?? null)) {
      skipped.set(bests[i]!, (skipped.get(bests[i]!) ?? 0) + 1)
      continue
    }
    const mix = mixes[final]
    const td = mixTds[final]
    cells[i] = {
      recipeHex: mix.color,
      compositedHex: apparentOver(under, firstLayers[i]!)[final]?.hex ?? under,
      td,
      thicknessMm,
      alpha: cellRgba[i * 4 + 3]!,
      mixIndex: final,
      autoMixIndex: bests[i]!,
    }
  }

  let relief = await loadStickerReliefHeights(sticker, field, image)
  if (!solid && stickerHasColorHeights(sticker)) {
    relief = Float32Array.from(cells, (cell) =>
      colorHeightFraction(sticker, cell ? (autoKeys[cell.autoMixIndex!] ?? null) : null),
    )
  }
  await yieldToPage()
  return finishLayer({ sticker, field, mixes, autoMixCount, cells, relief, skipped }, lower)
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
  /**
   * How the slicer lays a mix's layers (Orca, Bambu). Cells only match mixes
   * their shell has the layers to print. Omit or null = no limit (Prusa).
   */
  print?: MixPrintSettings | null
}): Promise<ResolvedStackLayer[]> {
  makeRoomForStickers(options.stickers.length)
  const { baseGeometry, stickers, filaments, objectFilament, print } = options
  const resolved: ResolvedStackLayer[] = []
  const settings = JSON.stringify([filaments, objectFilament, print ?? null])

  for (const sticker of stickers) {
    resolved.push(
      await cachedLayer(baseGeometry, sticker, settings, resolved, () =>
        resolveOneLayer({
          baseGeometry,
          sticker,
          filaments,
          objectFilament,
          print,
          lower: resolved.slice(),
          below: layersUnder(sticker, resolved),
        }),
      ),
    )
  }

  return applyFlushStackDown(resolved)
}

/**
 * What a sticker is printed over: every lower sticker for On top; for Flush,
 * only the Flush stickers below, which sink under it (an On top sticker
 * stands outside the pocket).
 */
function layersUnder(sticker: Sticker, resolved: ResolvedStackLayer[]): ResolvedStackLayer[] {
  return isInsetSticker(sticker) ? resolved.filter((L) => isInsetSticker(L.sticker)) : resolved
}

/** One sticker's resolved layer, over the stickers below it in the stack. */
export async function resolveStickerLayerInStack(options: {
  baseGeometry: THREE.BufferGeometry
  stickers: Sticker[]
  stickerId: string
  filaments: Filament[]
  objectFilament: Filament | null
  print?: MixPrintSettings | null
}): Promise<ResolvedStackLayer> {
  const { baseGeometry, stickers, stickerId, filaments, objectFilament, print } = options
  const index = stickerIndex(stickers, stickerId)
  if (index < 0) throw new Error('Sticker not in stack')
  const layers = await resolveFilamentStack({
    baseGeometry,
    stickers: stickers.slice(0, stackResolveEnd(stickers, index) + 1),
    filaments,
    objectFilament,
    print,
  })
  return layers[index]!
}

/**
 * PNG data URL of a resolved layer's printed colors, at the image's
 * resolution (or finer, for a few pixels per cell), cell by cell as the
 * export prints them: a printed cell in the color it prints (opaque), a
 * cell the export leaves empty clear, and a cut cell's two halves (smooth
 * color edges, see cellSplits) each in its own color.
 *
 * The image's alpha is already in both: it decides which cells print (≥ the
 * cutoff) and, through the match (the pixel over its undercolor by its
 * alpha), which color they print. Drawing a printed cell at its alpha again
 * made it see-through though it prints solid: the checker's anti-aliased
 * square edges fall on the same rows and columns, so whole rows of cells
 * showed as pale seams. Per-pixel alpha also put visible edges partway
 * through cells, off the walls the viewer and the print put on cell edges.
 */
export async function stackLayerPreviewDataUrl(layer: ResolvedStackLayer): Promise<string> {
  const { field, cells } = layer

  // Only the image's size is read: every pixel is written from its cell.
  const source = await loadImageData(layer.sticker.imageDataUrl)
  // At least a few pixels per cell, so a cut cell's diagonal reads as one.
  const scale = Math.max(
    1,
    Math.min(8, Math.ceil(Math.max((field.gridW * 4) / source.width, (field.gridH * 4) / source.height))),
  )
  const w = source.width * scale
  const h = source.height * scale
  const imageData = new ImageData(w, h)
  const { data } = imageData
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')

  // Cell colors as packed RGBA (0 = not printed), and each column's / row's
  // cell, so the per-pixel loop does no string parsing or division.
  const cellRgba = new Uint32Array(cells.length)
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i]
    if (!cell || cell.alpha < PRINT_ALPHA_MIN) continue
    const { r, g, b } = hexToRgb(cell.compositedHex)
    cellRgba[i] = ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0
  }
  // Pixel centers, as the texture is sampled (field u, v span 0..1 over the grid).
  const colCell = new Int32Array(w)
  for (let px = 0; px < w; px++) {
    colCell[px] = Math.min(field.gridW - 1, Math.floor(((px + 0.5) / w) * field.gridW))
  }

  // A cut cell's far half shows the color it prints in (smooth color edges).
  const splits = layerSplits(layer)
  const colFrac = new Float32Array(w)
  for (let px = 0; px < w; px++) colFrac[px] = ((px + 0.5) / w) * field.gridW - colCell[px]!

  for (let py = 0; py < h; py++) {
    const row = Math.min(field.gridH - 1, Math.floor(((py + 0.5) / h) * field.gridH))
    const rowFrac = ((py + 0.5) / h) * field.gridH - row
    const rowBase = row * field.gridW
    for (let px = 0; px < w; px++) {
      let ci = rowBase + colCell[px]!
      if (splits.from[ci]! >= 0 && triangleAt(splits.diag[ci]!, colFrac[px]!, rowFrac) === splits.cut[ci]) {
        ci = splits.from[ci]!
      }
      const rgba = cellRgba[ci]!
      if (!rgba) continue
      const o = (py * w + px) * 4
      data[o] = rgba >>> 24
      data[o + 1] = (rgba >>> 16) & 255
      data[o + 2] = (rgba >>> 8) & 255
      data[o + 3] = rgba & 255
    }
  }

  ctx.putImageData(imageData, 0, 0)
  return canvas.toDataURL('image/png')
}

const splitsCache = new WeakMap<ResolvedStackLayer, CellSplits>()

/**
 * Smooth color edges for a resolved layer (see cellSplits): the diagonal cuts
 * the export prints and the viewer draws.
 */
export function layerSplits(layer: ResolvedStackLayer): CellSplits {
  const hit = splitsCache.get(layer)
  if (hit) return hit
  const { indices, lifts } = assignmentsForLayer(layer)
  const splits = cellSplits(layer.field.gridW, layer.field.gridH, indices, lifts)
  splitsCache.set(layer, splits)
  return splits
}

/** Mix index per cell (−1 = empty) and its shell lift, for one resolved layer. */
export function assignmentsForLayer(layer: ResolvedStackLayer): {
  indices: Int16Array
  lifts: Float32Array
} {
  const indices = new Int16Array(layer.cells.length)
  for (let i = 0; i < indices.length; i++) {
    const cell = layer.cells[i]
    indices[i] = cell && cell.alpha >= PRINT_ALPHA_MIN ? cell.mixIndex : -1
  }
  return { indices, lifts: layer.lifts }
}

/**
 * Resolve the stack in full color (the GLB export) — samples image colors, composites
 * with estimated TD, for offset-stack textured export / preview lift.
 */
export async function resolveStandardStack(options: {
  baseGeometry: THREE.BufferGeometry
  stickers: Sticker[]
  objectColorHex: string
}): Promise<ResolvedStackLayer[]> {
  makeRoomForStickers(options.stickers.length)
  const { baseGeometry, stickers, objectColorHex } = options
  const resolved: ResolvedStackLayer[] = []

  for (const sticker of stickers) {
    const thicknessMm = stickerMatchThicknessMm(sticker)
    const field = await projectField(baseGeometry, sticker)
    const image = await loadStickerImageData(sticker)
    const cells: (StackLayerCell | null)[] = new Array(field.gridW * field.gridH).fill(null)
    const centers = fieldCellCenters(field)
    const mixes: FilamentMix[] = []
    const below = layersUnder(sticker, resolved)

    for (let gy = 0; gy < field.gridH; gy++) {
      for (let gx = 0; gx < field.gridW; gx++) {
        const u = (gx + 0.5) / field.gridW
        const v = (gy + 0.5) / field.gridH
        const rgba = sampleImageData(image, u, v)
        if (rgba.a < PRINT_ALPHA_MIN) continue

        const center = centers[gy * field.gridW + gx]
        if (!center) continue
        const recipeHex = rgbToHex({ r: rgba.r, g: rgba.g, b: rgba.b })
        const td = estimateTdFromHex(recipeHex)
        const under = undercolorAtPoint(below, center.c, objectColorHex, center.n)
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

    resolved.push(
      finishLayer({ sticker, field, mixes, cells, relief: await loadStickerReliefHeights(sticker, field, image) }, resolved),
    )
  }

  return applyFlushStackDown(resolved)
}

function estimateTdFromHex(hex: string): number {
  return filamentTd({ id: 'x', name: 'x', color: hex, source: 'manual' })
}
