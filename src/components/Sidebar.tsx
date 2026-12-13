import { useMemo, useRef, useState } from 'react'
import type { AppStore } from '../hooks/useAppStore'
import { acquireTd1sPort, isWebSerialSupported, readTd1sOnce } from '../lib/td1s'
import { exportPrintableGlb } from '../lib/exportGlb'
import { exportPrintable3mf } from '../lib/export3mf'
import { buildFilamentMixPalette } from '../lib/color'
import { usePosterizedImage } from '../hooks/usePosterizedImage'
import { modelUpAxis, stickerInsetMm, stickerMatchThicknessMm } from '../lib/stickerFrame'
import { FilamentLibraryPicker } from './FilamentLibraryPicker'
import { downloadProjectJson } from '../lib/projectFile'
import { isSupportedModelFile } from '../lib/loadModelGeometry'
import {
  DEFAULT_CELL_MM,
  MAX_CHAMFER_MM,
  MAX_GRID,
  stickerChamferMm,
  stickerProjectionRes,
} from '../lib/stickerProjection'
import {
  clampSize,
  linkedSize,
  parseSizeInput,
  SIZE_MAX,
  SIZE_MIN,
  wrapRotation,
} from '../lib/stickerSize'
import type { StickerMode } from '../types'
import * as THREE from 'three'

const MODES: { id: StickerMode; label: string }[] = [
  { id: 'color', label: 'Color' },
  { id: 'raise', label: 'Raise' },
  { id: 'inset', label: 'Inset' },
]

const SNAP_RAD = Math.PI / 12 // 15°

/** Keys that change a focused range slider. */
const SLIDER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'])

/**
 * Size field that edits a text draft: partial input ("1" on the way to "15",
 * or an empty field) isn't clamped mid-typing. In-range values apply as you
 * type; anything else is clamped when the field loses focus.
 */
function SizeInput({
  value,
  onFocus,
  onChange,
}: {
  value: number
  onFocus: () => void
  onChange: (size: number) => void
}) {
  const draft = useNumericDraft(value)
  return (
    <input
      className="num-input"
      type="number"
      min={SIZE_MIN}
      max={SIZE_MAX}
      step={0.5}
      value={draft.text(String(value))}
      onFocus={onFocus}
      onChange={(e) => {
        const v = parseSizeInput(e.target.value)
        if (v != null && v !== value) {
          // The store may adjust it (aspect lock limits); if so the field
          // shows what was applied.
          onChange(v)
          draft.set(e.target.value, v)
        } else {
          draft.set(e.target.value, value)
        }
      }}
      onBlur={() => {
        const text = draft.pending
        if (text != null && text.trim() !== '') {
          const v = clampSize(Number(text.replace(',', '.')))
          if (v !== value) onChange(v)
        }
        draft.clear()
      }}
    />
  )
}

/** TD in mm from user text: positive finite number, else unset (estimated). */
function parseTd(text: string): number | undefined {
  const v = Number(text.trim().replace(',', '.'))
  return text.trim() !== '' && Number.isFinite(v) && v > 0 ? v : undefined
}

/**
 * Text being typed into a numeric field, tied to the value it produced. If
 * the value changes from elsewhere while the field has focus (undo, a project
 * filling in TD), the draft no longer matches and the field shows the value.
 */
function useNumericDraft<T>(value: T) {
  const [draft, setDraft] = useState<{ text: string; value: T } | null>(null)
  return {
    text: (current: string) => (draft && Object.is(draft.value, value) ? draft.text : current),
    set: (text: string, producedValue: T) => setDraft({ text, value: producedValue }),
    clear: () => setDraft(null),
    pending: draft && Object.is(draft.value, value) ? draft.text : null,
  }
}

/**
 * TD field that edits a text draft, so partial input like "1." or "0." isn't
 * rewritten to "1" / "0" mid-typing, and junk never reaches the filament.
 */
function TdInput({
  value,
  onChange,
}: {
  value: number | undefined
  onChange: (td: number | undefined) => void
}) {
  const draft = useNumericDraft(value)
  return (
    <input
      className="td-input"
      inputMode="decimal"
      placeholder="TD"
      value={draft.text(value != null ? String(value) : '')}
      onChange={(e) => {
        const td = parseTd(e.target.value)
        if (td !== value && (td != null || e.target.value.trim() === '')) {
          onChange(td)
          draft.set(e.target.value, td)
        } else {
          draft.set(e.target.value, value)
        }
      }}
      onBlur={() => draft.clear()}
      title="Transmission distance (mm). Empty = estimated from colour."
    />
  )
}

/** Cell size the projection really uses: larger than asked once the grid hits MAX_GRID. */
function effectiveCellMm(sticker: { width: number; height: number; cellMm?: number }): number {
  const { gridW, gridH } = stickerProjectionRes(sticker)
  return Math.max(sticker.width / gridW, sticker.height / gridH)
}

function snapRotation(rad: number): number {
  return wrapRotation(Math.round(rad / SNAP_RAD) * SNAP_RAD)
}

