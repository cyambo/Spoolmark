import { useEffect, useState } from 'react'
import type { Filament, Sticker } from '../types'
import {
  describeRecipe,
  renderStackPreview,
  stackStickerGrid,
  stickerStackOptions,
  stickerUsesStack,
} from '../lib/tdStack'

export function useStackPreview(
  sticker: Sticker | null,
  filaments: Filament[],
  baseColor: string,
) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [recipeNote, setRecipeNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!sticker || !stickerUsesStack(sticker) || filaments.length === 0) {
      setPreviewUrl(null)
      setRecipeNote(null)
      setBusy(false)
      return
    }

    let cancelled = false
    setBusy(true)
    const options = stickerStackOptions(sticker)

    Promise.all([
      renderStackPreview(sticker.imageDataUrl, filaments, baseColor, options, 48, 48),
      stackStickerGrid(sticker.imageDataUrl, filaments, baseColor, 16, 16, options),
    ])
      .then(([url, recipes]) => {
        if (cancelled) return
        setPreviewUrl(url)
        const counts = new Map<string, number>()
        for (const recipe of recipes) {
          if (!recipe || recipe.runs.length === 0) continue
          const text = describeRecipe(recipe, filaments)
          counts.set(text, (counts.get(text) ?? 0) + 1)
        }
        const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]
        setRecipeNote(top ? top[0] : 'Mostly base color — few extra layers')
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewUrl(null)
          setRecipeNote(null)
        }
      })
      .finally(() => {
        if (!cancelled) setBusy(false)
      })

    return () => {
      cancelled = true
    }
  }, [
    sticker,
    sticker?.id,
    sticker?.imageDataUrl,
    sticker?.matchMode,
    sticker?.layerHeightMm,
    sticker?.maxLayers,
    sticker?.lighting,
    sticker?.mode,
    filaments,
    baseColor,
  ])

  return { previewUrl, recipeNote, busy }
}
