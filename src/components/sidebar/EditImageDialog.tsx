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
import {
  clearColor,
  colorHex,
  DEFAULT_DROP_TOLERANCE,
  DROP_TOLERANCE_MAX,
  pickColor,
  type DropColor,
} from '../../lib/dropColor'
import {
  BUILT_IN_PRESETS,
  loadImagePresets,
  matchesPreset,
  PRESET_NAME_MAX,
  presetValues,
  removeImagePreset,
  saveImagePreset,
  storeImagePresets,
  type ImagePreset,
} from '../../lib/imagePresets'
import {
  isUpright,
  orientCrop,
  orientedSize,
  orientPixels,
  stepOrient,
  turnedAspect,
  UPRIGHT,
  type ImageOrient,
  type OrientStep,
} from '../../lib/imageOrient'
import type { ImageAdjust, Sticker } from '../../types'
import { HelpLink, StepperNumber, type OpenHelp } from './ui'

/** The preview's longer side in pixels: big enough to judge, small enough to redraw mid-drag. */
const PREVIEW_LONG_SIDE = 720
/** A small image is shown at least this big (px on its long side), so the crop handles and a click for Drop color are easy to hit. */
const PREVIEW_MIN_LONG_SIDE = 320

/**
 * The dialog's tabs: Crop (with rotate and flip), Presets, the slider groups,
 * then Drop color. Only one shows at a time, under the preview.
 */
const TABS: { id: 'crop' | 'presets' | AdjustGroup | 'drop'; label: string }[] = [
  { id: 'crop', label: 'Crop' },
  { id: 'presets', label: 'Presets' },
  { id: 'light', label: 'Light' },
  { id: 'tone', label: 'Tone' },
  { id: 'color', label: 'Color' },
  { id: 'drop', label: 'Drop color' },
]
type TabId = (typeof TABS)[number]['id']

/** The Crop tab's turn and flip buttons, in the order they show. */
const ORIENT_BUTTONS: { step: OrientStep; label: string; title: string }[] = [
  { step: 'left', label: '⟲ Rotate left', title: 'Turn the picture a quarter turn to the left' },
  { step: 'right', label: '⟳ Rotate right', title: 'Turn the picture a quarter turn to the right' },
  { step: 'flipH', label: 'Flip H', title: 'Mirror the picture left to right' },
  { step: 'flipV', label: 'Flip V', title: 'Mirror the picture top to bottom' },
]

const CORNERS: CropHandle[] = ['nw', 'ne', 'sw', 'se']
const EDGES: CropHandle[] = ['n', 's', 'e', 'w']

