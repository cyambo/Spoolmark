import type { Filament, Sticker } from '../types'
import {
  colorDistance,
  hexToRgb,
  linearToRgb,
  loadImage,
  nearestColorIndex,
  rgbToHex,
  rgbToLinear,
  type Rgb,
} from './color'

export type LightingMode = 'front' | 'back'

export interface StackOptions {
  layerHeightMm: number
  maxLayers: number
  lighting: LightingMode
  /** Beam width for the layer search */
  beam?: number
}

export interface StackRun {
  filamentIndex: number
  layers: number
  thicknessMm: number
}

export interface StackRecipe {
  /** Filament index per printed layer, bottom → top */
  layerIndices: number[]
  runs: StackRun[]
  predicted: Rgb
  distance: number
}

export interface StackPixel {
  recipe: StackRecipe | null
}

const DEFAULT_TD = 4
/** HueForge: TD is the thickness that blocks ~95% of transmitted light. */
const TD_TRANSMISSION = 0.05

export function effectiveTd(td: number | undefined, _lighting?: LightingMode): number {
  const raw = typeof td === 'number' && td > 0 ? td : DEFAULT_TD
  return Math.max(0.04, raw)
}

/** Remaining light after `thicknessMm` of a filament with the given TD. */
export function transmission(thicknessMm: number, tdEffective: number): number {
  if (thicknessMm <= 0) return 1
  return TD_TRANSMISSION ** (thicknessMm / tdEffective)
}

export function layerOpacity(thicknessMm: number, tdEffective: number): number {
  return 1 - transmission(thicknessMm, tdEffective)
}

/**
 * HueForge-style mix: linear-light blend.
 * Backlit = single pass. Front-lit = round-trip (T²), which is why one TD still works.
 */
export function blendLayer(
  below: Rgb,
  filament: Rgb,
  thicknessMm: number,
  tdEffective: number,
  lighting: LightingMode = 'back',
): Rgb {
  const T = transmission(thicknessMm, tdEffective)
  const pass = lighting === 'front' ? T * T : T
  const absorb = 1 - pass
  const under = rgbToLinear(below)
  const coat = rgbToLinear(filament)
  return linearToRgb({
    r: coat.r * absorb + under.r * pass,
    g: coat.g * absorb + under.g * pass,
    b: coat.b * absorb + under.b * pass,
  })
}

export function compactRuns(layerIndices: number[], layerHeightMm: number): StackRun[] {
  const runs: StackRun[] = []
  for (const index of layerIndices) {
    const last = runs[runs.length - 1]
    if (last && last.filamentIndex === index) {
      last.layers += 1
      last.thicknessMm += layerHeightMm
    } else {
      runs.push({ filamentIndex: index, layers: 1, thicknessMm: layerHeightMm })
    }
  }
  return runs
}

export function predictColor(
  base: Rgb,
  layerIndices: number[],
  filaments: Filament[],
  options: StackOptions,
): Rgb {
  let color = base
  const h = options.layerHeightMm
  for (const index of layerIndices) {
    const filament = filaments[index]
    if (!filament) continue
    color = blendLayer(
      color,
      hexToRgb(filament.color),
      h,
      effectiveTd(filament.td, options.lighting),
      options.lighting,
    )
  }
  return color
}

/**
 * Beam-search a short stack of `layerHeightMm` slices that best matches `target`
 * when viewed over `base` (the model body).
 */
export function solveStack(
  target: Rgb,
  base: Rgb,
  filaments: Filament[],
  options: StackOptions,
): StackRecipe {
  const height = Math.max(0.04, options.layerHeightMm)
  const maxLayers = Math.max(0, Math.min(16, Math.round(options.maxLayers)))
  const beamWidth = Math.max(2, options.beam ?? 6)

  type Node = { color: Rgb; layers: number[]; dist: number }
  let beam: Node[] = [{ color: base, layers: [], dist: colorDistance(base, target) }]

  for (let step = 0; step < maxLayers; step++) {
    const candidates: Node[] = []
    for (const node of beam) {
      candidates.push(node)
      for (let i = 0; i < filaments.length; i++) {
        const filament = filaments[i]
        const color = blendLayer(
          node.color,
          hexToRgb(filament.color),
          height,
          effectiveTd(filament.td, options.lighting),
          options.lighting,
        )
        candidates.push({
          color,
          layers: [...node.layers, i],
          dist: colorDistance(color, target),
        })
      }
    }
    candidates.sort((a, b) => a.dist - b.dist || a.layers.length - b.layers.length)
    const uniq: Node[] = []
    const seen = new Set<string>()
    for (const node of candidates) {
      const key = `${node.layers.join('.')}|${Math.round(node.color.r)},${Math.round(node.color.g)},${Math.round(node.color.b)}`
      if (seen.has(key)) continue
      seen.add(key)
      uniq.push(node)
      if (uniq.length >= beamWidth) break
    }
    beam = uniq
  }

  const best = beam[0]
  return {
    layerIndices: best.layers,
    runs: compactRuns(best.layers, height),
    predicted: best.color,
    distance: best.dist,
  }
}

