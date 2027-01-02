import { useEffect, useEffectEvent, useState } from 'react'
import type { BufferGeometry } from 'three'
import type { Filament, FilamentMix, SlicerTarget, Sticker } from '../types'
import { qrModuleWarning } from '../lib/qrSticker'
import { hexToRgb } from '../lib/color'
import { afterInputSettles } from '../lib/inputSettle'
import { mixKey } from '../lib/colorPins'
import { foldedCellsFor } from '../lib/projectedStickers'
import {
  checkPrintability,
  hasPrintIssues,
  STEEP_FACE_DOT,
  type PrintCheck,
} from '../lib/printCheck'
import { cellWallThicknessMm, type ResolvedStackLayer } from '../lib/stickerStack'
import { isInsetSticker, stickerInsetMm, stickerMatchThicknessMm } from '../lib/stickerFrame'
import { effectivePrintUp, type StickerFaceSample, type Vec3 } from '../lib/printOrientation'
import {
  cachedStickerLayer,
  filamentRequestKey,
  POSTERIZE_SETTLE_MS,
  stackRequestKey,
} from './usePosterizedImage'
import { PRINT_ALPHA_MIN } from '../lib/limits'
import {
  clampLayerHeight,
  DEFAULT_LAYER_HEIGHT_MM,
  mixPrintKey,
  mixPrintSettingsFor,
  type MixPrintSettings,
} from '../lib/mixLayers'

/** A color the automatic match chose for a sticker, and what it prints as. */
export type StickerColorUse = {
  /** Recipe key of the automatically chosen color (the pin's "from"). */
  key: string
  mix: FilamentMix
  /** How it looks printed (over the object filament / lower stickers). */
  apparentHex: string
  /** Cells the match gave this color. */
  cells: number
  /** Where those cells print now: the pin target, or this color itself. */
  printsAs: { key: string; mix: FilamentMix; apparentHex: string }
}

export type StickerCheck = {
  check: PrintCheck
  /** The sticker lies over a lower sticker somewhere (Level top has an effect). */
  overLower: boolean
  gridW: number
  gridH: number
  /** Per cell: printed color as packed RGB, or −1. For the check image. */
  cellRgb: Int32Array
  /** Colors in use, most cells first. */
  colors: StickerColorUse[]
}

function packHex(hex: string): number {
  const { r, g, b } = hexToRgb(hex)
  return (r << 16) | (g << 8) | b
}

function foldKindOf(sticker: Sticker): 'raise' | 'inset' | undefined {
  if (isInsetSticker(sticker)) return 'inset'
  return 'raise'
}

/**
 * Model thickness per cell measured from the sticker's own pocket top: a
 * Flush sticker sunk under the ones above it (negative lift) starts that much
 * deeper, so its Flush depth leaves that much less behind it.
 */
function flushWallLeft(wallMm: ArrayLike<number>, lifts: ArrayLike<number>): Float32Array {
  const out = new Float32Array(wallMm.length)
  for (let i = 0; i < out.length; i++) out[i] = wallMm[i]! + Math.min(0, lifts[i] ?? 0)
  return out
}

/**
 * How the print is built, for the steep-face blend check: the model's up
 * axis (file coordinates) and whether the slicer prints mixes as alternating
 * layers (Orca, Bambu) rather than as solid slots (Prusa).
 */
export type BuildDirection = {
  up: [number, number, number]
  layeredMixes: boolean
  /** Layer limit on mixes (layered slicers only): see mixLayers.ts. */
  print: MixPrintSettings | null
  /** Slicer layer height (mm), for every slicer: a sticker under one layer rounds. */
  layerHeightMm: number
}

/**
 * The 3MF prints the file's +Z up (the slicer reads it as is, whatever the
 * file type), turned by the print orientation when one is set.
 */
export function buildDirectionFor(
  printUp: Vec3 | null | undefined,
  slicer: SlicerTarget,
  layers: { layerHeightMm: number; sublayers: boolean } = {
    layerHeightMm: DEFAULT_LAYER_HEIGHT_MM,
    sublayers: false,
  },
): BuildDirection {
  return {
    up: effectivePrintUp(printUp),
    layeredMixes: slicer !== 'prusa',
    layerHeightMm: clampLayerHeight(layers.layerHeightMm),
    print: mixPrintSettingsFor({ slicerTarget: slicer, printUp, ...layers }),
  }
}

/** buildDirectionFor with the store's print orientation, slicer and layer settings. */
export function buildDirectionForStore(store: {
  printUp: Vec3 | null
  slicerTarget: SlicerTarget
  layerHeightMm: number
  mixSublayers: boolean
}): BuildDirection {
  return buildDirectionFor(store.printUp, store.slicerTarget, {
    layerHeightMm: store.layerHeightMm,
    sublayers: store.mixSublayers,
  })
}

