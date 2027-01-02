import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type * as THREE from 'three'
import type { AppStore } from '../../hooks/useAppStore'
import { buildFilamentMixPalette } from '../../lib/color'
import { MAX_SMOOTHING, MAX_SPECK_MM2, printCheckSpeckMm2 } from '../../lib/cellColors'
import {
  colourPresets,
  colourPreview,
  type ColourPreview,
  type ColourPreviewSettings,
} from '../../lib/colourPreview'
import { defaultStickerSize } from '../../lib/loadModelGeometry'
import { sizeForAspect } from '../../lib/stickerFrame'
import { defaultCellMm } from '../../lib/stickerProjection'
import { loadImageData } from '../../lib/stickerStack'
import type { Filament, Sticker } from '../../types'
import { HelpLink, SliderField, type OpenHelp } from './ui'
import { ColourPickFilaments } from './ColourPickFilaments'
import { FarColorsNote } from './FarColorsNote'
import { ColorSuggestions } from './ColorSuggestions'
import { FilamentQuestion } from './FilamentQuestion'
import { filamentQuestionSeen, markFilamentQuestionSeen } from '../../lib/filamentQuestion'
import { SuggestFilamentsDialog } from './SuggestFilamentsDialog'
import { farColors, type FarColors } from '../../lib/farColors'
import type { Td1Scan } from './filamentActions'
import type { TagScan } from './tagScanActions'
import { MAX_MIX_COLORS } from '../../lib/limits'
import { NEW_STICKER_DEPTH_MM, NEW_STICKER_MODE, NEW_STICKER_THICKNESS_MM } from '../../lib/stickerDefaults'
import { blendLayersAt, type MixPrintSettings } from '../../lib/mixLayers'
import { buildDirectionForStore } from '../../hooks/useStickerCheck'

/** The print's up direction as a normal (file +Z without a layer limit). */
function upOf(print: MixPrintSettings | null) {
  const [x, y, z] = print?.up ?? [0, 0, 1]
  return { x, y, z }
}

/** Smoothing new stickers start at in the pick: mild, snaps soft edges. */
export const PICK_DEFAULT_SMOOTHING = 1

function previewUrl(p: ColourPreview): string {
  const canvas = document.createElement('canvas')
  canvas.width = p.gridW
  canvas.height = p.gridH
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  ctx.putImageData(new ImageData(new Uint8ClampedArray(p.rgba), p.gridW, p.gridH), 0, 0)
  return canvas.toDataURL('image/png')
}

function badge(p: ColourPreview): string {
  if (p.colours === 0) return 'Nothing prints'
  if (p.shapesLost) return 'Shapes lost'
  if (p.clean) return 'Prints clean'
  const c = p.check
  const parts: string[] = []
  if (c.specks) parts.push(`${c.specks} speck${c.specks === 1 ? '' : 's'}`)
  if (c.thinColorCells) parts.push('thin color')
  if (c.thinCells || c.gapCells) parts.push('thin detail')
  return parts.join(' · ') || 'See Print check'
}

type Card = { maxColors: number; preview: ColourPreview; url: string }

/**
 * Choose colors: opens when a sticker image is added. The image as it
 * prints in the loaded filaments at a few Mix colors settings, side by
 * side, with Smoothing and Remove specks for all of them; the one picked is
 * what the sticker is placed with. Add filament… adds one (by hand, from
 * FilamentColors, a TD-1 scan or a spool's tag) and the previews redo with it.
 */