export async function sampleStickerGrid(
  imageDataUrl: string,
  gridW: number,
  gridH: number,
): Promise<{ rgb: Rgb; alpha: number }[]> {
  const img = await loadImage(imageDataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = gridW
  canvas.height = gridH
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(img, 0, 0, gridW, gridH)
  const { data } = ctx.getImageData(0, 0, gridW, gridH)
  const cells: { rgb: Rgb; alpha: number }[] = []
  for (let i = 0; i < gridW * gridH; i++) {
    const o = i * 4
    cells.push({
      rgb: { r: data[o], g: data[o + 1], b: data[o + 2] },
      alpha: data[o + 3],
    })
  }
  return cells
}

export async function stackStickerGrid(
  imageDataUrl: string,
  filaments: Filament[],
  baseHex: string,
  gridW: number,
  gridH: number,
  options: StackOptions,
  maxRecipes = 24,
): Promise<(StackRecipe | null)[]> {
  const cells = await sampleStickerGrid(imageDataUrl, gridW, gridH)
  const base = hexToRgb(baseHex)
  const cache = new Map<string, StackRecipe>()
  const result: (StackRecipe | null)[] = new Array(cells.length)

  const bucket = (rgb: Rgb) =>
    `${Math.round(rgb.r / 12) * 12},${Math.round(rgb.g / 12) * 12},${Math.round(rgb.b / 12) * 12}`

  const counts = new Map<string, number>()
  for (const cell of cells) {
    if (cell.alpha < 24) continue
    const key = bucket(cell.rgb)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const allowed = new Set(
    [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxRecipes)
      .map(([key]) => key),
  )

  const allowedRgbs = [...allowed].map((key) => {
    const [r, g, b] = key.split(',').map(Number)
    return { r, g, b }
  })

  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i]
    if (cell.alpha < 24) {
      result[i] = null
      continue
    }
    let key = bucket(cell.rgb)
    if (!allowed.has(key) && allowedRgbs.length) {
      const nearest = allowedRgbs[nearestColorIndex(cell.rgb, allowedRgbs)]
      key = bucket(nearest)
    }
    let recipe = cache.get(key)
    if (!recipe) {
      recipe = solveStack(cell.rgb, base, filaments, options)
      cache.set(key, recipe)
    }
    result[i] = recipe
  }
  return result
}

export async function renderStackPreview(
  imageDataUrl: string,
  filaments: Filament[],
  baseHex: string,
  options: StackOptions,
  gridW = 32,
  gridH = 32,
): Promise<string> {
  const recipes = await stackStickerGrid(
    imageDataUrl,
    filaments,
    baseHex,
    gridW,
    gridH,
    options,
  )
  const canvas = document.createElement('canvas')
  canvas.width = gridW
  canvas.height = gridH
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  const img = ctx.createImageData(gridW, gridH)
  for (let i = 0; i < recipes.length; i++) {
    const recipe = recipes[i]
    const o = i * 4
    if (!recipe) {
      img.data[o + 3] = 0
      continue
    }
    const hex = rgbToHex(recipe.predicted)
    const rgb = hexToRgb(hex)
    img.data[o] = rgb.r
    img.data[o + 1] = rgb.g
    img.data[o + 2] = rgb.b
    img.data[o + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return canvas.toDataURL('image/png')
}

export function describeRecipe(recipe: StackRecipe, filaments: Filament[]): string {
  if (recipe.runs.length === 0) return 'Base only (no extra layers)'
  return recipe.runs
    .map((run) => {
      const name = filaments[run.filamentIndex]?.name ?? `#${run.filamentIndex}`
      return `${name} ${run.thicknessMm.toFixed(2)} mm`
    })
    .join(' → ')
}

export function stackHeightMm(recipe: StackRecipe | null, layerHeightMm: number): number {
  if (!recipe) return 0
  return recipe.layerIndices.length * layerHeightMm
}

export function stickerStackOptions(sticker: Sticker): StackOptions {
  return {
    layerHeightMm: sticker.layerHeightMm ?? 0.08,
    maxLayers: sticker.maxLayers ?? 8,
    lighting: sticker.lighting ?? 'front',
  }
}

export function stickerUsesStack(sticker: Sticker): boolean {
  const match = sticker.matchMode ?? 'stack'
  return match === 'stack' && (sticker.mode === 'color' || sticker.mode === 'combined')
}