/** Every sticker's printed cells as surface samples, for scoring print orientations. */
export async function stickerFaceSamples(options: {
  stickers: Sticker[]
  geometry: BufferGeometry
  filaments: Filament[]
  objectFilament: Filament | null
  layeredMixes: boolean
}): Promise<StickerFaceSample[]> {
  const { stickers, geometry, filaments, objectFilament, layeredMixes } = options
  const out: StickerFaceSample[] = []
  for (const sticker of stickers) {
    let layer: ResolvedStackLayer
    try {
      layer = await cachedStickerLayer({ baseGeometry: geometry, stickers, stickerId: sticker.id, filaments, objectFilament })
    } catch {
      continue
    }
    const { field, cells, mixes } = layer
    const area = field.cellW * field.cellH
    for (let i = 0; i < field.gridW * field.gridH; i++) {
      const cell = cells[i]
      const normal = field.hits[i]?.normal
      if (!cell || cell.alpha < PRINT_ALPHA_MIN || !normal) continue
      out.push({
        normal: [normal.x, normal.y, normal.z],
        area,
        mixed: layeredMixes && mixes[cell.mixIndex]?.isPure === false,
      })
    }
  }
  return out
}

/** Per cell: 1 where a mixed color prints on a face steeper than STEEP_FACE_DOT. */
export function steepMixedCells(layer: ResolvedStackLayer, up: [number, number, number]): Uint8Array {
  const { field, cells, mixes } = layer
  const n = field.gridW * field.gridH
  const out = new Uint8Array(n)
  const len = Math.hypot(up[0], up[1], up[2]) || 1
  const [ux, uy, uz] = [up[0] / len, up[1] / len, up[2] / len]
  for (let i = 0; i < n; i++) {
    const cell = cells[i]
    if (!cell || cell.alpha < PRINT_ALPHA_MIN) continue
    if (mixes[cell.mixIndex]?.isPure !== false) continue
    const normal = field.hits[i]?.normal
    if (!normal) continue
    if (Math.abs(normal.x * ux + normal.y * uy + normal.z * uz) < STEEP_FACE_DOT) out[i] = 1
  }
  return out
}

/** Print check and color use from a resolved filament layer. */
export function checkFilamentLayer(
  layer: ResolvedStackLayer,
  filaments: Filament[],
  nozzleMm: number,
  /** Flush stickers: model thickness per cell, to check the pocket's depth against. */
  wallMm?: ArrayLike<number>,
  /** Build direction; without it, steep-face blends aren't checked. */
  build?: BuildDirection,
): StickerCheck {
  const { field, cells, mixes } = layer
  const n = field.gridW * field.gridH
  const regions = new Int16Array(n).fill(-1)
  const cellRgb = new Int32Array(n).fill(-1)
  const autoCount = new Map<number, number>()
  // A representative printed color per (auto, final) pair, for the swatches.
  const autoHex = new Map<number, string>()
  const finalHex = new Map<number, string>()
  const finalOf = new Map<number, number>()
  for (let i = 0; i < n; i++) {
    const cell = cells[i]
    if (!cell || cell.alpha < PRINT_ALPHA_MIN) continue
    regions[i] = cell.mixIndex
    cellRgb[i] = packHex(cell.compositedHex)
    const auto = cell.autoMixIndex ?? cell.mixIndex
    autoCount.set(auto, (autoCount.get(auto) ?? 0) + 1)
    finalOf.set(auto, cell.mixIndex)
    if (!finalHex.has(cell.mixIndex)) finalHex.set(cell.mixIndex, cell.compositedHex)
    if (auto === cell.mixIndex && !autoHex.has(auto)) autoHex.set(auto, cell.compositedHex)
  }

  const colors: StickerColorUse[] = []
  for (const [auto, count] of autoCount) {
    const mix = mixes[auto]
    const key = mix ? mixKey(mix, filaments) : null
    if (!mix || !key) continue
    const final = finalOf.get(auto) ?? auto
    const finalMix = mixes[final] ?? mix
    colors.push({
      key,
      mix,
      apparentHex: autoHex.get(auto) ?? mix.apparentColor,
      cells: count,
      printsAs: {
        key: mixKey(finalMix, filaments) ?? key,
        mix: finalMix,
        apparentHex: finalHex.get(final) ?? finalMix.apparentColor,
      },
    })
  }
  // Skipped colors have no cells, but stay listed so they can come back.
  for (const [auto, count] of layer.skipped ?? []) {
    const mix = mixes[auto]
    const key = mix ? mixKey(mix, filaments) : null
    if (!mix || !key) continue
    colors.push({ key, mix, apparentHex: mix.apparentColor, cells: count, printsAs: { key, mix, apparentHex: mix.apparentColor } })
  }
  colors.sort((a, b) => b.cells - a.cells)

  const check = checkPrintability(
    {
      gridW: field.gridW,
      gridH: field.gridH,
      cellW: field.cellW,
      cellH: field.cellH,
      regions,
      wallMm: wallMm && flushWallLeft(wallMm, layer.lifts),
      folded: foldedCellsFor(field, layer.sticker, layer.lifts),
      steepMixed: build?.layeredMixes ? steepMixedCells(layer, build.up) : undefined,
    },
    nozzleMm,
    {
      colors: true,
      flushDepthMm: wallMm && isInsetSticker(layer.sticker) ? stickerInsetMm(layer.sticker) : undefined,
      foldKind: foldKindOf(layer.sticker),
      depthMm: stickerMatchThicknessMm(layer.sticker),
      layerHeightMm: build?.layerHeightMm,
    },
  )
  const { sticker } = layer
  const qr = sticker.qr && qrModuleWarning(sticker.qr, sticker.width, sticker.height, nozzleMm)
  if (qr) check.qr = qr
  return { check, overLower: !!layer.overLower, gridW: field.gridW, gridH: field.gridH, cellRgb, colors }
}

