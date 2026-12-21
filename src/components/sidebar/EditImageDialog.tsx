import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import { loadImage } from '../../lib/color'
import {
  ADJUST_FIELDS,
  ADJUST_MAX,
  adjustPixels,
  isNeutralAdjust,
  stickerAdjust,
  type AdjustGroup,
  type AdjustKey,
} from '../../lib/imageAdjust'
import {
  aspectRatioOf,
  clampCrop,
  CROP_ASPECTS,
  cropPixelRect,
  dragCrop,
  fitCropToAspect,
  FULL_CROP,
  isFullCrop,
  minCropFraction,
  type CropAspectId,
  type CropHandle,
  type CropRect,
} from '../../lib/imageCrop'
import type { ImageAdjust, Sticker } from '../../types'
import { HelpLink, StepperNumber, type OpenHelp } from './ui'

/** The preview's longer side in pixels: big enough to judge, small enough to redraw mid-drag. */
const PREVIEW_LONG_SIDE = 720

/** The dialog's tabs: Crop, then the slider groups. Only one shows at a time, under the preview. */
const TABS: { id: 'crop' | AdjustGroup; label: string }[] = [
  { id: 'crop', label: 'Crop' },
  { id: 'light', label: 'Light' },
  { id: 'tone', label: 'Tone' },
  { id: 'color', label: 'Color' },
]
type TabId = (typeof TABS)[number]['id']

const CORNERS: CropHandle[] = ['nw', 'ne', 'sw', 'se']
const EDGES: CropHandle[] = ['n', 's', 'e', 'w']

/**
 * Edit image: the image large, with tabs under it for Crop and each group
 * of sliders (Light, Tone, Color), so only a few controls show at a time.
 * Nothing changes on the sticker until Done, which applies the
 * sliders and the crop together as one undo step; Cancel (or Esc) leaves the
 * sticker as it was.
 */