export function Sidebar({
  store,
  geometry,
}: {
  store: AppStore
  /** The loaded model's prepared geometry, or null. */
  geometry: THREE.BufferGeometry | null
}) {
  const modelInput = useRef<HTMLInputElement>(null)
  const imgInput = useRef<HTMLInputElement>(null)
  const replaceImgInput = useRef<HTMLInputElement>(null)
  const projectInput = useRef<HTMLInputElement>(null)
  const [manualName, setManualName] = useState('')
  const [manualColor, setManualColor] = useState('#C45C26')
  const [manualTd, setManualTd] = useState('')
  const [scanning, setScanning] = useState(false)
  const scanAbort = useRef<AbortController | null>(null)
  const [exporting, setExporting] = useState(false)
  /** When on, width/height sliders stay proportional (equal when square). */
  const [lockAspect, setLockAspect] = useState(true)
  const [textValue, setTextValue] = useState('')
  const [textColor, setTextColor] = useState('#1A1A1A')
  const [textBold, setTextBold] = useState(true)
  const [showTextPanel, setShowTextPanel] = useState(false)
  const [showAdvanced, setShowAdvanced] = useState(false)

  const objectFilament =
    store.filaments.find((f) => f.id === store.baseFilamentId) ?? store.filaments[0] ?? null
  // GLB export turns the model to glTF's +Y up from the file's own up axis.
  const modelUp = modelUpAxis(store.modelKind)[2] === 1 ? 'z' : 'y'

  const mixPaletteSize = useMemo(
    () =>
      buildFilamentMixPalette(store.filaments, 32, {
        objectFilament,
        thicknessMm: store.selectedSticker
          ? stickerMatchThicknessMm(store.selectedSticker)
          : 0.4,
      }).length,
    [store.filaments, objectFilament, store.selectedSticker],
  )

  const colorSliderMax = Math.min(32, Math.max(store.filaments.length, mixPaletteSize))
  const colorSliderMin = Math.max(1, store.filaments.length)

  const onModel = (file: File | undefined) => {
    if (!file) return
    if (!isSupportedModelFile(file)) {
      store.setStatus('Please choose an .stl or .obj file')
      return
    }
    void store.loadModel(file)
  }

  const onImage = (file: File | undefined) => {
    if (!file) return
    void store.beginPlaceImageFile(file).catch((err) =>
      store.setStatus(err instanceof Error ? err.message : 'Could not read image'),
    )
  }

  const addManual = () => {
    if (store.filaments.length >= 16) {
      store.setStatus('Maximum 16 filaments')
      return
    }
    const name = manualName.trim() || `Filament ${store.filaments.length + 1}`
    store.addFilament({
      name,
      color: manualColor.toUpperCase(),
      td: parseTd(manualTd),
      source: 'manual',
    })
    setManualName('')
    setManualTd('')
    store.setStatus(`Added ${name}`)
  }

  const scanTd1s = async (forcePrompt = false) => {
    if (!isWebSerialSupported()) {
      store.setStatus('Web Serial needs Chrome or Edge on desktop')
      return
    }
    const abort = new AbortController()
    scanAbort.current = abort
    setScanning(true)
    store.setStatus(
      forcePrompt
        ? 'Pick the TD-1 USB serial port (cu.usbmodem… on Mac)…'
        : 'Connecting to TD-1 over USB…',
    )
    try {
      const port = await acquireTd1sPort({
        forcePrompt,
        onStatus: (message) => store.setStatus(message),
      })
      const m = await readTd1sOnce(port, {
        timeoutMs: 60000,
        signal: abort.signal,
        onStatus: (message) => store.setStatus(message),
      })
      // TD-0 measures TD only: keep the colour picked in the Add row.
      const color = m.hasColor ? m.color : manualColor.toUpperCase()
      const name = manualName.trim() || (m.hasColor ? `TD-1S ${m.color}` : `TD-0 TD ${m.td}`)
      store.addFilament({ name, color, td: m.td, source: 'td1s' })
      setManualName('')
      store.setStatus(
        m.hasColor
          ? `Scanned ${m.color} · TD ${m.td}`
          : `Scanned TD ${m.td} (no colour sensor — set the colour by hand)`,
      )
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        store.setStatus('TD-1 scan cancelled')
      } else if (err instanceof DOMException && err.name === 'NotFoundError') {
        store.setStatus(
          'No serial port selected. If TD-1 showed as Paired with Connect disabled, Cancel and click Scan with TD-1 (USB) instead.',
        )
      } else {
        store.setStatus(err instanceof Error ? err.message : 'TD-1S scan failed')
      }
    } finally {
      if (scanAbort.current === abort) scanAbort.current = null
      setScanning(false)
    }
  }

  const doExport = async () => {
    if (!geometry) {
      store.setStatus('Load a model first')
      return
    }
    setExporting(true)
    const baseName = (store.modelName ?? 'model').replace(/\.(stl|obj)$/i, '')

    try {
      if (store.colorMode === 'standard') {
        store.setStatus('Building full-color GLB…')
        const glb = await exportPrintableGlb({
          baseGeometry: geometry,
          baseColor: store.baseColor,
          baseName: `${baseName}_base`,
          stickers: store.stickers,
          colorMode: 'standard',
          modelUp,
          filename: `${baseName}-stickers.glb`,
        })
        store.setStatus(
          'GLB downloaded — full-color textured stickers' +
            (glb.baseNotWatertight ? " · model isn't watertight, exported as-is" : ''),
        )
      } else {
        if (store.filaments.length === 0) {
          store.setStatus('Add at least one filament')
          return
        }
        const slicerLabel =
          store.slicerTarget === 'orca'
            ? 'Orca Slicer'
            : store.slicerTarget === 'bambu'
              ? 'Bambu Studio'
              : 'PrusaSlicer'
        store.setStatus(`Building 3MF for ${slicerLabel}…`)
        const result = await exportPrintable3mf({
          baseGeometry: geometry,
          baseName: `${baseName}_base`,
          stickers: store.stickers,
          filaments: store.filaments,
          objectFilamentId: store.baseFilamentId,
          slicer: store.slicerTarget,
          filename: `${baseName}-stickers.3mf`,
        })
        const warn =
          store.slicerTarget === 'prusa'
            ? result.slotCount > 5
              ? ` · note: ${result.slotCount} solid slots (MMU often has 5; XL has 5 tools)`
              : ' · open as project'
            : result.warnedOver16
              ? ` · note: ${result.slotCount} slots (mixed-filament prefers ≤16)`
              : ''
        const objName = objectFilament?.name ?? `slot ${result.objectFilamentIndex + 1}`
        const mixLabel =
          store.slicerTarget === 'prusa'
            ? `${result.mixCount} solid mix slots`
            : `${result.mixCount} mixes`
        const meshWarn = result.baseNotWatertight
          ? ` · model isn't watertight, exported as-is (${slicerLabel} will repair it on import)`
          : ''
        store.setStatus(
          `3MF for ${slicerLabel} — object ${objName} · ${result.slotCount} slots (${mixLabel})${warn}${meshWarn}`,
        )
      }
    } catch (err) {
      store.setStatus(err instanceof Error ? err.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  const saveProject = () => {
    const project = store.buildProject()
    const base = (store.modelName ?? 'project').replace(/\.(stl|obj)$/i, '')
    downloadProjectJson(project, `${base}-stickers`)
    store.setStatus('Project saved (.spoolmark.json)')
  }

  return (
    <aside className="sidebar">
      <header className="brand">
        <div className="brand-mark">Spoolmark</div>
        <div className="brand-sub">
          {store.colorMode === 'standard'
            ? 'Model → full-color stickers → GLB'
            : 'Model → filament mixes → 3MF'}
        </div>
      </header>

      <section className="panel">
        <h2>Mode</h2>
        <div className="mode-row">
          <button
            type="button"
            className={`chip ${store.colorMode === 'standard' ? 'on' : ''}`}
            onClick={() => store.setColorMode('standard')}
          >
            Standard
          </button>
          <button
            type="button"
            className={`chip ${store.colorMode === 'filament' ? 'on' : ''}`}
            onClick={() => store.setColorMode('filament')}
          >
            Filament
          </button>
        </div>
        <p className="hint">
          {store.colorMode === 'standard'
            ? 'Any image keeps its full color depth. Export is a textured GLB.'
            : 'Images are posterized to mixes of your loaded filaments. Export is a 3MF for Orca, Bambu Studio, or PrusaSlicer.'}
        </p>
      </section>

      <section className="panel">
        <h2>Model</h2>
        <input
          ref={modelInput}
          type="file"
          accept=".stl,.obj,model/stl,model/obj,text/plain"
          hidden
          onChange={(e) => {
            onModel(e.target.files?.[0])
            // Clear so choosing the same file again still fires onChange.
            e.target.value = ''
          }}
        />
        <input
          ref={projectInput}
          type="file"
          accept=".json,.spoolmark.json,application/json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (!file) return
            void store.loadProject(file).catch((err) =>
              store.setStatus(err instanceof Error ? err.message : 'Could not load project'),
            )
            e.target.value = ''
          }}
        />
        <button type="button" className="btn primary" onClick={() => modelInput.current?.click()}>
          Upload STL / OBJ
        </button>
        {store.modelName && <p className="meta">{store.modelName}</p>}
        {store.colorMode === 'standard' && (
          <label className="inline-label">
            Base color
            <input
              type="color"
              value={store.baseColor}
              onChange={(e) => store.setBaseColor(e.target.value.toUpperCase())}
            />
          </label>
        )}
        <div className="mode-row">
          <button type="button" className="btn ghost" onClick={() => store.resetView()}>
            Reset view
          </button>
          <button type="button" className="btn ghost" onClick={saveProject} disabled={!store.modelUrl && !store.stickers.length}>
            Save project
          </button>
          <button type="button" className="btn ghost" onClick={() => projectInput.current?.click()}>
            Open…
          </button>
        </div>
        <p className="hint">
          Drag to rotate · scroll to scale · Esc cancels place · ⌘/Ctrl+Z undo · Del deletes
        </p>
      </section>

      {store.colorMode === 'filament' && (
        <section className="panel">
          <h2>Filaments</h2>
          <label>
            Printer filament count
            <input
              type="range"
              min={2}
              max={16}
              step={1}
              value={store.filamentSlotCount}
              onChange={(e) => store.setFilamentSlotCount(Number(e.target.value))}
            />
            <span className="meta">{store.filamentSlotCount} slots</span>
          </label>

          <label>
            Object filament
            <select
              className="select-input"
              value={store.baseFilamentId ?? ''}
              onChange={(e) => store.setBaseFilamentId(e.target.value)}
            >
              {store.filaments.map((f, i) => (
                <option key={f.id} value={f.id}>
                  #{i + 1} {f.name}
                  {f.td != null ? ` · TD ${f.tdApprox ? '~' : ''}${f.td}` : ' · TD est.'}
                </option>
              ))}
            </select>
          </label>
          <p className="hint">
            The model prints in this filament. Sticker mixes are matched using TD + color as they
            appear over it ({mixPaletteSize} mix colors available).
          </p>
          <ul className="filament-list">
            {store.filaments.map((f, i) => (
              <li key={f.id}>
                <button
                  type="button"
                  className={`swatch ${store.baseFilamentId === f.id ? 'base' : ''}`}
                  style={{ background: f.color }}
                  title="Set as object filament"
                  onClick={() => store.setBaseFilamentId(f.id)}
                />
                <div className="filament-info">
                  <input
                    className="inline-input"
                    value={f.name}
                    onChange={(e) => store.updateFilament(f.id, { name: e.target.value })}
                  />
                  <span className="meta">
                    #{i + 1} · {f.color}
                    {f.td != null ? ` · TD ${f.tdApprox ? '~' : ''}${f.td}` : ' · TD est.'}
                    {f.tdApprox ? ' (library)' : ''}
                    {f.source === 'td1s' ? ' · TD-1S' : ''}
                    {f.source === 'filamentcolors' ? ' · FilamentColors' : ''}
                    {store.baseFilamentId === f.id ? ' · object' : ''}
                  </span>
                </div>
                <input
                  type="color"
                  value={f.color}
                  onChange={(e) =>
                    store.updateFilament(f.id, { color: e.target.value.toUpperCase() })
                  }
                  title="Color"
                />
                <TdInput
                  value={f.td}
                  onChange={(td) => store.updateFilament(f.id, { td, tdApprox: undefined })}
                />
                <button
                  type="button"
                  className="btn ghost icon"
                  onClick={() => store.removeFilament(f.id)}
                  aria-label="Remove filament"
                  disabled={store.filaments.length <= 2}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>

          {store.filaments.length < 16 && (
            <div className="row">
              <input
                placeholder="Name"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
              />
              <input
                type="color"
                value={manualColor}
                onChange={(e) => setManualColor(e.target.value)}
              />
              <input
                placeholder="TD"
                value={manualTd}
                onChange={(e) => setManualTd(e.target.value)}
                className="td-input"
              />
              <button type="button" className="btn" onClick={addManual}>
                Add
              </button>
            </div>
          )}

          <FilamentLibraryPicker
            disabled={scanning || store.filaments.length >= 16}
            addedIds={store.filaments.map((f) => f.libraryId)}
            onAdd={(filament) => {
              if (store.filaments.length >= 16) {
                store.setStatus('Maximum 16 filaments')
                return
              }
              if (
                filament.libraryId != null &&
                store.filaments.some((f) => f.libraryId === filament.libraryId)
              ) {
                store.setStatus(`${filament.name} is already in your filaments`)
                return
              }
              store.addFilament(filament)
            }}
            onStatus={(message) => store.setStatus(message)}
          />

          <button
            type="button"
            className="btn secondary"
            onClick={() => void scanTd1s(false)}
            disabled={scanning || store.filaments.length >= 16}
          >
            {scanning ? 'Listening for TD-1…' : 'Scan with TD-1 (USB)'}
          </button>
          {scanning ? (
            <button type="button" className="btn ghost" onClick={() => scanAbort.current?.abort()}>
              Cancel scan
            </button>
          ) : (
            <button
              type="button"
              className="btn ghost"
              onClick={() => void scanTd1s(true)}
              disabled={store.filaments.length >= 16}
            >
              Pick USB port…
            </button>
          )}
          <p className="hint">
            Spoolmark listens for the TD-1's readings (and sends <code>connect</code> →{' '}
            <code>P</code> only if it stays silent). The name in the Add row is used for the scan. If Chrome shows <code>TD-1 … Paired</code> with Connect grayed out, Cancel
            and use <strong>Scan with TD-1 (USB)</strong> (no dialog). First-time: Pick USB port →{' '}
            <code>cu.usbmodem…</code> → Connect, then <strong>insert filament</strong>. Close HueForge
            if it locks the port.
          </p>
          {!isWebSerialSupported() && (
            <p className="hint warn">Web Serial unavailable here — use Chrome/Edge desktop.</p>
          )}
        </section>
      )}

      <section className="panel">
        <h2>Stickers</h2>
        <div className="mode-row">
          <button
            type="button"
            className="btn ghost"
            disabled={!store.canUndo}
            onClick={() => store.undo()}
            title="Undo (⌘/Ctrl+Z)"
          >
            Undo
          </button>
          <button
            type="button"
            className="btn ghost"
            disabled={!store.canRedo}
            onClick={() => store.redo()}
            title="Redo (⌘/Ctrl+Y)"
          >
            Redo
          </button>
        </div>
        <input
          ref={imgInput}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
          hidden
          onChange={(e) => {
            onImage(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <input
          ref={replaceImgInput}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            const id = store.selectedStickerId
            if (file && id) {
              void store.replaceStickerImage(id, file).catch((err) =>
                store.setStatus(err instanceof Error ? err.message : 'Replace failed'),
              )
            }
            e.target.value = ''
          }}
        />
        <button
          type="button"
          className="btn primary"
          disabled={!store.modelUrl}
          onClick={() => imgInput.current?.click()}
        >
          Add sticker image
        </button>
        <button
          type="button"
          className="btn secondary"
          disabled={!store.modelUrl}
          onClick={() => setShowTextPanel((v) => !v)}
        >
          {showTextPanel ? 'Hide text sticker' : 'Add text sticker'}
        </button>
        {showTextPanel && (
          <div className="text-sticker-panel">
            <label>
              Text
              <textarea
                rows={2}
                value={textValue}
                placeholder="Name, logo wordmark…"
                onChange={(e) => setTextValue(e.target.value)}
              />
            </label>
            <div className="row">
              <label className="inline-label">
                Color
                <input
                  type="color"
                  value={textColor}
                  onChange={(e) => setTextColor(e.target.value.toUpperCase())}
                />
              </label>
              <button
                type="button"
                className={`chip ${textBold ? 'on' : ''}`}
                onClick={() => setTextBold((v) => !v)}
              >
                Bold
              </button>
              <button
                type="button"
                className="btn"
                disabled={!store.modelUrl || !textValue.trim()}
                onClick={() => {
                  store
                    .beginPlaceTextSticker({
                      text: textValue,
                      color: textColor,
                      bold: textBold,
                    })
                    .catch((err) =>
                      store.setStatus(err instanceof Error ? err.message : 'Text failed'),
                    )
                }}
              >
                Place text
              </button>
            </div>
          </div>
        )}
        {store.placeMode && (
          <button type="button" className="btn ghost" onClick={() => store.cancelPlaceMode()}>
            Cancel placement
          </button>
        )}

        <p className="hint">
          List order is the print stack — bottom first, top last. Overlaps composite with TD +
          alpha; upper shells offset outward. PNG / JPEG / WebP / SVG.
        </p>
        <ul className="sticker-list">
          {store.stickers.map((s, i) => (
            <StickerListItem
              key={s.id}
              sticker={s}
              index={i}
              total={store.stickers.length}
              active={store.selectedStickerId === s.id}
              colorMode={store.colorMode}
              filaments={store.filaments}
              objectFilament={objectFilament}
              stickers={store.stickers}
              geometry={geometry}
              onSelect={() => store.setSelectedStickerId(s.id)}
              onMove={(delta) => store.moveSticker(s.id, delta)}
            />
          ))}
        </ul>

        {store.stickers.length > 0 && (
          <button type="button" className="btn ghost danger" onClick={() => store.clearStickers()}>
            Clear all stickers
          </button>
        )}

        {store.selectedSticker && (
          <div className="sticker-editor">
            <label>
              Name
              <input
                value={store.selectedSticker.name}
                onFocus={() => store.checkpointHistory()}
                onChange={(e) =>
                  store.updateSticker(store.selectedSticker!.id, { name: e.target.value })
                }
              />
            </label>

            {store.colorMode === 'filament' && (
              <PosterizePreview
                imageDataUrl={store.selectedSticker.imageDataUrl}
                filaments={store.filaments}
                maxColors={store.selectedSticker.maxColors}
                objectFilament={objectFilament}
                thicknessMm={stickerMatchThicknessMm(store.selectedSticker)}
                stickers={store.stickers}
                stickerId={store.selectedSticker.id}
                geometry={geometry}
              />
            )}

            <div className="mode-row">
              <button
                type="button"
                className="btn ghost"
                disabled={
                  store.stickers.findIndex((s) => s.id === store.selectedSticker!.id) <= 0
                }
                onClick={() => store.moveSticker(store.selectedSticker!.id, -1)}
              >
                Stack down
              </button>
              <button
                type="button"
                className="btn ghost"
                disabled={
                  store.stickers.findIndex((s) => s.id === store.selectedSticker!.id) >=
                  store.stickers.length - 1
                }
                onClick={() => store.moveSticker(store.selectedSticker!.id, 1)}
              >
                Stack up
              </button>
            </div>

            <div className="mode-row">
              <button
                type="button"
                className="btn ghost"
                disabled={!store.modelUrl}
                onClick={() => store.beginRepositionSticker(store.selectedSticker!.id)}
                title="Reposition (R)"
              >
                Move
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => store.duplicateSticker(store.selectedSticker!.id)}
                title="Duplicate (⌘/Ctrl+D)"
              >
                Duplicate
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => replaceImgInput.current?.click()}
              >
                Replace image
              </button>
            </div>

            <div className="mode-row">
              <button
                type="button"
                className="btn ghost"
                onClick={() => void store.flipSelectedSticker({ horizontal: true })}
              >
                Flip H
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => void store.flipSelectedSticker({ vertical: true })}
              >
                Flip V
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() =>
                  void store.dropBackgroundOnSelected().catch((err) =>
                    store.setStatus(err instanceof Error ? err.message : 'Drop bg failed'),
                  )
                }
                title="Make near-white pixels transparent"
              >
                Drop bg
              </button>
            </div>

            <div className="mode-row">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`chip ${store.selectedSticker!.mode === m.id ? 'on' : ''}`}
                  onClick={() => store.setStickerMode(store.selectedSticker!.id, m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="mode-row" role="group" aria-label="How the sticker goes on">
              {(
                [
                  { id: 'wrap', label: 'Wrap', title: 'Lay it on the surface like vinyl — follows curves all the way round' },
                  { id: 'project', label: 'Project', title: 'Shoot it straight along the surface normal — best on rough, bumpy models' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  title={m.title}
                  className={`chip ${(store.selectedSticker!.mapping ?? 'project') === m.id ? 'on' : ''}`}
                  aria-pressed={(store.selectedSticker!.mapping ?? 'project') === m.id}
                  onClick={() =>
                    store.updateSticker(store.selectedSticker!.id, { mapping: m.id }, { record: true })
                  }
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="inline-label">
              <span>Size</span>
              <button
                type="button"
                className={`chip ${lockAspect ? 'on' : ''}`}
                aria-pressed={lockAspect}
                title={
                  lockAspect
                    ? 'Width and height are locked — move either slider to scale both'
                    : 'Lock width and height to the same aspect'
                }
                onClick={() => setLockAspect((v) => !v)}
              >
                {lockAspect ? 'Locked' : 'Lock'}
              </button>
            </div>
            <label>
              Width (mm-ish)
              <div className="slider-with-num">
                <input
                  type="range"
                  min={SIZE_MIN}
                  max={SIZE_MAX}
                  step={0.5}
                  value={store.selectedSticker.width}
                  onPointerDown={() => store.checkpointHistory()}
                  onKeyDown={(e) => {
                    if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                  }}
                  onChange={(e) => {
                    const next = Number(e.target.value)
                    const sticker = store.selectedSticker!
                    store.updateSticker(
                      sticker.id,
                      lockAspect
                        ? linkedSize(next, sticker.width, sticker.height, 'width')
                        : { width: next },
                    )
                  }}
                />
                <SizeInput
                  value={store.selectedSticker.width}
                  onFocus={() => store.checkpointHistory()}
                  onChange={(next) => {
                    const sticker = store.selectedSticker!
                    store.updateSticker(
                      sticker.id,
                      lockAspect
                        ? linkedSize(next, sticker.width, sticker.height, 'width')
                        : { width: next },
                    )
                  }}
                />
              </div>
            </label>
            <label>
              Height
              <div className="slider-with-num">
                <input
                  type="range"
                  min={SIZE_MIN}
                  max={SIZE_MAX}
                  step={0.5}
                  value={store.selectedSticker.height}
                  onPointerDown={() => store.checkpointHistory()}
                  onKeyDown={(e) => {
                    if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                  }}
                  onChange={(e) => {
                    const next = Number(e.target.value)
                    const sticker = store.selectedSticker!
                    store.updateSticker(
                      sticker.id,
                      lockAspect
                        ? linkedSize(next, sticker.width, sticker.height, 'height')
                        : { height: next },
                    )
                  }}
                />
                <SizeInput
                  value={store.selectedSticker.height}
                  onFocus={() => store.checkpointHistory()}
                  onChange={(next) => {
                    const sticker = store.selectedSticker!
                    store.updateSticker(
                      sticker.id,
                      lockAspect
                        ? linkedSize(next, sticker.width, sticker.height, 'height')
                        : { height: next },
                    )
                  }}
                />
              </div>
            </label>
            <label>
              Rotation ({Math.round((store.selectedSticker.rotation * 180) / Math.PI)}°)
              <input
                type="range"
                min={-Math.PI}
                max={Math.PI}
                step={0.01}
                value={store.selectedSticker.rotation}
                onPointerDown={() => store.checkpointHistory()}
                  onKeyDown={(e) => {
                    if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                  }}
                onChange={(e) =>
                  store.updateSticker(store.selectedSticker!.id, {
                    rotation: Number(e.target.value),
                  })
                }
              />
            </label>
            <div className="mode-row">
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  store.checkpointHistory()
                  store.updateSticker(store.selectedSticker!.id, {
                    rotation: wrapRotation(store.selectedSticker!.rotation - SNAP_RAD),
                  })
                }}
              >
                −15°
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  store.checkpointHistory()
                  store.updateSticker(store.selectedSticker!.id, {
                    rotation: snapRotation(store.selectedSticker!.rotation),
                  })
                }}
              >
                Snap 15°
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  store.checkpointHistory()
                  store.updateSticker(store.selectedSticker!.id, {
                    rotation: wrapRotation(store.selectedSticker!.rotation + SNAP_RAD),
                  })
                }}
              >
                +15°
              </button>
            </div>
            {store.selectedSticker.mode === 'raise' && (
              <label>
                Raise (mm)
                <input
                  type="range"
                  min={0.1}
                  max={3}
                  step={0.05}
                  value={store.selectedSticker.raiseMm}
                  onPointerDown={() => store.checkpointHistory()}
                  onKeyDown={(e) => {
                    if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                  }}
                  onChange={(e) =>
                    store.updateSticker(store.selectedSticker!.id, {
                      raiseMm: Number(e.target.value),
                    })
                  }
                />
                {store.colorMode === 'filament' && (
                  <span className="meta">Also used as TD match thickness for raise stickers</span>
                )}
              </label>
            )}
            {store.selectedSticker.mode === 'inset' && (
              <label>
                Inset (mm)
                <input
                  type="range"
                  min={0.2}
                  max={2}
                  step={0.05}
                  value={stickerInsetMm(store.selectedSticker)}
                  onPointerDown={() => store.checkpointHistory()}
                  onKeyDown={(e) => {
                    if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                  }}
                  onChange={(e) =>
                    store.updateSticker(store.selectedSticker!.id, {
                      insetMm: Number(e.target.value),
                    })
                  }
                />
                <span className="meta">
                  {store.colorMode === 'filament'
                    ? 'Sunk flush into the model — the slicer cuts the pocket (3MF). Also the TD match thickness.'
                    : 'Sunk flush into the model. A GLB is not cut; use Filament mode + 3MF to print it.'}
                </span>
              </label>
            )}
            {(store.selectedSticker.mode === 'raise' || store.selectedSticker.mode === 'inset') && (
              <label>
                Chamfer (mm)
                <input
                  type="range"
                  min={0}
                  max={MAX_CHAMFER_MM}
                  step={0.05}
                  value={stickerChamferMm(store.selectedSticker)}
                  onPointerDown={() => store.checkpointHistory()}
                  onKeyDown={(e) => {
                    if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                  }}
                  onChange={(e) =>
                    store.updateSticker(store.selectedSticker!.id, {
                      chamferMm: Number(e.target.value),
                    })
                  }
                />
                <span className="meta">
                  {stickerChamferMm(store.selectedSticker) > 0
                    ? `${stickerChamferMm(store.selectedSticker).toFixed(2)} mm bevel on the outline — ${
                        store.selectedSticker.mode === 'raise'
                          ? 'the top slopes down to the model'
                          : 'the pocket narrows toward its floor (the surface stays flush)'
                      }. 45° up to the ${store.selectedSticker.mode === 'raise' ? 'raise' : 'inset'} depth, shallower past it.`
                    : 'Off — square edges.'}
                </span>
              </label>
            )}
            {store.selectedSticker.mode === 'color' && (
              <label>
                Shell (mm)
                <input
                  type="range"
                  min={0.1}
                  max={1.5}
                  step={0.05}
                  value={store.selectedSticker.shellMm}
                  onPointerDown={() => store.checkpointHistory()}
                  onKeyDown={(e) => {
                    if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                  }}
                  onChange={(e) =>
                    store.updateSticker(store.selectedSticker!.id, {
                      shellMm: Number(e.target.value),
                    })
                  }
                />
                {store.colorMode === 'filament' && (
                  <span className="meta">
                    Thicker → less object-filament bleed in posterize matching
                  </span>
                )}
              </label>
            )}
            {store.colorMode === 'filament' && (
              <label>
                Mix colors ({store.selectedSticker.maxColors})
                <input
                  type="range"
                  min={colorSliderMin}
                  max={colorSliderMax}
                  step={1}
                  value={Math.min(
                    colorSliderMax,
                    Math.max(colorSliderMin, store.selectedSticker.maxColors),
                  )}
                  onPointerDown={() => store.checkpointHistory()}
                  onKeyDown={(e) => {
                    if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                  }}
                  onChange={(e) =>
                    store.updateSticker(store.selectedSticker!.id, {
                      maxColors: Number(e.target.value),
                    })
                  }
                />
                <span className="meta">
                  {colorSliderMin} filaments ← → {colorSliderMax} mixed colors
                </span>
              </label>
            )}

            <button
              type="button"
              className="btn ghost"
              onClick={() => setShowAdvanced((v) => !v)}
            >
              {showAdvanced ? 'Hide projection' : 'Projection settings'}
            </button>
            {showAdvanced && (
              <>
                {(store.selectedSticker.mapping ?? 'project') === 'project' && (
                <label>
                  Wrap angle ({store.selectedSticker.wrapDeg ?? 110}°)
                  <input
                    type="range"
                    min={45}
                    max={180}
                    step={1}
                    value={store.selectedSticker.wrapDeg ?? 110}
                    onPointerDown={() => store.checkpointHistory()}
                  onKeyDown={(e) => {
                    if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                  }}
                    onChange={(e) =>
                      store.updateSticker(store.selectedSticker!.id, {
                        wrapDeg: Number(e.target.value),
                      })
                    }
                  />
                  <span className="meta">Max angle from hit normal — past this, samples drop</span>
                </label>
                )}
                <label>
                  Detail ({(store.selectedSticker.cellMm ?? DEFAULT_CELL_MM).toFixed(1)} mm cells)
                  <input
                    type="range"
                    min={0.2}
                    max={2}
                    step={0.1}
                    value={store.selectedSticker.cellMm ?? DEFAULT_CELL_MM}
                    onPointerDown={() => store.checkpointHistory()}
                  onKeyDown={(e) => {
                    if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                  }}
                    onChange={(e) =>
                      store.updateSticker(store.selectedSticker!.id, {
                        cellMm: Number(e.target.value),
                      })
                    }
                  />
                  <span className="meta">
                    Size of one printed colour cell. 0.4 mm ≈ one nozzle line; larger is faster.
                    {effectiveCellMm(store.selectedSticker) >
                    (store.selectedSticker.cellMm ?? DEFAULT_CELL_MM) + 0.005
                      ? ` This sticker is too large for that: its cells are ${effectiveCellMm(
                          store.selectedSticker,
                        ).toFixed(2)} mm (at most ${MAX_GRID} cells per side).`
                      : ''}
                  </span>
                </label>
              </>
            )}

            <button
              type="button"
              className="btn ghost danger"
              onClick={() => store.removeSticker(store.selectedSticker!.id)}
            >
              Delete sticker
            </button>
          </div>
        )}
      </section>

      <section className="panel export">
        <h2>Export</h2>
        {store.colorMode === 'filament' && (
          <>
            <p className="hint">Slicer target (tags the 3MF project for import)</p>
            <div className="mode-row">
              <button
                type="button"
                className={`chip ${store.slicerTarget === 'orca' ? 'on' : ''}`}
                onClick={() => store.setSlicerTarget('orca')}
              >
                Orca
              </button>
              <button
                type="button"
                className={`chip ${store.slicerTarget === 'bambu' ? 'on' : ''}`}
                onClick={() => store.setSlicerTarget('bambu')}
              >
                Bambu
              </button>
              <button
                type="button"
                className={`chip ${store.slicerTarget === 'prusa' ? 'on' : ''}`}
                onClick={() => store.setSlicerTarget('prusa')}
              >
                Prusa
              </button>
            </div>
          </>
        )}
        <button
          type="button"
          className="btn primary wide"
          disabled={!store.modelUrl || exporting}
          onClick={doExport}
        >
          {exporting
            ? 'Exporting…'
            : store.colorMode === 'standard'
              ? 'Download GLB'
              : store.slicerTarget === 'orca'
                ? 'Download 3MF for Orca'
                : store.slicerTarget === 'bambu'
                  ? 'Download 3MF for Bambu'
                  : 'Download 3MF for Prusa'}
        </button>
        <p className="hint">
          {store.colorMode === 'standard'
            ? 'Full-color textured GLB for preview or full-color printers.'
            : store.slicerTarget === 'prusa'
              ? 'PrusaSlicer project: each mix is a solid MMU/XL extruder slot (recipe color). Open as project; load parts as separate objects if prompted.'
              : '3MF with physical filaments plus mixed-filament slots (Orca/Bambu bbs format).'}
        </p>
        {store.colorMode === 'filament' && store.filaments.length > 0 && (
          <button
            type="button"
            className="btn ghost wide"
            disabled={!store.modelUrl || exporting}
            onClick={async () => {
              if (!geometry) return
              setExporting(true)
              try {
                const baseName = (store.modelName ?? 'model').replace(/\.(stl|obj)$/i, '')
                const glb = await exportPrintableGlb({
                  baseGeometry: geometry,
                  baseColor: objectFilament?.color ?? '#CCCCCC',
                  baseName: `${baseName}_base`,
                  stickers: store.stickers,
                  filaments: store.filaments,
                  objectFilament,
                  modelUp,
                  colorMode: 'filament',
                  filename: `${baseName}-stickers.glb`,
                })
                store.setStatus(
                  'Also downloaded quantized GLB preview' +
                    (glb.baseNotWatertight ? " · model isn't watertight, exported as-is" : ''),
                )
              } catch (err) {
                store.setStatus(err instanceof Error ? err.message : 'GLB export failed')
              } finally {
                setExporting(false)
              }
            }}
          >
            Also download GLB preview
          </button>
        )}
      </section>

      {store.status && <p className="status">{store.status}</p>}

      <footer className="sidebar-footer">
        Free software under{' '}
        <a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noreferrer">
          AGPL-3.0-or-later
        </a>
        {' · '}
        <a href="https://github.com/cyambo/Spoolmark" target="_blank" rel="noreferrer">
          Source code
        </a>
        {' · '}
        <a href={`${import.meta.env.BASE_URL}THIRD_PARTY_NOTICES.md`} target="_blank" rel="noreferrer">
          Notices
        </a>
      </footer>
    </aside>
  )
}

