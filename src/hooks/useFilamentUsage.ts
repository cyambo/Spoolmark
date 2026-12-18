import { useEffect, useEffectEvent, useState } from 'react'
import type { BufferGeometry } from 'three'
import type { Filament, Sticker } from '../types'
import { afterInputSettles } from '../lib/inputSettle'
import { unusedFilamentIds } from '../lib/filamentUsage'
import { mixPrintKey, type MixPrintSettings } from '../lib/mixLayers'
import {
  cachedStickerLayer,
  filamentRequestKey,
  POSTERIZE_SETTLE_MS,
  stackRequestKey,
} from './usePosterizedImage'

/**
 * Ids of the filaments the whole print doesn't use (see unusedFilamentIds),
 * from the same cached layers the viewer, the sticker list and the export
 * read. Empty until the model has loaded and every sticker has resolved, so
 * a filament is never flagged while a sticker's match is still running.
 */
export function useUnusedFilaments(options: {
  stickers: Sticker[]
  geometry: BufferGeometry | null
  filaments: Filament[]
  objectFilament: Filament | null
  print?: MixPrintSettings | null
}): string[] {
  const { stickers, geometry, filaments, objectFilament, print } = options
  const last = stickers[stickers.length - 1]
  // The last sticker's stack key covers every sticker below it as well.
  const key =
    geometry && last
      ? `${stackRequestKey(stickers, last.id, geometry)}::${filamentRequestKey(filaments, objectFilament)}::${mixPrintKey(print)}`
      : null
  const [result, setResult] = useState<{ key: string; unused: string[] } | null>(null)

  const run = useEffectEvent(async (): Promise<string[]> => {
    if (!geometry) return []
    const layers = []
    for (const s of stickers) {
      layers.push(
        await cachedStickerLayer({
          baseGeometry: geometry,
          stickers,
          stickerId: s.id,
          filaments,
          objectFilament,
          print,
        }),
      )
    }
    return unusedFilamentIds(filaments, objectFilament?.id ?? null, layers)
  })

  useEffect(() => {
    if (!key) return
    let cancelled = false
    const cancelTimer = afterInputSettles(() => {
      void run()
        .then((unused) => {
          if (!cancelled) setResult({ key, unused })
        })
        .catch(() => undefined)
    }, POSTERIZE_SETTLE_MS)
    return () => {
      cancelled = true
      cancelTimer()
    }
  }, [key])

  if (!key || !result) return []
  // Keep the last answer while a new one is on its way, so the tags don't
  // flicker on every edit; drop filaments since removed or made the object filament.
  return result.unused.filter(
    (id) => id !== objectFilament?.id && filaments.some((f) => f.id === id),
  )
}