export function EditImageDialog({
  store,
  sticker,
  onClose,
  onHelp,
}: {
  store: AppStore
  sticker: Sticker
  onClose: () => void
  onHelp: OpenHelp
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const [adjust, setAdjust] = useState<Required<ImageAdjust>>(() => stickerAdjust(sticker))
  const [crop, setCrop] = useState<CropRect>(FULL_CROP)
  const [aspectId, setAspectId] = useState<CropAspectId>('free')
  const [compare, setCompare] = useState(false)
  const [tab, setTab] = useState<TabId>('light')
  const [source, setSource] = useState<{ data: ImageData; width: number; height: number } | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const d = dialog.current
    if (d && !d.open) d.showModal()
  }, [])

  // The image, scaled down once for the preview; the sliders redraw from it.
  const imageUrl = sticker.imageDataUrl
  useEffect(() => {
    let cancelled = false
    loadImage(imageUrl)
      .then((img) => {
        if (cancelled) return
        const width = img.naturalWidth || img.width
        const height = img.naturalHeight || img.height
        const scale = Math.min(1, PREVIEW_LONG_SIDE / Math.max(width, height, 1))
        const c = document.createElement('canvas')
        c.width = Math.max(1, Math.round(width * scale))
        c.height = Math.max(1, Math.round(height * scale))
        const ctx = c.getContext('2d')
        if (!ctx) throw new Error('Canvas unavailable')
        ctx.drawImage(img, 0, 0, c.width, c.height)
        setSource({ data: ctx.getImageData(0, 0, c.width, c.height), width, height })
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [imageUrl])

  // The preview's pixels with the sliders applied, redone only when they change.
  const shown = useMemo(() => {
    if (!source) return null
    const pixels = new Uint8ClampedArray(source.data.data)
    if (!compare) adjustPixels(pixels, adjust)
    return new ImageData(pixels, source.data.width, source.data.height)
  }, [source, adjust, compare])

  // Draw on the next frame, so a fast drag draws only its latest value. What
  // the crop cuts away is dimmed on the canvas itself.
  useEffect(() => {
    const c = canvas.current
    if (!c || !shown) return
    const id = requestAnimationFrame(() => {
      const ctx = c.getContext('2d')
      if (!ctx) return
      c.width = shown.width
      c.height = shown.height
      ctx.putImageData(shown, 0, 0)
      if (isFullCrop(crop)) return
      const x0 = crop.x * c.width
      const y0 = crop.y * c.height
      const x1 = (crop.x + crop.w) * c.width
      const y1 = (crop.y + crop.h) * c.height
      ctx.fillStyle = 'rgba(0, 0, 0, 0.6)'
      ctx.fillRect(0, 0, c.width, y0)
      ctx.fillRect(0, y1, c.width, c.height - y1)
      ctx.fillRect(0, y0, x0, y1 - y0)
      ctx.fillRect(x1, y0, c.width - x1, y1 - y0)
    })
    return () => cancelAnimationFrame(id)
  }, [shown, crop])

  const imageAspect = source ? source.width / Math.max(1, source.height) : 1
  const ratio = aspectRatioOf(aspectId, imageAspect)
  const minW = source ? minCropFraction(source.width) : 0.02
  const minH = source ? minCropFraction(source.height) : 0.02
  const pixels = source ? cropPixelRect(crop, source.width, source.height) : null

  const pickAspect = (id: CropAspectId) => {
    setAspectId(id)
    const r = aspectRatioOf(id, imageAspect)
    if (r != null) setCrop((c) => fitCropToAspect(c, r, imageAspect))
  }

  const startDrag = (handle: CropHandle) => (e: ReactPointerEvent<HTMLElement>) => {
    const box = frame.current?.getBoundingClientRect()
    if (!box || box.width === 0 || box.height === 0) return
    e.preventDefault()
    e.stopPropagation()
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    const start = crop
    const x0 = e.clientX
    const y0 = e.clientY
    const move = (ev: PointerEvent) =>
      setCrop(
        dragCrop(start, handle, (ev.clientX - x0) / box.width, (ev.clientY - y0) / box.height, {
          ratio,
          imageAspect,
          minW,
          minH,
        }),
      )
    const end = () => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', end)
      target.removeEventListener('pointercancel', end)
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', end)
    target.addEventListener('pointercancel', end)
  }

  // Arrow keys move the crop box (Shift for bigger steps), as a drag would.
  const nudge = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }
    const m = moves[e.key]
    if (!m) return
    e.preventDefault()
    setCrop((c) => clampCrop({ ...c, x: c.x + m[0], y: c.y + m[1] }))
  }

  const setOne = (key: AdjustKey) => (v: number) => setAdjust((a) => ({ ...a, [key]: v }))
  const cropped = !isFullCrop(crop)
  const changed = (id: TabId) =>
    id === 'crop' ? cropped : ADJUST_FIELDS.some((f) => f.group === id && adjust[f.key] !== 0)
  const resetTab = () => {
    if (tab === 'crop') {
      setCrop(FULL_CROP)
      setAspectId('free')
      return
    }
    setAdjust((a) => {
      const next = { ...a }
      for (const f of ADJUST_FIELDS) if (f.group === tab) next[f.key] = 0
      return next
    })
  }
  const tabLabel = TABS.find((t) => t.id === tab)!.label
  const done = () => {
    void store
      .editStickerImage(sticker.id, { adjust, crop })
      .catch((err: unknown) => store.setStatus(err instanceof Error ? err.message : 'Edit image failed'))
    onClose()
  }
  const cropping = tab === 'crop'

  return (
    <dialog
      ref={dialog}
      className="import-dialog edit-image-dialog"
      aria-labelledby="edit-image-title"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className="edit-image-body">
        <div className="colour-pick-head">
          <h2 id="edit-image-title">Edit image</h2>
          <HelpLink topic="image" onHelp={onHelp} label="Edit image" />
        </div>
        <div className="edit-image-preview">
          {failed ? (
            <p className="meta">The image couldn't be read.</p>
          ) : (
            <div ref={frame} className="edit-image-frame">
              <canvas ref={canvas} aria-label="Preview of the edited image" />
              {source && (cropping || cropped) && (
                <div
                  className={`edit-image-crop${cropping ? ' active' : ''}`}
                  style={{
                    left: `${crop.x * 100}%`,
                    top: `${crop.y * 100}%`,
                    width: `${crop.w * 100}%`,
                    height: `${crop.h * 100}%`,
                  }}
                  {...(cropping
                    ? {
                        role: 'group',
                        'aria-label': 'Crop box: drag to move, drag a corner or edge to resize, or use the arrow keys',
                        tabIndex: 0,
                        onKeyDown: nudge,
                        onPointerDown: startDrag('move'),
                      }
                    : {})}
                >
                  {cropping &&
                    [...CORNERS, ...EDGES].map((h) => (
                      <span
                        key={h}
                        className={`edit-image-handle ${CORNERS.includes(h) ? 'corner' : 'edge'} ${h}`}
                        onPointerDown={startDrag(h)}
                      />
                    ))}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="menubar edit-image-tabs" role="tablist" aria-label="Edit image">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`edit-image-tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls="edit-image-panel"
              className={`menubar-title edit-image-tab${tab === t.id ? ' on' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {changed(t.id) && <span className="edit-image-dot" aria-label="(changed)" />}
            </button>
          ))}
        </div>
        <div
          id="edit-image-panel"
          className="edit-image-panel"
          role="tabpanel"
          aria-labelledby={`edit-image-tab-${tab}`}
        >
          {cropping ? (
            <>
              <div className="mode-row" role="group" aria-label="Crop shape">
                {CROP_ASPECTS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className={`chip ${aspectId === a.id ? 'on' : ''}`}
                    aria-pressed={aspectId === a.id}
                    onClick={() => pickAspect(a.id)}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
              <span className="meta">
                {pixels && source
                  ? cropped
                    ? `${pixels.sw} × ${pixels.sh} px of ${source.width} × ${source.height}. W and H shrink to match, so the rest keeps its size on the model.`
                    : `${source.width} × ${source.height} px. Drag a corner or edge of the image to crop it.`
                  : 'Loading…'}
                {sticker.text && cropped ? ' Update text redraws the whole text and undoes the crop.' : ''}
              </span>
            </>
          ) : (
            <>
              <div className="edit-image-sliders">
                {ADJUST_FIELDS.filter((f) => f.group === tab).map((f) => (
                  <label key={f.key} className="width-height-field edit-image-field">
                    <span>{f.label}</span>
                    <StepperNumber
                      label={f.label}
                      value={adjust[f.key]}
                      min={f.min}
                      max={ADJUST_MAX}
                      slider={{ min: f.min, max: ADJUST_MAX, step: 1 }}
                      onChange={setOne(f.key)}
                    />
                  </label>
                ))}
              </div>
              <span className="meta">
                Changes how the colors read before the match, in the preview and every export. The image
                itself is kept, so the sliders can always go back to 0.
              </span>
            </>
          )}
        </div>
        <div className="colour-pick-actions edit-image-actions">
          <button
            type="button"
            className="btn ghost"
            aria-pressed={compare}
            disabled={isNeutralAdjust(adjust)}
            onPointerDown={() => setCompare(true)}
            onPointerUp={() => setCompare(false)}
            onPointerLeave={() => setCompare(false)}
            onKeyDown={(e) => {
              if (e.key === ' ' || e.key === 'Enter') setCompare(true)
            }}
            onKeyUp={() => setCompare(false)}
            title="Hold to see the image without the sliders"
          >
            Hold to compare
          </button>
          <button type="button" className="btn ghost" disabled={!changed(tab) && !(cropping && aspectId !== 'free')} onClick={resetTab}>
            Reset {tabLabel}
          </button>
          <span className="edit-image-spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn primary" onClick={done} disabled={!source}>
            Done
          </button>
        </div>
      </div>
    </dialog>
  )
}
