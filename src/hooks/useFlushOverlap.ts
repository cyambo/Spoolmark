import { useEffect, useEffectEvent, useState } from 'react'
import type { BufferGeometry } from 'three'
import type { Sticker } from '../types'
import { afterInputSettles } from '../lib/inputSettle'
import { findFlushOverlaps, type FlushOverlapResult } from '../lib/flushOverlap'
import { POSTERIZE_SETTLE_MS, stackRequestKey } from './usePosterizedImage'

/**
 * Earlier flush stickers the selected flush sticker sits over (they don't
 * stack). Null until a result is in, and for stickers that aren't flush.
 */
export function useFlushOverlap(options: {
  sticker: Sticker | null
  stickers: Sticker[]
  geometry: BufferGeometry | null
}): FlushOverlapResult | null {
  const { sticker, stickers, geometry } = options
  const key = sticker && geometry ? stackRequestKey(stickers, sticker.id, geometry) : null
  const stickerId = sticker?.id ?? null
  const [result, setResult] = useState<{ key: string; value: FlushOverlapResult } | null>(null)

  const run = useEffectEvent(async () => {
    if (!sticker || !geometry) return null
    return findFlushOverlaps(geometry, stickers, sticker.id)
  })

  useEffect(() => {
    if (!key || !stickerId) return
    let cancelled = false
    const cancelTimer = afterInputSettles(() => {
      void run()
        .then((value) => {
          if (!cancelled && value) setResult({ key, value })
        })
        .catch(() => undefined)
    }, POSTERIZE_SETTLE_MS)
    return () => {
      cancelled = true
      cancelTimer()
    }
  }, [key, stickerId])

  // Only a result for the current placement: an old one would point at
  // stickers this one no longer covers.
  return key && result?.key === key ? result.value : null
}
