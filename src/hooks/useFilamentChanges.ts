import { useEffect, useEffectEvent, useState } from 'react'
import type { BufferGeometry } from 'three'
import type { Filament, ModelDab, Sticker } from '../types'
import { livePaint, paintMesh } from '../lib/modelPaint'
import { areaKey } from '../lib/paintArea'
import { afterInputSettles } from '../lib/inputSettle'
import { mixPrintKey } from '../lib/mixLayers'
import {
  estimateFilamentChanges,
  extentAlong,
  paintPrintSpans,
  stickerPrintSpans,
  type FilamentChangeEstimate,
  type PrintSpan,
} from '../lib/filamentChanges'
import type { BuildDirection } from './useStickerCheck'
import {
  cachedStickerLayer,
  filamentRequestKey,
  POSTERIZE_SETTLE_MS,
  stackRequestKey,
} from './usePosterizedImage'

type Options = {
  stickers: Sticker[]
  geometry: BufferGeometry
  filaments: Filament[]
  objectFilament: Filament | null
  layerHeightMm: number
  build: BuildDirection
  /** Color painted on the model. */
  paint?: readonly ModelDab[]
}

/**
 * Filament changes the print needs, from the same resolved sticker layers the
 * 3MF export writes (see filamentChanges.ts).
 */
export async function computeFilamentChanges(options: Options): Promise<FilamentChangeEstimate> {
  const { stickers, geometry, filaments, objectFilament, build } = options
  const spans: PrintSpan[] = []
  for (const sticker of stickers) {
    try {
      const layer = await cachedStickerLayer({
        baseGeometry: geometry,
        stickers,
        stickerId: sticker.id,
        filaments,
        objectFilament,
        print: build.print,
      })
      spans.push(...stickerPrintSpans(layer, build.up))
    } catch {
      // A sticker that can't resolve is left out, as the export reports it.
    }
  }
  const painted = livePaint(options.paint, filaments)
  if (painted.length) {
    for (const span of paintPrintSpans(paintMesh(geometry, painted), filaments, build.up, options.layerHeightMm)) {
      spans.push(span)
    }
  }
  return estimateFilamentChanges({
    modelRange: extentAlong(geometry, build.up),
    spans,
    objectFilamentIndex: Math.max(0, filaments.findIndex((f) => f.id === objectFilament?.id)),
    layerHeightMm: options.layerHeightMm,
    layeredMixes: build.layeredMixes,
    sublayers: build.print?.sublayers ?? false,
  })
}

/**
 * The filament change estimate for the Export window, once input settles.
 * Null until a model is loaded and the first result is in.
 */
export function useFilamentChanges(options: Omit<Options, 'geometry'> & { geometry: BufferGeometry | null }): FilamentChangeEstimate | null {
  const { stickers, geometry, filaments, objectFilament, layerHeightMm, build, paint } = options
  const key = geometry
    ? [
        layerHeightMm,
        build.up.join(','),
        build.layeredMixes ? 1 : 0,
        mixPrintKey(build.print),
        filamentRequestKey(filaments, objectFilament),
        // The last sticker's key covers every sticker's print settings.
        stickers.length ? stackRequestKey(stickers, stickers[stickers.length - 1]!.id, geometry) : 'none',
        areaKey(paint),
      ].join('::')
    : null
  const [result, setResult] = useState<{ key: string; value: FilamentChangeEstimate } | null>(null)

  const run = useEffectEvent(async () =>
    geometry ? computeFilamentChanges({ ...options, geometry }) : null,
  )

  useEffect(() => {
    if (!key) return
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
  }, [key])

  // Keep the last estimate on screen while a new one is on its way.
  return key ? (result?.value ?? null) : null
}