function StickerListItem({
  sticker,
  index,
  total,
  active,
  colorMode,
  filaments,
  objectFilament,
  stickers,
  geometry,
  onSelect,
  onMove,
}: {
  sticker: AppStore['stickers'][number]
  index: number
  total: number
  active: boolean
  colorMode: AppStore['colorMode']
  filaments: AppStore['filaments']
  objectFilament: AppStore['filaments'][number] | null
  stickers: AppStore['stickers']
  geometry: THREE.BufferGeometry | null
  onSelect: () => void
  onMove: (delta: number) => void
}) {
  const thumb = usePosterizedImage(
    sticker.imageDataUrl,
    filaments,
    sticker.maxColors,
    colorMode === 'filament',
    objectFilament,
    stickerMatchThicknessMm(sticker),
    colorMode === 'filament'
      ? { stickers, stickerId: sticker.id, baseGeometry: geometry }
      : undefined,
  )

  return (
    <li>
      <button
        type="button"
        className={`sticker-item ${active ? 'active' : ''}`}
        onClick={onSelect}
      >
        <img src={thumb} alt="" />
        <span>
          {sticker.name}
          <span className="meta">
            {' '}
            · {index === 0 ? 'bottom' : index === total - 1 ? 'top' : `L${index + 1}`}
          </span>
        </span>
      </button>
      <div className="mode-row">
        <button
          type="button"
          className="btn ghost"
          disabled={index <= 0}
          onClick={() => onMove(-1)}
          title="Move toward bottom"
        >
          ↓
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={index >= total - 1}
          onClick={() => onMove(1)}
          title="Move toward top"
        >
          ↑
        </button>
      </div>
    </li>
  )
}

function PosterizePreview({
  imageDataUrl,
  filaments,
  maxColors,
  objectFilament,
  thicknessMm,
  stickers,
  stickerId,
  geometry,
}: {
  imageDataUrl: string
  filaments: AppStore['filaments']
  maxColors: number
  objectFilament: AppStore['filaments'][number] | null
  thicknessMm: number
  stickers: AppStore['stickers']
  stickerId: string
  geometry: THREE.BufferGeometry | null
}) {
  const poster = usePosterizedImage(
    imageDataUrl,
    filaments,
    maxColors,
    true,
    objectFilament,
    thicknessMm,
    { stickers, stickerId, baseGeometry: geometry },
  )

  return (
    <div className="posterize-preview">
      <div className="posterize-pair">
        <figure>
          <img src={imageDataUrl} alt="Original" />
          <figcaption>Original</figcaption>
        </figure>
        <figure>
          <img src={poster} alt="Posterized" />
          <figcaption>Stacked over underlayers</figcaption>
        </figure>
      </div>
    </div>
  )
}
