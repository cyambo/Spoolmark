import { useEffect, useEffectEvent, useState } from 'react'
import type { BufferGeometry } from 'three'
import type { Filament, FilamentMix, Sticker } from '../types'
import { hexToRgb } from '../lib/color'
import { afterInputSettles } from '../lib/inputSettle'
import { mixKey } from '../lib/colorPins'
import { foldedCellsFor } from '../lib/projectedStickers'
import { checkPrintability, hasPrintIssues, type PrintCheck } from '../lib/printCheck'
import { cellWallThicknessMm, type ResolvedStackLayer } from '../lib/stickerStack'
import { isInsetSticker, stickerInsetMm } from '../lib/stickerFrame'
import {
  cachedStickerLayer,
  filamentRequestKey,
  POSTERIZE_SETTLE_MS,
  stackRequestKey,
} from './usePosterizedImage'
import { PRINT_ALPHA_MIN } from '../lib/limits'

/** A colour the automatic match chose for a sticker, and what it prints as. */
export type StickerColorUse = {
  /** Recipe key of the automatically chosen colour (the pin's "from"). */
  key: string
  mix: FilamentMix
  /** How it looks printed (over the object filament / lower stickers). */
  apparentHex: string
  /** Cells the match gave this colour. */
  cells: number
  /** Where those cells print now: the pin target, or this colour itself. */
  printsAs: { key: string; mix: FilamentMix; apparentHex: string }
}

export type StickerCheck = {
  check: PrintCheck
  /** The sticker lies over a lower sticker somewhere (Level top has an effect). */
  overLower: boolean
  gridW: number
  gridH: number
  /** Per cell: printed colour as packed RGB, or −1. For the check image. */
  cellRgb: Int32Array
  /** Colours in use, most cells first. */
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

/** Print check and colour use from a resolved filament layer. */
export function checkFilamentLayer(
  layer: ResolvedStackLayer,
  filaments: Filament[],
  nozzleMm: number,
  /** Flush stickers: model thickness per cell, to check the pocket's depth against. */
  wallMm?: ArrayLike<number>,
): StickerCheck {
  const { field, cells, mixes } = layer
  const n = field.gridW * field.gridH
  const regions = new Int16Array(n).fill(-1)
  const cellRgb = new Int32Array(n).fill(-1)
  const autoCount = new Map<number, number>()
  // A representative printed colour per (auto, final) pair, for the swatches.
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
    },
    nozzleMm,
    {
      colors: true,
      flushDepthMm: wallMm && isInsetSticker(layer.sticker) ? stickerInsetMm(layer.sticker) : undefined,
      foldKind: foldKindOf(layer.sticker),
    },
  )
  return { check, overLower: !!layer.overLower, gridW: field.gridW, gridH: field.gridH, cellRgb, colors }
}

type CheckOptions = {
  sticker: Sticker
  stickers: Sticker[]
  geometry: BufferGeometry
  filaments: Filament[]
  objectFilament: Filament | null
  nozzleMm: number
}

/** One sticker's check, now (no settle delay). */
export async function computeStickerCheck(options: CheckOptions): Promise<StickerCheck> {
  const { sticker, stickers, geometry, filaments, objectFilament, nozzleMm } = options
  const layer = await cachedStickerLayer({
    baseGeometry: geometry,
    stickers,
    stickerId: sticker.id,
    filaments,
    objectFilament,
  })
  // Flush stickers are cut into the model in the 3MF: check what's left behind.
  const wallMm = isInsetSticker(sticker) ? cellWallThicknessMm(geometry, layer.field) : undefined
  return checkFilamentLayer(layer, filaments, nozzleMm, wallMm)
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
 * Printability check (and the colours in use) for one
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
}): StickerCheck | null {
  const { sticker, stickers, geometry, filaments, objectFilament, nozzleMm } = options
  const key =
    sticker && geometry
      ? `${nozzleMm}::${stackRequestKey(stickers, sticker.id, geometry)}::${filamentRequestKey(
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
