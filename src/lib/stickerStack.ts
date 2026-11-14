import * as THREE from 'three'
import type { Filament, FilamentMix, Sticker } from '../types'
import {
  apparentOverBaseWithAlpha,
  buildFilamentMixPalette,
  colorDistance,
  filamentTd,
  hexToRgb,
  loadImage,
  mixEffectiveTd,
  rgbToHex,
  selectMixesForImage,
} from './color'
import {
  computeLogmapChart,
  fillProjectionFieldFromLogmap,
} from './logmapStickerPreview'
import {
  projectStickerField,
  projectionFrame,
  stickerProjectionRes,
  type ProjectionField,
} from './stickerProjection'
import { stickerMatchThicknessMm } from './stickerFrame'

async function projectField(
  baseGeometry: THREE.BufferGeometry,
  sticker: Sticker,
): Promise<ProjectionField> {
  const { gridW, gridH } = stickerProjectionRes(sticker)
  const field = projectStickerField(baseGeometry, sticker, gridW, gridH)
  try {
    const chart = await computeLogmapChart(baseGeometry, sticker)
    if (chart) fillProjectionFieldFromLogmap(field, chart, baseGeometry)
  } catch {
    // Keep planar field.
  }
  return field
}

/** Air gap between stacked sticker shells (mm). */
export const STACK_GAP_MM = 0.02

/** How far a surface point may sit off a lower sticker's plane and still count as overlap. */
export const STACK_PLANE_SLOP_MM = 2.5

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

/**
 * Map a mesh-local point into a sticker's plane UV.
 * Returns null when outside the sticker rectangle or too far off-plane.
 */
export function worldPointToStickerUv(
  sticker: Sticker,
  point: THREE.Vector3,
  planeSlopMm = STACK_PLANE_SLOP_MM,
): { u: number; v: number; planeDist: number } | null {
  const frame = projectionFrame(sticker)
  const delta = point.clone().sub(frame.origin)
  const planeDist = delta.dot(frame.z)
  if (Math.abs(planeDist) > planeSlopMm) return null
  const u = 0.5 + delta.dot(frame.x) / Math.max(frame.width, 1e-6)
  const v = 0.5 + delta.dot(frame.y) / Math.max(frame.height, 1e-6)
  if (u < 0 || u > 1 || v < 0 || v > 1) return null
  return { u, v, planeDist }
}

/** Stickers below `index` in array order (lower index = bottom). */
export function stickersBelow(stickers: Sticker[], index: number): Sticker[] {
  if (index <= 0) return []
  return stickers.slice(0, index)
}

export function stickerIndex(stickers: Sticker[], id: string): number {
  return stickers.findIndex((s) => s.id === id)
}

/**
 * Sample a resolved layer at a world point via the layer's projection field
 * (preferred) or plane UV fallback.
 */
export function sampleResolvedLayerAt(
  layer: ResolvedStackLayer,
  point: THREE.Vector3,
): StackLayerCell | null {
  const { field } = layer
  const uv = worldPointToStickerUv(layer.sticker, point)
  if (!uv) return null

  const gx = Math.min(field.gridW - 1, Math.max(0, Math.floor(uv.u * field.gridW)))
  const gy = Math.min(field.gridH - 1, Math.max(0, Math.floor(uv.v * field.gridH)))
  const cell = layer.cells[gy * field.gridW + gx]
  if (!cell || cell.alpha < 24) return null
  return cell
}

/** Undercolor at a point: composited appearance of the topmost covering lower layer. */
export function undercolorAtPoint(
  lowerLayers: ResolvedStackLayer[],
  point: THREE.Vector3,
  objectColorHex: string,
): string {
  for (let i = lowerLayers.length - 1; i >= 0; i--) {
    const cell = sampleResolvedLayerAt(lowerLayers[i], point)
    if (cell) return cell.compositedHex
  }
  return objectColorHex
}

/** Outward shell lift (mm) from all lower stickers covering this point. */
export function stackLiftAtPoint(
  lowerLayers: ResolvedStackLayer[],
  point: THREE.Vector3,
): number {
  let lift = 0
  for (const layer of lowerLayers) {
    const cell = sampleResolvedLayerAt(layer, point)
    if (!cell) continue
    lift += cell.thicknessMm + STACK_GAP_MM
  }
  return lift
}

