/**
 * Flat previews of how an image prints, before it is placed: the colour
 * pick that opens when a sticker image is added. Each variant is the image
 * on a flat grid of print cells at the size it will be placed, matched over
 * the object filament with the same steps the stack resolve takes (Smoothing,
 * mix choice, match, Remove specks), plus the print check's speck count.
 */
import type { Filament, FilamentMix } from '../types'
import {
  apparentOverBase,
  buildFilamentMixPalette,
  coverOver,
  hexToRgb,
  matchDistancesLab,
  MIX_CANDIDATE_LIMIT,
  mixEffectiveTd,
  rgbToHex,
  rgbToOklab,
  selectMixesForPixels,
} from './color'
import { cellColors, cleanLabels, selectionSample } from './cellColors'
import { checkPrintability, hasPrintIssues, type PrintCheck } from './printCheck'
import { stickerProjectionRes } from './stickerProjection'
import { MAX_MIX_COLORS } from './limits'
import { printableByLayers, UNLIMITED_LAYERS } from './mixLayers'

export type ColourPreviewSettings = {
  maxColors: number
  smoothing: number
  speckMm2: number
}

export type ColourPreview = {
  gridW: number
  gridH: number
  /** Per cell: printed colour as RGBA (alpha 0 where nothing prints). */
  rgba: Uint8ClampedArray
  /** Colours that print (cells of the object filament on the model don't). */
  colours: number
  check: PrintCheck
  clean: boolean
}

/**
 * Mix colours presets the pick offers: the filaments alone, then about 8, 16
 * and 32 colours, within what the filaments can mix to. Distinct, ascending.
 */
export function colourPresets(filamentCount: number, paletteSize: number): number[] {
  const min = Math.max(1, filamentCount)
  const max = Math.max(min, Math.min(MAX_MIX_COLORS, paletteSize))
  const out = new Set<number>()
  for (const n of [min, 8, 16, 32]) out.add(Math.max(min, Math.min(max, n)))
  return [...out].sort((a, b) => a - b)
}

export async function colourPreview(options: {
  image: { width: number; height: number; data: ArrayLike<number> }
  filaments: Filament[]
  objectFilament: Filament | null
  thicknessMm: number
  widthMm: number
  heightMm: number
  cellMm: number
  nozzleMm: number
  settings: ColourPreviewSettings
  /**
   * Blend layers every cell has (the sticker isn't on the model yet, so one
   * count for all: see blendLayersAt). Omit = no limit.
   */
  layers?: number
}): Promise<ColourPreview> {
  const { image, filaments, objectFilament, thicknessMm, widthMm, heightMm, cellMm, settings } =
    options
  const { gridW, gridH } = stickerProjectionRes({ width: widthMm, height: heightMm, cellMm })
  const n = gridW * gridH
  const objectColor = objectFilament?.color ?? '#CCCCCC'
  const palette = buildFilamentMixPalette(filaments, MIX_CANDIDATE_LIMIT, {
    objectFilament,
    thicknessMm,
  })
  const k = Math.min(MAX_MIX_COLORS, Math.max(filaments.length, settings.maxColors))
  const cells = cellColors(image, gridW, gridH, settings.smoothing)
  const sample = selectionSample(cells, gridW, gridH)
  const L = Math.max(1, Math.min(UNLIMITED_LAYERS, Math.round(options.layers ?? UNLIMITED_LAYERS)))
  const limited = L < UNLIMITED_LAYERS
  const mixes: FilamentMix[] = selectMixesForPixels(
    sample,
    palette,
    k,
    limited ? new Uint8Array(sample.length / 4).fill(L) : undefined,
  )
  // Only mixes the layers can print (all of them if none can).
  const ok = limited ? printableByLayers(mixes)[L]! : null
  const canPrint = ok && ok.some(Boolean) ? ok : null
  const looks = mixes.map((m) => {
    const hex = apparentOverBase(m.color, objectColor, mixEffectiveTd(m.components, filaments), thicknessMm)
    return { hex, rgb: hexToRgb(hex) }
  })
  const objectIndex = objectFilament ? filaments.findIndex((f) => f.id === objectFilament.id) : -1
  const objectOnly = mixes.map(
    (m) => objectIndex >= 0 && m.isPure && m.components[0]!.filamentIndex === objectIndex,
  )

  const lookLabs = looks.map((l) => rgbToOklab(l.rgb))
  let labels: Int32Array<ArrayBufferLike> = new Int32Array(n).fill(-1)
  const memo = new Map<number, number>()
  for (let i = 0; i < n; i++) {
    const o = i * 4
    const a = cells[o + 3]!
    if (a < 24) continue
    const key = ((cells[o]! << 24) | (cells[o + 1]! << 16) | (cells[o + 2]! << 8) | a) >>> 0
    let best = memo.get(key)
    if (best == null) {
      const target = rgbToOklab(
        hexToRgb(coverOver(rgbToHex({ r: cells[o]!, g: cells[o + 1]!, b: cells[o + 2]! }), objectColor, a)),
      )
      const dists = matchDistancesLab(target, lookLabs, canPrint)
      let bestDist = Infinity
      best = 0
      for (let mi = 0; mi < looks.length; mi++) {
        if (dists[mi]! < bestDist) {
          bestDist = dists[mi]!
          best = mi
        }
      }
      memo.set(key, best)
    }
    labels[i] = best
  }
  const cellW = widthMm / gridW
  const cellH = heightMm / gridH
  labels = cleanLabels(
    labels,
    { gridW, gridH, cellW, cellH },
    settings.speckMm2,
    lookLabs,
  )

  const rgba = new Uint8ClampedArray(n * 4)
  const regions = new Int16Array(n).fill(-1)
  const used = new Set<number>()
  for (let i = 0; i < n; i++) {
    const l = labels[i]!
    if (l < 0 || objectOnly[l]) continue
    const { r, g, b } = looks[l]!.rgb
    rgba.set([r, g, b, 255], i * 4)
    regions[i] = l
    used.add(l)
  }
  const check = checkPrintability(
    { gridW, gridH, cellW, cellH, regions },
    options.nozzleMm,
    { colors: true },
  )
  return { gridW, gridH, rgba, colours: used.size, check, clean: !hasPrintIssues(check) }
}
