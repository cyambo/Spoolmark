import { useEffect, useState } from 'react'
import { stickerSmoothing } from '../lib/cellColors'
import { farColors, type FarColors } from '../lib/farColors'
import { stickerMatchThicknessMm } from '../lib/stickerFrame'
import { stickerCellMm } from '../lib/stickerProjection'
import { loadStickerImageData } from '../lib/stickerStack'
import type { Filament, Sticker } from '../types'

/** A placed sticker's out-of-reach colors, worked out once a slider drag pauses. */
export function useFarColors(
  sticker: Sticker,
  filaments: Filament[],
  objectFilament: Filament | null,
): FarColors | null {
  const [far, setFar] = useState<{ id: string; value: FarColors | null } | null>(null)
  const { id, imageDataUrl, adjust, width, height, solidFilamentId } = sticker
  const thicknessMm = stickerMatchThicknessMm(sticker)
  const cellMm = stickerCellMm(sticker)
  const smoothing = stickerSmoothing(sticker)
  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      // A sticker set to print in one filament isn't matched to its picture.
      const work = solidFilamentId
        ? Promise.resolve(null)
        : loadStickerImageData({ imageDataUrl, adjust }).then((image) =>
            farColors({
              image,
              filaments,
              objectFilament,
              thicknessMm,
              widthMm: width,
              heightMm: height,
              cellMm,
              smoothing,
            }),
          )
      void work
        .catch(() => null)
        .then((value) => {
          if (!cancelled) setFar({ id, value })
        })
    }, 250)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [id, imageDataUrl, adjust, width, height, solidFilamentId, thicknessMm, cellMm, smoothing, filaments, objectFilament])
  return far?.id === id ? far.value : null
}