type CheckOptions = {
  sticker: Sticker
  stickers: Sticker[]
  geometry: BufferGeometry
  filaments: Filament[]
  objectFilament: Filament | null
  nozzleMm: number
  build?: BuildDirection
}

/** One sticker's check, now (no settle delay). */
export async function computeStickerCheck(options: CheckOptions): Promise<StickerCheck> {
  const { sticker, stickers, geometry, filaments, objectFilament, nozzleMm, build } = options
  const layer = await cachedStickerLayer({
    baseGeometry: geometry,
    stickers,
    stickerId: sticker.id,
    filaments,
    objectFilament,
    print: build?.print,
  })
  // Flush stickers are cut into the model in the 3MF: check what's left behind.
  const wallMm = isInsetSticker(sticker) ? cellWallThicknessMm(geometry, layer.field) : undefined
  return checkFilamentLayer(layer, filaments, nozzleMm, wallMm, build)
}

/** Names of stickers whose print check finds problems (for the export status). */
export async function stickersWithPrintIssues(
  options: Omit<CheckOptions, 'sticker'>,
): Promise<string[]> {
  const names: string[] = []
  for (const sticker of options.stickers) {
    try {
      const result = await computeStickerCheck({ ...options, sticker })
      if (hasPrintIssues(result.check)) names.push(sticker.name)
    } catch {
      // A check that can't run never blocks an export.
    }
  }
  return names
}

/**
 * Printability check (and the colors in use) for one
 * sticker, on the same cells the preview and export use. Null until the
 * model has loaded and the first result is in.
 */
export function useStickerCheck(options: {
  sticker: Sticker | null
  stickers: Sticker[]
  geometry: BufferGeometry | null
  filaments: Filament[]
  objectFilament: Filament | null
  nozzleMm: number
  build?: BuildDirection
}): StickerCheck | null {
  const { sticker, stickers, geometry, filaments, objectFilament, nozzleMm, build } = options
  const buildKey = build
    ? `${build.up.join(',')}:${build.layeredMixes ? 1 : 0}:${build.layerHeightMm}:${mixPrintKey(build.print)}`
    : '-'
  const key =
    sticker && geometry
      ? `${nozzleMm}::${buildKey}::${stackRequestKey(stickers, sticker.id, geometry)}::${filamentRequestKey(
          filaments,
          objectFilament,
        )}`
      : null
  const stickerId = sticker?.id ?? null
  const [result, setResult] = useState<{ key: string; id: string; value: StickerCheck } | null>(
    null,
  )

  const run = useEffectEvent(async (): Promise<StickerCheck | null> => {
    if (!sticker || !geometry) return null
    return computeStickerCheck({ ...options, sticker, geometry })
  })

  useEffect(() => {
    if (!key || !stickerId) return
    const id = stickerId
    let cancelled = false
    const cancelTimer = afterInputSettles(() => {
      void run()
        .then((value) => {
          if (!cancelled && value) setResult({ key, id, value })
        })
        .catch(() => undefined)
    }, POSTERIZE_SETTLE_MS)
    return () => {
      cancelled = true
      cancelTimer()
    }
  }, [key, stickerId])

  if (!key || !result) return null
  // Keep the last result for this sticker while a new one is on its way.
  return result.id === stickerId ? result.value : null
}
