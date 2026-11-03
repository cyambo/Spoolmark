import { useEffect, useState } from 'react'
import type { Filament } from '../types'
import {
  buildFilamentMixPalette,
  posterizeImageToMixes,
  selectMixesForImage,
} from '../lib/color'

/**
 * In filament mode, returns a posterized data URL for the sticker preview.
 * Matching uses TD-aware apparent colors over the object filament.
 */
export function usePosterizedImage(
  imageDataUrl: string,
  filaments: Filament[],
  maxColors: number,
  enabled: boolean,
  objectFilament: Filament | null = null,
  thicknessMm = 0.2,
): string {
  const filamentKey = filaments
    .map((f) => `${f.id}:${f.color}:${f.td ?? ''}`)
    .join('|')
  const objectKey = objectFilament
    ? `${objectFilament.id}:${objectFilament.color}:${objectFilament.td ?? ''}`
    : 'none'
  const requestKey = enabled
    ? `${imageDataUrl}::${maxColors}::${filamentKey}::${objectKey}::${thicknessMm}`
    : `off::${imageDataUrl}`

  const [result, setResult] = useState<{ key: string; url: string } | null>(null)

  useEffect(() => {
    if (!enabled || filaments.length === 0) return

    let cancelled = false
    const key = requestKey

    ;(async () => {
      try {
        const palette = buildFilamentMixPalette(filaments, 32, {
          objectFilament,
          thicknessMm,
        })
        const k = Math.min(32, Math.max(filaments.length, maxColors))
        const mixes = await selectMixesForImage(imageDataUrl, palette, k)
        const poster = await posterizeImageToMixes(imageDataUrl, mixes)
        if (!cancelled) setResult({ key, url: poster })
      } catch {
        // keep showing the original via the render fallback
      }
    })()

    return () => {
      cancelled = true
    }
  }, [
    enabled,
    filaments,
    filamentKey,
    imageDataUrl,
    maxColors,
    objectFilament,
    objectKey,
    requestKey,
    thicknessMm,
  ])

  if (!enabled || filaments.length === 0) return imageDataUrl
  if (result?.key === requestKey) return result.url
  return imageDataUrl
}