/** Mean stack lift over opaque field hits (for preview decal offset). */
export function averageStackLift(
  field: ProjectionField,
  lowerLayers: ResolvedStackLayer[],
): number {
  if (lowerLayers.length === 0) return 0
  let sum = 0
  let n = 0
  for (const hit of field.hits) {
    if (!hit) continue
    const lift = stackLiftAtPoint(lowerLayers, hit.point)
    if (lift > 0) {
      sum += lift
      n++
    }
  }
  return n > 0 ? sum / n : 0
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
}): Promise<ResolvedStackLayer[]> {
  const { baseGeometry, stickers, filaments, objectFilament } = options
  const objectColor = objectFilament?.color ?? '#CCCCCC'
  const resolved: ResolvedStackLayer[] = []

  for (let si = 0; si < stickers.length; si++) {
    const sticker = stickers[si]
    const thicknessMm = stickerMatchThicknessMm(sticker)
    const field = await projectField(baseGeometry, sticker)
    const image = await loadImageData(sticker.imageDataUrl)

    const basePalette = buildFilamentMixPalette(filaments, 32, {
      objectFilament,
      thicknessMm,
    })
    const k = Math.min(32, Math.max(filaments.length, sticker.maxColors))
    const mixes = await selectMixesForImage(sticker.imageDataUrl, basePalette, k)

    const cells: (StackLayerCell | null)[] = new Array(field.gridW * field.gridH).fill(null)
    const cols = field.gridW + 1

    for (let gy = 0; gy < field.gridH; gy++) {
      for (let gx = 0; gx < field.gridW; gx++) {
        const u = (gx + 0.5) / field.gridW
        const v = (gy + 0.5) / field.gridH
        const rgba = sampleImageData(image, u, v)
        if (rgba.a < 24) continue

        const corners = [
          field.hits[gy * cols + gx],
          field.hits[gy * cols + gx + 1],
          field.hits[(gy + 1) * cols + gx],
          field.hits[(gy + 1) * cols + gx + 1],
        ].filter(Boolean) as { point: THREE.Vector3 }[]
        if (corners.length < 3) continue

        const point = new THREE.Vector3()
        for (const c of corners) point.add(c.point)
        point.multiplyScalar(1 / corners.length)

        const under = undercolorAtPoint(resolved, point, objectColor)

        let best = 0
        let bestDist = Infinity
        const target = { r: rgba.r, g: rgba.g, b: rgba.b }
        for (let mi = 0; mi < mixes.length; mi++) {
          const apparent = apparentOverBaseWithAlpha(
            mixes[mi].color,
            under,
            mixTd(mixes[mi], filaments),
            thicknessMm,
            rgba.a,
          )
          const d = colorDistance(target, hexToRgb(apparent))
          if (d < bestDist) {
            bestDist = d
            best = mi
          }
        }

        const mix = mixes[best]
        const td = mixTd(mix, filaments)
        const compositedHex = apparentOverBaseWithAlpha(
          mix.color,
          under,
          td,
          thicknessMm,
          rgba.a,
        )
        cells[gy * field.gridW + gx] = {
          recipeHex: mix.color,
          compositedHex,
          td,
          thicknessMm,
          alpha: rgba.a,
          mixIndex: best,
        }
      }
    }

    resolved.push({ sticker, field, mixes, cells })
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
}): Promise<string> {
  const { baseGeometry, stickers, stickerId, filaments, objectFilament } = options
  const index = stickerIndex(stickers, stickerId)
  if (index < 0) throw new Error('Sticker not in stack')

  // Resolve only up through this sticker
  const slice = stickers.slice(0, index + 1)
  const layers = await resolveFilamentStack({
    baseGeometry,
    stickers: slice,
    filaments,
    objectFilament,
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

/**
 * Given a fully resolved stack, return mix indices + lifts for one layer
 * (lifts require the lower layers list).
 */
export function assignmentsForLayer(
  layer: ResolvedStackLayer,
  lowerLayers: ResolvedStackLayer[],
): { indices: Int16Array; lifts: Float32Array } {
  const { field, cells } = layer
  const n = field.gridW * field.gridH
  const indices = new Int16Array(n)
  const lifts = new Float32Array(n)
  const cols = field.gridW + 1

  for (let gy = 0; gy < field.gridH; gy++) {
    for (let gx = 0; gx < field.gridW; gx++) {
      const i = gy * field.gridW + gx
      const cell = cells[i]
      if (!cell || cell.alpha < 24) {
        indices[i] = -1
        continue
      }
      indices[i] = cell.mixIndex

      const corners = [
        field.hits[gy * cols + gx],
        field.hits[gy * cols + gx + 1],
        field.hits[(gy + 1) * cols + gx],
        field.hits[(gy + 1) * cols + gx + 1],
      ].filter(Boolean) as { point: THREE.Vector3 }[]
      if (corners.length === 0) {
        lifts[i] = 0
        continue
      }
      const point = new THREE.Vector3()
      for (const c of corners) point.add(c.point)
      point.multiplyScalar(1 / corners.length)
      lifts[i] = stackLiftAtPoint(lowerLayers, point)
    }
  }

  return { indices, lifts }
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
    const cols = field.gridW + 1
    const mixes: FilamentMix[] = []

    for (let gy = 0; gy < field.gridH; gy++) {
      for (let gx = 0; gx < field.gridW; gx++) {
        const u = (gx + 0.5) / field.gridW
        const v = (gy + 0.5) / field.gridH
        const rgba = sampleImageData(image, u, v)
        if (rgba.a < 24) continue

        const corners = [
          field.hits[gy * cols + gx],
          field.hits[gy * cols + gx + 1],
          field.hits[(gy + 1) * cols + gx],
          field.hits[(gy + 1) * cols + gx + 1],
        ].filter(Boolean) as { point: THREE.Vector3 }[]
        if (corners.length < 3) continue

        const point = new THREE.Vector3()
        for (const c of corners) point.add(c.point)
        point.multiplyScalar(1 / corners.length)

        const recipeHex = rgbToHex({ r: rgba.r, g: rgba.g, b: rgba.b })
        const td = estimateTdFromHex(recipeHex)
        const under = undercolorAtPoint(resolved, point, objectColorHex)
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

    resolved.push({ sticker, field, mixes, cells })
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
