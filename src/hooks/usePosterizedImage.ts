import { useEffect, useState } from 'react'
import type { BufferGeometry } from 'three'
import type { Filament, Sticker } from '../types'
import {
  buildFilamentMixPalette,
  posterizeImageToMixes,
  selectMixesForImage,
} from '../lib/color'
import { posterizeStickerInStack } from '../lib/stickerStack'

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
    /** Read inside the effect — avoid touching refs during render. */
    getBaseGeometry: () => BufferGeometry | null
  },
): string {
  const filamentKey = filaments
    .map((f) => `${f.id}:${f.color}:${f.td ?? ''}`)
    .join('|')
  const objectKey = objectFilament
    ? `${objectFilament.id}:${objectFilament.color}:${objectFilament.td ?? ''}`
    : 'none'
  const stackKey = stack
    ? `${stack.stickerId}::${stack.stickers
        .map(
          (s) =>
            `${s.id}:${s.mode}:${s.shellMm}:${s.raiseMm}:${s.maxColors}:${s.position.join(',')}:${s.rotation}:${s.width}x${s.height}`,
        )
        .join('|')}`
    : 'nostack'
  const requestKey = enabled
    ? `${imageDataUrl}::${maxColors}::${filamentKey}::${objectKey}::${thicknessMm}::${stackKey}`
    : `off::${imageDataUrl}`

  const [result, setResult] = useState<{ key: string; url: string } | null>(null)

  useEffect(() => {
    if (!enabled || filaments.length === 0) return

    let cancelled = false
    const key = requestKey
    const baseGeometry = stack?.getBaseGeometry() ?? null

    ;(async () => {
      try {
        let poster: string
        if (baseGeometry && stack && stack.stickers.length > 0) {
          poster = await posterizeStickerInStack({
            baseGeometry,
            stickers: stack.stickers,
            stickerId: stack.stickerId,
            filaments,
            objectFilament,
          })
        } else {
          const palette = buildFilamentMixPalette(filaments, 32, {
            objectFilament,
            thicknessMm,
          })
          const k = Math.min(32, Math.max(filaments.length, maxColors))
          const mixes = await selectMixesForImage(imageDataUrl, palette, k)
          poster = await posterizeImageToMixes(imageDataUrl, mixes)
        }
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
    stack,
    stackKey,
  ])

  if (!enabled || filaments.length === 0) return imageDataUrl
  if (result?.key === requestKey) return result.url
  return imageDataUrl
}
