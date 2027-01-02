import { useEffect, useEffectEvent, useState } from 'react'
import { areaKey } from '../lib/paintArea'
import { mixPrintKey, type MixPrintSettings } from '../lib/mixLayers'
import type { BufferGeometry } from 'three'
import type { Filament, Sticker } from '../types'
import { afterInputSettles } from '../lib/inputSettle'
import { adjustKey } from '../lib/imageAdjust'
import { asPrintedKey, asPrintedLayer, type AsPrinted } from '../lib/asPrinted'
import {
  buildFilamentMixPalette,
  MIX_CANDIDATE_LIMIT,
  posterizeImageToMixes,
  selectMixesForImage,
} from '../lib/color'
import {
  resolveStickerLayerInStack,
  stackResolveEnd,
  stackLayerPreviewDataUrl,
  adjustedImageDataUrl,
  type ResolvedStackLayer,
} from '../lib/stickerStack'
import { MAX_MIX_COLORS } from '../lib/limits'
import { cacheRoom, makeRoomForStickers } from '../lib/cacheRoom'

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

/**
 * Posterize results by request key, least recently used first. The viewer,
 * the sticker list and the preview panel all ask for the selected sticker
 * with the same key: they now share one computation instead of three.
 */
const resultCache = new Map<string, Promise<string>>()

function cachedResult(key: string): Promise<string> | undefined {
  const hit = resultCache.get(key)
  if (hit) {
    resultCache.delete(key)
    resultCache.set(key, hit)
  }
  return hit
}

function storeResult(key: string, pending: Promise<string>): Promise<string> {
  pending.catch(() => {
    if (resultCache.get(key) === pending) resultCache.delete(key)
  })
  resultCache.set(key, pending)
  while (resultCache.size > 2 * cacheRoom()) resultCache.delete(resultCache.keys().next().value!)
  return pending
}

/**
 * How long a new request waits for the inputs to settle before it starts.
 * A posterize blocks the page for a few hundred ms, and a slider drag asks
 * for a new one on every input event; during a drag it also waits for the
 * release (see afterInputSettles).
 */
export const POSTERIZE_SETTLE_MS = 150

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

/** Everything a filament match reads from the filaments and the object filament. */
export function filamentRequestKey(filaments: Filament[], objectFilament: Filament | null): string {
  const filamentKey = filaments.map((f) => `${f.id}:${f.color}:${f.td ?? ''}`).join('|')
  const objectKey = objectFilament
    ? `${objectFilament.id}:${objectFilament.color}:${objectFilament.td ?? ''}`
    : 'none'
  return `${filamentKey}::${objectKey}`
}

/**
 * Everything a stack resolve reads: placement (projection field), image and
 * print settings of this sticker and every one below it. View-only fields
 * (hidden, locked, name) are left out.
 */
export function stackRequestKey(
  stickers: Sticker[],
  stickerId: string,
  baseGeometry: BufferGeometry | null,
): string {
  const index = stickers.findIndex((s) => s.id === stickerId)
  // A Flush sticker also depends on the Flush stickers above it (how deep it sinks).
  const end = index < 0 ? index : stackResolveEnd(stickers, index)
  return `${stickerId}::g${geometryKey(baseGeometry)}::${stickers
    .slice(0, end + 1)
    .map(
      (s) =>
        `${s.id}:${imageKey(s.imageDataUrl)}:${s.mode}:${s.raiseMm}:${s.insetMm ?? ''}:${s.chamferMm ?? ''}:${s.relief ? `rl${s.relief.source}${s.relief.imageDataUrl ? imageKey(s.relief.imageDataUrl) : ''}${s.relief.invert ? 'i' : ''}${s.relief.baseMm ?? ''}` : ''}:${s.levelTop ? 'lt' : ''}:${s.maxColors}:${s.position.join(',')}:${s.normal.join(',')}:${s.rotation}:${s.width}x${s.height}:${s.wrapDeg ?? ''}:${s.cellMm ?? ''}:${s.smoothing ?? ''}:${adjustKey(s.adjust)}:${s.speckMm2 ?? ''}:${s.mapping ?? ''}:${s.noWrapBack ? 'nb' : ''}:${s.colorPins ? JSON.stringify(s.colorPins) : ''}:${s.colorHeights ? JSON.stringify(s.colorHeights) : ''}:${s.solidFilamentId ?? ''}:${areaKey(s.area)}`,
    )
    .join('|')}`
}

/** Resolved stack layers by request key, least recently used first. */
const layerCache = new Map<string, Promise<ResolvedStackLayer>>()

/**
 * One sticker's resolved filament layer, shared by the viewer texture, the
 * sticker list, the preview panel and the print check.
 */
