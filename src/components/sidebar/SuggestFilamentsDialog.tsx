import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import { buildDirectionForStore } from '../../hooks/useStickerCheck'
import { cellColors, selectionSample } from '../../lib/cellColors'
import { colourPreview, type ColourPreview } from '../../lib/colourPreview'
import { MAX_FILAMENTS, MIN_FILAMENTS } from '../../lib/limits'
import { materialFamily } from '../../lib/materials'
import { blendLayersAt } from '../../lib/mixLayers'
import { findLoadedFilament, myFilamentSummary } from '../../lib/myFilaments'
import { clampMaxColors } from '../../lib/stickerDefaults'
import { stickerMatchThicknessMm } from '../../lib/stickerFrame'
import { stickerCellMm, stickerProjectionRes } from '../../lib/stickerProjection'
import { loadStickerImageData } from '../../lib/stickerStack'
import {
  colorBins,
  scoreFilaments,
  suggestCandidates,
  suggestFilaments,
  type SuggestTarget,
} from '../../lib/suggestFilaments'
import type { Filament, Sticker } from '../../types'
import { HelpLink, type OpenHelp } from './ui'

/** Stickers shown before and after; the suggestion counts all of them. */
const MAX_PREVIEWS = 4

/** The stickers that are color matched, one per image (copies count once). */
function matchedStickers(stickers: readonly Sticker[]): Sticker[] {
  const seen = new Set<string>()
  return stickers.filter((s) => {
    const key = `${s.groupId ?? ''}|${s.imageDataUrl}|${JSON.stringify(s.adjust ?? null)}`
    if (s.solidFilamentId || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function previewUrl(p: ColourPreview): string {
  const canvas = document.createElement('canvas')
  canvas.width = p.gridW
  canvas.height = p.gridH
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  ctx.putImageData(new ImageData(new Uint8ClampedArray(p.rgba), p.gridW, p.gridH), 0, 0)
  return canvas.toDataURL('image/png')
}

type Result = {
  key: string
  set: Filament[]
  before: number
  after: number
  previews: { id: string; name: string; now: string; next: string; aspect: number }[]
}

/**
 * Suggest filaments: the spools from My filaments that print the project's
 * stickers closest to their images, with the object filament (and any a
 * sticker is set to, or the model is painted with) kept. Mounted only while open.
 */
export function SuggestFilamentsDialog({
  store,
  objectFilament,
  pending,
  onClose,
  onHelp,
}: {
  store: AppStore
  objectFilament: Filament | null
  /** An image still in Choose colors, as the sticker it would be placed as. */
  pending?: Sticker
  onClose: () => void
  onHelp: OpenHelp
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [])

  const solidIds = new Set(store.stickers.map((s) => s.solidFilamentId))
  const paintIds = new Set(store.paint.map((d) => d.filamentId))
  const keep = store.filaments.filter(
    (f) => f.id === objectFilament?.id || solidIds.has(f.id) || paintIds.has(f.id),
  )
  const capacity = Math.max(MIN_FILAMENTS, Math.min(MAX_FILAMENTS, store.filamentCapacity))
  const lowest = Math.max(MIN_FILAMENTS, keep.length)
  const highest = Math.max(lowest, capacity, store.filaments.length)
  const [chosenCount, setCount] = useState(() => Math.min(capacity, store.filaments.length))
  const count = Math.max(lowest, Math.min(highest, chosenCount))
  const [sameMaterial, setSameMaterial] = useState(true)
  const material = materialFamily(objectFilament?.material || 'PLA')
  const candidates = suggestCandidates(
    store.myFilaments,
    store.filamentsNeedSetup ? [] : store.filaments,
    keep,
    sameMaterial ? (objectFilament?.material ?? '') : null,
  )
  const stickers = matchedStickers(pending ? [pending, ...store.stickers] : store.stickers)
  const [result, setResult] = useState<Result | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  // The dialog is modal, so these are all that can change under it.
  const requestKey = `${count}|${sameMaterial}|${candidates.length}|${store.filaments.length}`

  const run = useEffectEvent(async (key: string, isCancelled: () => boolean) => {
    try {
      const loaded: { sticker: Sticker; data: ImageData }[] = []
      const targets: SuggestTarget[] = []
      for (const sticker of stickers) {
        const data = await loadStickerImageData(sticker)
        if (isCancelled()) return
        const { gridW, gridH } = stickerProjectionRes(sticker)
        const cells = cellColors(data, gridW, gridH, sticker.smoothing ?? 0)
        targets.push({
          rgba: selectionSample(cells, gridW, gridH),
          thicknessMm: stickerMatchThicknessMm(sticker),
        })
        loaded.push({ sticker, data })
      }
      const bins = colorBins(targets, objectFilament?.color ?? '#CCCCCC')
      const found = await suggestFilaments({
        bins,
        keep,
        candidates,
        objectFilament,
        count,
        isCancelled,
      })
      if (!found || isCancelled()) return
      // Filaments already loaded stay in their order, new ones follow.
      const have = found.picked.map(
        (m) => store.filaments.find((f) => f.id === m.id) ?? findLoadedFilament(store.filaments, m),
      )
      const stay = new Set([...keep, ...have].map((f) => f?.id))
      const set = [
        ...store.filaments.filter((f) => stay.has(f.id)),
        ...found.picked.filter((_, i) => !have[i]),
      ]
      const print = buildDirectionForStore(store).print
      const [x, y, z] = print?.up ?? [0, 0, 1]
      const previews: Result['previews'] = []
      for (const { sticker, data } of loaded.slice(0, MAX_PREVIEWS)) {
        const thicknessMm = stickerMatchThicknessMm(sticker)
        const render = async (filaments: Filament[]) =>
          previewUrl(
            await colourPreview({
              image: data,
              filaments,
              objectFilament,
              thicknessMm,
              widthMm: sticker.width,
              heightMm: sticker.height,
              cellMm: stickerCellMm(sticker),
              nozzleMm: store.nozzleMm,
              settings: {
                maxColors: clampMaxColors(sticker.maxColors, filaments.length),
                smoothing: sticker.smoothing ?? 0,
                speckMm2: sticker.speckMm2 ?? 0,
              },
              layers: blendLayersAt(thicknessMm, { x, y, z }, print),
            }),
          )
        const now = await render(store.filaments)
        const next = await render(set)
        if (isCancelled()) return
        previews.push({
          id: sticker.id,
          name: sticker.name,
          now,
          next,
          aspect: sticker.width / Math.max(0.001, sticker.height),
        })
      }
      setResult({
        key,
        set,
        before: scoreFilaments(bins, store.filaments, objectFilament),
        after: found.score,
        previews,
      })
    } catch (err) {
      if (!isCancelled()) setFailed(err instanceof Error ? err.message : 'Could not suggest filaments')
    }
  })

  const ready = stickers.length > 0 && candidates.length > 0
  // requestKey covers every input run reads.
  useEffect(() => {
    if (!ready) return
    let cancelled = false
    const timer = window.setTimeout(() => void run(requestKey, () => cancelled), 50)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [requestKey, ready])

  const current = ready && result?.key === requestKey ? result : null
  const loadedIds = new Set(store.filaments.map((f) => f.id))
  const same =
    !!current &&
    current.set.length === store.filaments.length &&
    current.set.every((f) => loadedIds.has(f.id))

  return (
    <dialog
      ref={dialog}
      className="import-dialog suggest-dialog"
      aria-labelledby="suggest-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="colour-pick-body">
        <div className="colour-pick-head">
          <h2 id="suggest-title">Suggest filaments</h2>
          <HelpLink topic="myfilaments" onHelp={onHelp} label="Suggest filaments" />
        </div>
        <p className="meta">
          The spools, loaded or in My filaments, that print your stickers closest to their images.{' '}
          {objectFilament?.name ?? 'The object filament'} stays
          {keep.length > 1 ? ', as do the filaments stickers are set to' : ''}.
        </p>
        <label>
          Filaments to load, counting those kept
          <select
            className="select-input"
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
          >
            {Array.from({ length: highest - lowest + 1 }, (_, i) => lowest + i).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="inline-label">
          <input
            type="checkbox"
            checked={sameMaterial}
            onChange={(e) => setSameMaterial(e.target.checked)}
          />
          Only {material} spools, like the object filament
        </label>

        {stickers.length === 0 ? (
          <p className="hint">
            Add a sticker first: the suggestion is matched to the colors in your stickers.
          </p>
        ) : candidates.length === 0 ? (
          <p className="hint">
            There are no other {sameMaterial ? `${material} ` : ''}spools to choose from.
            Save spools to My filaments with ☆ or <strong>Import…</strong>
            {sameMaterial ? ', or untick the material box' : ''}.
          </p>
        ) : failed ? (
          <p className="hint warn" role="alert">
            {failed}
          </p>
        ) : !current ? (
          <p className="hint" role="status">
            Trying your spools…
          </p>
        ) : (
          <>
            <ul className="suggest-set" aria-label="Suggested filaments">
              {current.set.map((f) => (
                <li key={f.id}>
                  <span className="swatch static mini" style={{ background: f.color }} aria-hidden />
                  <span title={myFilamentSummary(f)}>{f.name}</span>
                  <span className="meta">{loadedIds.has(f.id) ? 'loaded' : 'new'}</span>
                </li>
              ))}
            </ul>
            <p className="hint" role="status">
              {same
                ? 'Your loaded filaments are already the best match.'
                : `Average color difference ${current.before.toFixed(1)} now, ${current.after.toFixed(1)} with these (lower is closer).${
                    current.after > current.before ? ' Your loaded filaments match better.' : ''
                  }`}
            </p>
            {!same &&
              current.previews.map((p) => (
                <div key={p.id} className="suggest-preview">
                  {(['now', 'next'] as const).map((which) => (
                    <figure key={which}>
                      <img
                        src={p[which]}
                        alt={`${p.name}, ${which === 'now' ? 'now' : 'suggested'}`}
                        style={{
                          background: objectFilament?.color ?? '#ccc',
                          aspectRatio: `${p.aspect}`,
                        }}
                      />
                      <figcaption>
                        {p.name}: {which === 'now' ? 'now' : 'suggested'}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              ))}
          </>
        )}

        <div className="colour-pick-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!current || same}
            onClick={() => {
              if (!current) return
              onClose()
              store.loadFilamentSet(current.set)
            }}
          >
            Use these filaments
          </button>
        </div>
      </div>
    </dialog>
  )
}