export function ColourPickDialog({
  store,
  geometry,
  objectFilament,
  td1,
  tags,
  onHelp,
}: {
  store: AppStore
  geometry: THREE.BufferGeometry | null
  objectFilament: Filament | null
  /** The app's TD-1 scanner, for Add filament…. */
  td1: Td1Scan
  /** The app's NFC tag scanner, for Add filament…. */
  tags: TagScan
  onHelp: OpenHelp
}) {
  const image = store.colourPickImage
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = dialog.current
    if (!d) return
    if (image && !d.open) d.showModal()
    else if (!image && d.open) d.close()
  }, [image])

  const filaments = store.filaments
  const paletteSize = useMemo(
    () =>
      buildFilamentMixPalette(filaments, MAX_MIX_COLORS, {
        objectFilament,
        thicknessMm: NEW_STICKER_DEPTH_MM,
      }).length,
    [filaments, objectFilament],
  )
  const presets = useMemo(
    () => colourPresets(filaments.length, paletteSize),
    [filaments.length, paletteSize],
  )
  // Same starting point as a sticker placed without the pick.
  const defaultColors = Math.min(MAX_MIX_COLORS, Math.max(filaments.length, Math.min(16, filaments.length * 4)))
  const nearestPreset = presets.reduce(
    (best, n) => (Math.abs(n - defaultColors) < Math.abs(best - defaultColors) ? n : best),
    presets[0] ?? defaultColors,
  )

  const [smoothing, setSmoothing] = useState(PICK_DEFAULT_SMOOTHING)
  const [speckMm2, setSpeckMm2] = useState(() => printCheckSpeckMm2(store.nozzleMm))
  const [picked, setPicked] = useState<number | null>(null)
  const [aspect, setAspect] = useState(1)
  const [cards, setCards] = useState<{ key: string; list: Card[]; far: FarColors | null } | null>(null)
  // Not one that loses the picture, where another keeps it: the nearest of those.
  const kept = (cards?.list ?? [])
    .filter((c) => !c.preview.shapesLost && c.preview.colours > 0)
    .map((c) => c.maxColors)
  const startAt = cards?.list.some((c) => c.maxColors === nearestPreset && c.preview.shapesLost)
    ? kept.reduce<number | null>(
        (best, n) => (best === null || Math.abs(n - defaultColors) < Math.abs(best - defaultColors) ? n : best),
        null,
      ) ?? nearestPreset
    : nearestPreset
  const chosen = picked != null && presets.includes(picked) ? picked : startAt

  const [suggesting, setSuggesting] = useState(false)

  // "What's loaded?" comes before the previews, until it has been answered.
  const [asking, setAsking] = useState<'question' | 'pick' | null>(null)
  const answered = () => {
    markFilamentQuestionSeen()
    setAsking(null)
  }

  // A new image starts from the defaults.
  const [forImage, setForImage] = useState<string | null>(null)
  if (image !== forImage) {
    setForImage(image)
    setPicked(null)
    setSmoothing(PICK_DEFAULT_SMOOTHING)
    setSpeckMm2(printCheckSpeckMm2(store.nozzleMm))
    setCards(null)
    setSuggesting(false)
    setAsking(image && store.filamentsNeedSetup && !filamentQuestionSeen() ? 'question' : null)
  }

  const longEdge = defaultStickerSize(geometry)
  const size = sizeForAspect(longEdge, aspect)
  const cellMm = defaultCellMm(store.nozzleMm)
  // Not on the model yet: show it as it prints on a face that points up
  // (the usual place, and the fewest layers for mixes).
  const print = buildDirectionForStore(store).print
  const layers = blendLayersAt(NEW_STICKER_DEPTH_MM, upOf(print), print)
  const requestKey = image
    ? `${image.length}:${image.slice(-64)}|${smoothing}|${speckMm2}|${presets.join(',')}|${filaments
        .map((f) => `${f.id}:${f.color}:${f.td ?? ''}`)
        .join('|')}|${objectFilament?.id ?? ''}|${longEdge}|${cellMm}|${layers}`
    : null

  const build = useEffectEvent(async (key: string, isCancelled: () => boolean) => {
    if (!image) return
    try {
      const data = await loadImageData(image)
      if (isCancelled()) return
      const a = data.width / Math.max(1, data.height)
      setAspect(a)
      const { width, height } = sizeForAspect(longEdge, a)
      const list: Card[] = []
      const far = farColors({
        image: data,
        filaments,
        objectFilament,
        thicknessMm: NEW_STICKER_DEPTH_MM,
        widthMm: width,
        heightMm: height,
        cellMm,
        smoothing,
      })
      for (const maxColors of presets) {
        const settings: ColourPreviewSettings = { maxColors, smoothing, speckMm2 }
        const preview = await colourPreview({
          image: data,
          filaments,
          objectFilament,
          thicknessMm: NEW_STICKER_DEPTH_MM,
          widthMm: width,
          heightMm: height,
          cellMm,
          nozzleMm: store.nozzleMm,
          settings,
          layers,
        })
        if (isCancelled()) return
        list.push({ maxColors, preview, url: previewUrl(preview) })
        // Show each as it comes in.
        setCards({ key, list: [...list], far })
        await new Promise((r) => setTimeout(r, 0))
      }
    } catch (err) {
      if (!isCancelled()) store.setStatus(err instanceof Error ? err.message : 'Preview failed')
    }
  })

  // requestKey covers every input build reads.
  useEffect(() => {
    if (!requestKey) return
    let cancelled = false
    // Wait for a slider drag to pause before working.
    const timer = window.setTimeout(() => void build(requestKey, () => cancelled), 150)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [requestKey])

  const stale = !cards || cards.key !== requestKey
  const list = cards?.list ?? []
  const far = cards?.far ?? null
  const place = () =>
    store.finishColourPick({ maxColors: chosen, smoothing, speckMm2: Math.round(speckMm2 * 100) / 100 })
  const cancel = () => store.finishColourPick(null)
  const checkMm2 = printCheckSpeckMm2(store.nozzleMm)
  // Every option matched the whole image to the object filament: the sticker would be invisible.
  const nothingPrints =
    !stale && list.length === presets.length && list.every((c) => c.preview.colours === 0)

  // The image as the sticker it would be placed as, for Suggest filaments.
  const pending: Sticker | null = image
    ? {
        id: 'colour-pick',
        name: 'New sticker',
        imageDataUrl: image,
        position: [0, 0, 0],
        normal: [0, 0, 1],
        rotation: 0,
        ...size,
        mode: NEW_STICKER_MODE,
        raiseMm: NEW_STICKER_THICKNESS_MM,
        maxColors: chosen,
        cellMm,
        smoothing,
        speckMm2,
      }
    : null

  // Suggest filaments sits beside the dialog, not inside it: React would pass
  // its Escape and backdrop clicks on to Choose colors and cancel the pick.
  return (
    <>
      <dialog
        ref={dialog}
        className="import-dialog colour-pick-dialog"
        aria-labelledby="colour-pick-title"
        onCancel={(e) => {
          e.preventDefault()
          cancel()
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) cancel()
        }}
      >
        {image && asking ? (
          <FilamentQuestion
            store={store}
            step={asking}
            onPick={() => setAsking('pick')}
            onAnswered={answered}
            onCancel={cancel}
            td1={td1}
            tags={tags}
            onHelp={onHelp}
          />
        ) : image ? (
          <div className="colour-pick-body">
            <div className="colour-pick-head">
              <h2 id="colour-pick-title">Choose colors</h2>
              <HelpLink topic="color" onHelp={onHelp} label="Choose colors" />
            </div>
            <p className="meta">
              How the image prints in your filaments at {size.width.toFixed(0)} × {size.height.toFixed(0)}{' '}
              mm, {cellMm} mm cells, over{' '}
              {objectFilament ? objectFilament.name : 'the model'}. Pick one, adjust, then place it.
              Everything here can be changed later with the sticker’s Color button.
            </p>
            {store.filamentsNeedSetup && (
              <p className="hint warn" role="note">
                Example colors: these are Spoolmark’s starter filaments, not your spools.
              </p>
            )}
            <div className="colour-pick-grid" role="radiogroup" aria-label="Mix colors">
              <figure className="colour-pick-card original">
                <div
                  className="colour-pick-swatch"
                  style={{ background: objectFilament?.color ?? '#ccc', aspectRatio: `${aspect}` }}
                >
                  <img src={image} alt="" />
                </div>
                <figcaption>
                  <strong>Original</strong>
                </figcaption>
              </figure>
              {presets.map((n) => {
                const card = list.find((c) => c.maxColors === n)
                const selected = n === chosen
                return (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`colour-pick-card${selected ? ' selected' : ''}${
                      stale ? ' stale' : ''
                    }`}
                    onClick={() => setPicked(n)}
                    onDoubleClick={() => {
                      setPicked(n)
                      store.finishColourPick({ maxColors: n, smoothing, speckMm2 })
                    }}
                  >
                    <div
                      className="colour-pick-swatch"
                      style={{
                        background: objectFilament?.color ?? '#ccc',
                        aspectRatio: `${aspect}`,
                      }}
                    >
                      {card ? <img src={card.url} alt={`${n} mix colors`} /> : <span>Working…</span>}
                    </div>
                    <span className="colour-pick-caption">
                      <strong>
                        {n === filaments.length ? 'Filaments only' : `${n} mix colors`}
                      </strong>
                      {card && (
                        <span
                          className={card.preview.clean && !card.preview.shapesLost && card.preview.colours > 0 && !far ? 'ok' : 'warn'}
                        >
                          {card.preview.colours} used · {badge(card.preview)}
                          {far && card.preview.colours > 0 && !card.preview.shapesLost ? ' · colors off' : ''}
                        </span>
                      )}
                    </span>
                  </button>
                )
              })}
            </div>
            {nothingPrints && (
              <p className="hint warn" role="status">
                Nothing prints: every color in the image is closest to{' '}
                {objectFilament ? objectFilament.name : 'the model color'}, so the sticker would not
                show. Add a filament nearer the image’s colors (a dark one for black), or change the{' '}
                <strong>Object filament</strong> in the Filaments panel.
              </p>
            )}
            {!nothingPrints && (
              <FarColorsNote
                far={far}
                onSuggest={store.myFilaments.length ? () => setSuggesting(true) : undefined}
              />
            )}
            {far && (
              <ColorSuggestions
                store={store}
                far={far}
                objectFilament={objectFilament}
                thicknessMm={NEW_STICKER_DEPTH_MM}
              />
            )}
            <div className="colour-pick-sliders">
              <SliderField
                label={`Smoothing (${smoothing ? `${smoothing} cell${smoothing === 1 ? '' : 's'}` : 'off'})`}
                value={smoothing}
                min={0}
                max={MAX_SMOOTHING}
                step={1}
                onChange={setSmoothing}
                note="Flattens grain and noise into even areas and snaps soft edges to one side. Higher for photos, off for clean artwork."
              />
              <SliderField
                label={`Remove specks (${speckMm2 > 0 ? `under ${speckMm2.toFixed(2)} mm²` : 'off'})`}
                value={speckMm2}
                min={0}
                max={MAX_SPECK_MM2}
                step={0.02}
                onChange={setSpeckMm2}
                note={`Color islands smaller than this, and thin seams of an in-between color along edges, join the color around them. Print check flags islands under ${checkMm2.toFixed(2)} mm² (${store.nozzleMm} mm nozzle).`}
              />
            </div>
            <ColourPickFilaments store={store} td1={td1} tags={tags} onHelp={onHelp} />
            <div className="colour-pick-actions">
              <button type="button" className="btn ghost" onClick={cancel}>
                Cancel
              </button>
              <button type="button" className="btn primary" onClick={place} autoFocus>
                Place sticker
              </button>
            </div>
          </div>
        ) : null}
      </dialog>
      {suggesting && pending && (
        <SuggestFilamentsDialog
          store={store}
          objectFilament={objectFilament}
          pending={pending}
          onClose={() => setSuggesting(false)}
          onHelp={onHelp}
        />
      )}
    </>
  )
}