/**
 * Edit image: the image large, with tabs under it for Crop (and turning),
 * Presets, each group of sliders (Light, Tone, Color) and Drop color, so only
 * a few controls show at a time. Nothing changes on the sticker until Done,
 * which applies everything together as one undo step; Cancel (or Esc) leaves
 * the sticker as it was.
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
  const [orient, setOrient] = useState<ImageOrient>(UPRIGHT)
  /** The color picked in Drop color, and where; null = nothing dropped. */
  const [pick, setPick] = useState<Pick<DropColor, 'color' | 'at'> | null>(null)
  const [tolerance, setTolerance] = useState(DEFAULT_DROP_TOLERANCE)
  const [dropArea, setDropArea] = useState<DropColor['area']>('connected')
  const [savedPresets, setSavedPresets] = useState<ImagePreset[]>(() => loadImagePresets())
  const [presetName, setPresetName] = useState('')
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

  // The preview turned and flipped, with its full-size width and height turned too.
  const turned = useMemo(() => {
    if (!source) return null
    const r = orientPixels(source.data.data, source.data.width, source.data.height, orient)
    return { ...r, full: orientedSize(source.width, source.height, orient) }
  }, [source, orient])

  const drop = useMemo<DropColor | null>(
    () => (pick ? { ...pick, tolerance, area: dropArea } : null),
    [pick, tolerance, dropArea],
  )

  // The picked color dropped from it, before the sliders, as Done does.
  const dropped = useMemo(() => {
    if (!turned) return null
    const pixels = new Uint8ClampedArray(turned.data)
    const cleared = drop ? clearColor(pixels, turned.width, turned.height, drop) : 0
    return { pixels, cleared }
  }, [turned, drop])

  // The preview's pixels with the sliders applied, redone only when they change.
  const shown = useMemo(() => {
    if (!turned || !dropped) return null
    const pixels = new Uint8ClampedArray(dropped.pixels)
    if (!compare) adjustPixels(pixels, adjust)
    return new ImageData(pixels, turned.width, turned.height)
  }, [turned, dropped, adjust, compare])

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

  const full = turned?.full ?? null
  const imageAspect = full ? full.width / Math.max(1, full.height) : 1
  const ratio = aspectRatioOf(aspectId, imageAspect)
  const minW = full ? minCropFraction(full.width) : 0.02
  const minH = full ? minCropFraction(full.height) : 0.02
  const pixels = full ? cropPixelRect(crop, full.width, full.height) : null

  // A turn or flip moves the crop box and the picked spot with the picture,
  // and a quarter turn turns a locked shape (4:3 to 3:4).
  const turn = (step: OrientStep) => {
    setOrient((o) => stepOrient(o, step))
    setCrop((c) => clampCrop(orientCrop(c, step)))
    setPick((p) => (p ? { ...p, at: orientSpot(p.at, step) } : p))
    if (step === 'left' || step === 'right') setAspectId((id) => turnedAspect(id))
  }

  // Drop color: a click on the preview picks the color under it, from the
  // image as stored (not as the sliders show it), since that is what drops.
  const pickAt = (e: ReactPointerEvent<HTMLElement>) => {
    if (tab !== 'drop' || !turned) return
    const box = e.currentTarget.getBoundingClientRect()
    if (box.width === 0 || box.height === 0) return
    const at = {
      x: Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)),
      y: Math.min(1, Math.max(0, (e.clientY - box.top) / box.height)),
    }
    const color = pickColor(turned.data, turned.width, turned.height, at.x, at.y)
    if (color) setPick({ color, at })
  }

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
  const changed = (id: TabId) => {
    if (id === 'crop') return cropped || !isUpright(orient)
    if (id === 'drop') return pick != null
    // Presets only set the sliders, which their own tabs mark.
    if (id === 'presets') return false
    return ADJUST_FIELDS.some((f) => f.group === id && adjust[f.key] !== 0)
  }
  const resetTab = () => {
    if (tab === 'crop') {
      setCrop(FULL_CROP)
      setAspectId('free')
      setOrient(UPRIGHT)
      setPick((p) => (p && !isUpright(orient) ? { ...p, at: unorientSpot(p.at, orient) } : p))
      return
    }
    if (tab === 'drop') {
      setPick(null)
      setTolerance(DEFAULT_DROP_TOLERANCE)
      setDropArea('connected')
      return
    }
    setAdjust((a) => {
      const next = { ...a }
      for (const f of ADJUST_FIELDS) if (tab === 'presets' || f.group === tab) next[f.key] = 0
      return next
    })
  }
  const canReset =
    tab === 'presets'
      ? !isNeutralAdjust(adjust)
      : changed(tab) || (tab === 'crop' && aspectId !== 'free') || (tab === 'drop' && (tolerance !== DEFAULT_DROP_TOLERANCE || dropArea !== 'connected'))
  const resetLabel = tab === 'presets' ? 'Reset sliders' : `Reset ${TABS.find((t) => t.id === tab)!.label}`

  const presetTrimmed = presetName.trim()
  const presetReplaces = savedPresets.some((p) => p.name.toLowerCase() === presetTrimmed.toLowerCase())
  const savePreset = () => {
    if (!presetTrimmed || isNeutralAdjust(adjust)) return
    const next = saveImagePreset(savedPresets, presetTrimmed, adjust)
    setSavedPresets(next)
    storeImagePresets(next)
    setPresetName('')
  }
  const deletePreset = (p: ImagePreset) => {
    if (!window.confirm(`Delete the preset "${p.name}"?`)) return
    const next = removeImagePreset(savedPresets, p.id)
    setSavedPresets(next)
    storeImagePresets(next)
  }
  const presetChip = (p: ImagePreset) => {
    const on = matchesPreset(adjust, p)
    return (
      <button
        key={p.id}
        type="button"
        className={`chip ${on ? 'on' : ''}`}
        aria-pressed={on}
        onClick={() => setAdjust(presetValues(p))}
      >
        {p.name}
      </button>
    )
  }

  const done = () => {
    void store
      .editStickerImage(sticker.id, { adjust, crop, orient, drop })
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
            <div
              ref={frame}
              className={`edit-image-frame${tab === 'drop' ? ' picking' : ''}`}
              onPointerDown={pickAt}
            >
              <canvas
                ref={canvas}
                aria-label="Preview of the edited image"
                style={
                  turned && Math.max(turned.width, turned.height) < PREVIEW_MIN_LONG_SIDE
                    ? { width: Math.round((turned.width * PREVIEW_MIN_LONG_SIDE) / Math.max(turned.width, turned.height)) }
                    : undefined
                }
              />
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
              <div className="mode-row" role="group" aria-label="Rotate and flip">
                {ORIENT_BUTTONS.map((b) => (
                  <button key={b.step} type="button" className="btn ghost" title={b.title} onClick={() => turn(b.step)}>
                    {b.label}
                  </button>
                ))}
              </div>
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
                {pixels && full
                  ? cropped
                    ? `${pixels.sw} × ${pixels.sh} px of ${full.width} × ${full.height}. W and H shrink to match, so the rest keeps its size on the model.`
                    : `${full.width} × ${full.height} px. Drag a corner or edge of the image to crop it.`
                  : 'Loading…'}
                {full && (orient.turns % 2 === 1) ? ' Turned on its side, so W and H swap.' : ''}
                {sticker.text && (cropped || !isUpright(orient))
                  ? ' Update text redraws the whole text and undoes the crop and turn.'
                  : ''}
              </span>
            </>
          ) : tab === 'presets' ? (
            <>
              <div className="mode-row" role="group" aria-label="Presets">
                {BUILT_IN_PRESETS.map(presetChip)}
              </div>
              {savedPresets.length > 0 && (
                <div className="mode-row edit-image-saved" role="group" aria-label="Your presets">
                  {savedPresets.map((p) => (
                    <span key={p.id} className="edit-image-saved-preset">
                      {presetChip(p)}
                      <button
                        type="button"
                        className="btn ghost icon"
                        aria-label={`Delete preset ${p.name}`}
                        title="Delete"
                        onClick={() => deletePreset(p)}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <form
                className="saved-printer-save edit-image-preset-save"
                onSubmit={(e) => {
                  e.preventDefault()
                  savePreset()
                }}
              >
                <input
                  placeholder="Preset name"
                  aria-label="Preset name"
                  value={presetName}
                  maxLength={PRESET_NAME_MAX}
                  onChange={(e) => setPresetName(e.target.value)}
                />
                <button type="submit" className="btn ghost" disabled={!presetTrimmed || isNeutralAdjust(adjust)}>
                  {presetReplaces ? 'Update preset' : 'Save preset'}
                </button>
              </form>
              <span className="meta">
                A preset sets the sliders, so you can start from a look and fine-tune it in Light, Tone and
                Color. Save preset keeps the sliders as they are now, to use on other stickers.
              </span>
            </>
          ) : tab === 'drop' ? (
            <>
              {pick ? (
                <div className="edit-image-drop">
                  <span className="edit-image-swatch" style={{ background: colorHex(pick.color) }} aria-hidden />
                  <span className="meta">{colorHex(pick.color)}</span>
                  <label className="width-height-field edit-image-field">
                    <span>Tolerance</span>
                    <StepperNumber
                      label="Tolerance"
                      value={tolerance}
                      min={0}
                      max={DROP_TOLERANCE_MAX}
                      slider={{ min: 0, max: DROP_TOLERANCE_MAX, step: 1 }}
                      onChange={setTolerance}
                    />
                  </label>
                  <div className="mode-row" role="group" aria-label="Where to drop it">
                    {(
                      [
                        { id: 'connected', label: 'Around the click' },
                        { id: 'everywhere', label: 'Everywhere' },
                      ] as const
                    ).map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        className={`chip ${dropArea === a.id ? 'on' : ''}`}
                        aria-pressed={dropArea === a.id}
                        onClick={() => setDropArea(a.id)}
                      >
                        {a.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              <span className="meta">
                {pick && dropped && turned
                  ? `Drops ${percent(dropped.cleared, turned.width * turned.height)} of the image. Click another color to pick it instead; raise Tolerance to take more of the shades near it.`
                  : 'Click a color in the image to make it transparent, such as a background that isn’t white.'}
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
          <button type="button" className="btn ghost" disabled={!canReset} onClick={resetTab}>
            {resetLabel}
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

/** The picked spot (in fractions of the picture) after the same turn or flip. */
function orientSpot(at: { x: number; y: number }, step: OrientStep): { x: number; y: number } {
  const c = orientCrop({ x: at.x, y: at.y, w: 0, h: 0 }, step)
  return { x: c.x, y: c.y }
}

/** The picked spot back on the upright picture, for Reset Crop. */
function unorientSpot(at: { x: number; y: number }, o: ImageOrient): { x: number; y: number } {
  // Undo the turns (each a quarter turn left), then the mirror.
  let p = at
  for (let i = 0; i < o.turns; i++) p = orientSpot(p, 'left')
  return o.flipped ? orientSpot(p, 'flipH') : p
}

/** "12%", or "under 1%" for a few pixels. */
function percent(part: number, whole: number): string {
  if (part === 0) return 'none'
  const v = (part / Math.max(1, whole)) * 100
  return v < 1 ? 'under 1%' : `${Math.round(v)}%`
}