export function cachedStickerLayer(options: {
  baseGeometry: BufferGeometry
  stickers: Sticker[]
  stickerId: string
  filaments: Filament[]
  objectFilament: Filament | null
  /** Layer limit on mixes (Orca, Bambu); null or omitted = none. */
  print?: MixPrintSettings | null
}): Promise<ResolvedStackLayer> {
  makeRoomForStickers(options.stickers.length)
  const key = `${stackRequestKey(options.stickers, options.stickerId, options.baseGeometry)}::${filamentRequestKey(options.filaments, options.objectFilament)}::${mixPrintKey(options.print)}`
  const hit = layerCache.get(key)
  if (hit) {
    layerCache.delete(key)
    layerCache.set(key, hit)
    return hit
  }
  const pending = resolveStickerLayerInStack(options)
  pending.catch(() => {
    if (layerCache.get(key) === pending) layerCache.delete(key)
  })
  layerCache.set(key, pending)
  while (layerCache.size > cacheRoom()) layerCache.delete(layerCache.keys().next().value!)
  return pending
}

/**
 * Returns a posterized data URL for the sticker preview.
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
    /** Layer limit on mixes (Orca, Bambu); null or omitted = none. */
    print?: MixPrintSettings | null
    /** Print preview: show the layer as the nozzle and layer height print it. */
    asPrinted?: AsPrinted | null
  },
): string {
  const stackKey = stack
    ? `${stackRequestKey(stack.stickers, stack.stickerId, stack.baseGeometry)}::${mixPrintKey(stack.print)}::${asPrintedKey(stack.asPrinted)}`
    : 'nostack'
  const requestKey = enabled
    ? `${imageKey(imageDataUrl)}::${maxColors}::${filamentRequestKey(filaments, objectFilament)}::${thicknessMm}::${stackKey}`
    : `off::${imageKey(imageDataUrl)}`

  const imageId = imageKey(imageDataUrl)
  const [result, setResult] = useState<{ key: string; imageId: number; url: string } | null>(
    null,
  )

  // The work reads the latest arguments, but only runs again when what it
  // depends on changes (requestKey). Callers pass fresh `stack` objects and
  // callbacks every render; with those as effect dependencies, every
  // re-render (a hover move, a status message) restarted the posterize and
  // canceled the one in flight, so the preview could fall behind for good.
  const posterize = useEffectEvent(async (): Promise<string> => {
    const baseGeometry = stack?.baseGeometry ?? null
    if (baseGeometry && stack && stack.stickers.length > 0) {
      const layer = await cachedStickerLayer({
        baseGeometry,
        stickers: stack.stickers,
        stickerId: stack.stickerId,
        filaments,
        objectFilament,
        print: stack.print,
      })
      return stackLayerPreviewDataUrl(stack.asPrinted ? asPrintedLayer(layer, stack.asPrinted.nozzleMm) : layer)
    }
    const palette = buildFilamentMixPalette(filaments, MIX_CANDIDATE_LIMIT, {
      objectFilament,
      thicknessMm,
    })
    const k = Math.min(MAX_MIX_COLORS, Math.max(filaments.length, maxColors))
    const mixes = await selectMixesForImage(imageDataUrl, palette, k)
    return posterizeImageToMixes(imageDataUrl, mixes)
  })

  const active = enabled && filaments.length > 0
  useEffect(() => {
    if (!active) return
    let cancelled = false
    const key = requestKey
    const show = (pending: Promise<string>) =>
      pending
        .then((url) => {
          if (!cancelled) setResult({ key, imageId, url })
        })
        .catch(() => {
          // keep showing the original via the render fallback
        })

    const hit = cachedResult(key)
    if (hit) {
      void show(hit)
      return () => {
        cancelled = true
      }
    }
    // Start only once the inputs hold still (and any slider is let go); a
    // later key cancels this one.
    const cancelTimer = afterInputSettles(() => {
      if (cancelled) return
      void show(cachedResult(key) ?? storeResult(key, posterize()))
    }, POSTERIZE_SETTLE_MS)
    return () => {
      cancelled = true
      cancelTimer()
    }
  }, [active, requestKey, imageId])

  if (!active) return imageDataUrl
  if (result?.key === requestKey) return result.url
  // While a new result is on its way, keep the last one for this image rather
  // than flashing back to the unposterized original (e.g. during a drag).
  if (result?.imageId === imageId) return result.url
  return imageDataUrl
}

/**
 * The sticker's image with its Edit image sliders applied, for
 * views that draw the image itself (full color). The stored image until the
 * adjusted one is ready, and always when there are no adjustments.
 */
export function useAdjustedImageUrl(sticker: Pick<Sticker, 'imageDataUrl' | 'adjust'>): string {
  const key = adjustKey(sticker.adjust)
  const imageId = imageKey(sticker.imageDataUrl)
  const [result, setResult] = useState<{ key: string; imageId: number; url: string } | null>(null)
  const requestKey = key ? `${key}|${imageId}` : ''
  const load = useEffectEvent(() => adjustedImageDataUrl(sticker))
  useEffect(() => {
    if (!requestKey) return
    let cancelled = false
    const cancelTimer = afterInputSettles(() => {
      void load()
        .then((url) => {
          if (!cancelled) setResult({ key: requestKey, imageId, url })
        })
        .catch(() => {
          // keep showing the stored image
        })
    }, POSTERIZE_SETTLE_MS)
    return () => {
      cancelled = true
      cancelTimer()
    }
  }, [requestKey, imageId])
  if (!requestKey) return sticker.imageDataUrl
  // While a slider moves, keep the last adjusted look of this image.
  return result?.key === requestKey || result?.imageId === imageId ? result.url : sticker.imageDataUrl
}
