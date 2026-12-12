import { useEffect, useEffectEvent, useState } from 'react'
import type { BufferGeometry } from 'three'
import type { Filament, Sticker } from '../types'
import {
  buildFilamentMixPalette,
  MIX_CANDIDATE_LIMIT,
  posterizeImageToMixes,
  selectMixesForImage,
} from '../lib/color'
import { posterizeStickerInStack } from '../lib/stickerStack'

const geometryIds = new WeakMap<BufferGeometry, number>()
let nextGeometryId = 1

/** Stable id per geometry object, for the cache key. */
function geometryKey(geometry: BufferGeometry | null): number {
  if (!geometry) return 0
  let id = geometryIds.get(geometry)
  if (id == null) {
    id = nextGeometryId++
    geometryIds.set(geometry, id)
  }
  return id
}

const imageIds = new Map<string, number>()
let nextImageId = 1

/** Short stable id for an image data URL, so cache keys don't copy megabytes. */
function imageKey(dataUrl: string): number {
  let id = imageIds.get(dataUrl)
  if (id == null) {
    if (imageIds.size >= 256) imageIds.clear()
    id = nextImageId++
    imageIds.set(dataUrl, id)
  }
  return id
}

/**
 * In filament mode, returns a posterized data URL for the sticker preview.
 * When `stack` + `baseGeometry` are set, matching composites TD/alpha over
 * lower stickers (offset-stack undercolors). Otherwise matches over the object
 * filament only.
 */
export function usePosterizedImage(
  imageDataUrl: string,
  filaments: Filament[],
  maxColors: number,
  enabled: boolean,
  objectFilament: Filament | null = null,
  thicknessMm = 0.4,
  stack?: {
    stickers: Sticker[]
    stickerId: string
    /** The model the stack is resolved on (null until it has loaded). */
    baseGeometry: BufferGeometry | null
  },
): string {
  const filamentKey = filaments
    .map((f) => `${f.id}:${f.color}:${f.td ?? ''}`)
    .join('|')
  const objectKey = objectFilament
    ? `${objectFilament.id}:${objectFilament.color}:${objectFilament.td ?? ''}`
    : 'none'
  // Everything the stack resolve reads: placement (projection field), image and
  // print settings of this sticker and every one below it.
  const stackKey = stack
    ? `${stack.stickerId}::g${geometryKey(stack.baseGeometry)}::${stack.stickers
        .map(
          (s) =>
            `${s.id}:${imageKey(s.imageDataUrl)}:${s.mode}:${s.shellMm}:${s.raiseMm}:${s.insetMm ?? ''}:${s.chamferMm ?? ''}:${s.maxColors}:${s.position.join(',')}:${s.normal.join(',')}:${s.rotation}:${s.width}x${s.height}:${s.wrapDeg ?? ''}:${s.cellMm ?? ''}:${s.mapping ?? ''}`,
        )
        .join('|')}`
    : 'nostack'
  const requestKey = enabled
    ? `${imageKey(imageDataUrl)}::${maxColors}::${filamentKey}::${objectKey}::${thicknessMm}::${stackKey}`
    : `off::${imageKey(imageDataUrl)}`

  const [result, setResult] = useState<{ key: string; url: string } | null>(null)

  // The work reads the latest arguments, but only runs again when what it
  // depends on changes (requestKey). Callers pass fresh `stack` objects and
  // callbacks every render; with those as effect dependencies, every
  // re-render (a hover move, a status message) restarted the posterize and
  // cancelled the one in flight, so the preview could fall behind for good.
  const posterize = useEffectEvent(async (): Promise<string> => {
    const baseGeometry = stack?.baseGeometry ?? null
    if (baseGeometry && stack && stack.stickers.length > 0) {
      return posterizeStickerInStack({
        baseGeometry,
        stickers: stack.stickers,
        stickerId: stack.stickerId,
        filaments,
        objectFilament,
      })
    }
    const palette = buildFilamentMixPalette(filaments, MIX_CANDIDATE_LIMIT, {
      objectFilament,
      thicknessMm,
    })
    const k = Math.min(32, Math.max(filaments.length, maxColors))
    const mixes = await selectMixesForImage(imageDataUrl, palette, k)
    return posterizeImageToMixes(imageDataUrl, mixes)
  })

  const active = enabled && filaments.length > 0
  useEffect(() => {
    if (!active) return
    let cancelled = false
    const key = requestKey
    posterize()
      .then((url) => {
        if (!cancelled) setResult({ key, url })
      })
      .catch(() => {
        // keep showing the original via the render fallback
      })
    return () => {
      cancelled = true
    }
  }, [active, requestKey])

  if (!enabled || filaments.length === 0) return imageDataUrl
  if (result?.key === requestKey) return result.url
  return imageDataUrl
}
