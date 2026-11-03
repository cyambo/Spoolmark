import { useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import type { AppStore } from '../hooks/useAppStore'
import { exportPrintableGlb } from '../lib/exportGlb'
import type { StickerMode } from '../types'
import * as THREE from 'three'
import { FilamentLibraryPanel } from './FilamentLibraryPanel'

const MODES: { id: StickerMode; label: string }[] = [
  { id: 'color', label: 'Color' },
  { id: 'raise', label: 'Raise' },
  { id: 'recess', label: 'Recess' },
  { id: 'combined', label: 'Combined' },
]

export function Sidebar({
  store,
  geometryRef,
}: {
  store: AppStore
  geometryRef: MutableRefObject<THREE.BufferGeometry | null>
}) {
  const stlInput = useRef<HTMLInputElement>(null)
  const imgInput = useRef<HTMLInputElement>(null)
  const [exporting, setExporting] = useState(false)

  const baseFilament =
    store.palette.find((f) => f.id === store.baseFilamentId) ??
    store.filaments.find((f) => f.id === store.baseFilamentId) ??
    store.palette[0]

  const onStl = (file: File | undefined) => {
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.stl')) {
      store.setStatus('Please choose an .stl file')
      return
    }
    store.loadStl(file)
  }

  const onImage = (file: File | undefined) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') store.beginPlaceSticker(reader.result)
    }
    reader.readAsDataURL(file)
  }

  const doExport = async () => {
    if (!geometryRef.current) {
      store.setStatus('Load an STL first')
      return
    }
    if (store.palette.length === 0) {
      store.setStatus('Add at least one filament to the library palette')
      return
    }
    setExporting(true)
    store.setStatus('Building multi-mesh GLB…')
    try {
      const baseName = (store.modelName ?? 'model').replace(/\.stl$/i, '')
      await exportPrintableGlb({
        baseGeometry: geometryRef.current,
        baseColor: baseFilament?.color ?? '#CCCCCC',
        baseName: `${baseName}_base`,
        stickers: store.stickers,
        filaments: store.palette,
        filename: `${baseName}-stickers.glb`,
      })
      store.setStatus('GLB downloaded — import into your slicer')
    } catch (err) {
      store.setStatus(err instanceof Error ? err.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  return (
    <aside className="sidebar">
      <header className="brand">
        <div className="brand-mark">Stick</div>
        <div className="brand-sub">STL → stickers → GLB</div>
      </header>

      <section className="panel">
        <h2>Model</h2>
        <input
          ref={stlInput}
          type="file"
          accept=".stl,model/stl"
          hidden
          onChange={(e) => onStl(e.target.files?.[0])}
        />
        <div className="row-2">
          <button type="button" className="btn primary" onClick={() => stlInput.current?.click()}>
            Upload STL
          </button>
          <button
            type="button"
            className="btn"
            onClick={async () => {
              try {
                const res = await fetch('/sample-cube.stl')
                if (!res.ok) throw new Error('Sample cube missing')
                const blob = await res.blob()
                store.loadStl(new File([blob], 'sample-cube.stl'))
              } catch (err) {
                store.setStatus(err instanceof Error ? err.message : 'Could not load sample')
              }
            }}
          >
            Sample cube
          </button>
        </div>
        {store.modelName && <p className="meta">{store.modelName}</p>}
        <p className="hint">Drag to rotate the model · scroll to scale · camera stays fixed</p>
      </section>

      <FilamentLibraryPanel store={store} />

      <section className="panel">
        <h2>Stickers</h2>
        <input
          ref={imgInput}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={(e) => onImage(e.target.files?.[0])}
        />
        <div className="row-2">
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
            className="btn"
            disabled={!store.modelUrl}
            onClick={async () => {
              try {
                const res = await fetch('/sample-sticker.png')
                if (!res.ok) throw new Error('Sample sticker missing')
                const blob = await res.blob()
                const reader = new FileReader()
                reader.onload = () => {
                  if (typeof reader.result === 'string') store.beginPlaceSticker(reader.result)
                }
                reader.readAsDataURL(blob)
              } catch (err) {
                store.setStatus(err instanceof Error ? err.message : 'Could not load sample sticker')
              }
            }}
          >
            Sample sticker
          </button>
        </div>
        {store.placeMode && (
          <button type="button" className="btn ghost" onClick={() => store.setPlaceMode(false)}>
            Cancel placement
          </button>
        )}

        <ul className="sticker-list">
          {store.stickers.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className={`sticker-item ${store.selectedStickerId === s.id ? 'active' : ''}`}
                onClick={() => store.setSelectedStickerId(s.id)}
              >
                <img src={s.imageDataUrl} alt="" />
                <span>{s.name}</span>
              </button>
            </li>
          ))}
        </ul>

        {store.selectedSticker && (
          <div className="sticker-editor">
            <label>
              Name
              <input
                value={store.selectedSticker.name}
                onChange={(e) =>
                  store.updateSticker(store.selectedSticker!.id, { name: e.target.value })
                }
              />
            </label>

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

            <label>
              Width (mm-ish)
              <input
                type="range"
                min={2}
                max={80}
                step={0.5}
                value={store.selectedSticker.width}
                onChange={(e) =>
                  store.updateSticker(store.selectedSticker!.id, {
                    width: Number(e.target.value),
                  })
                }
              />
            </label>
            <label>
              Height
              <input
                type="range"
                min={2}
                max={80}
                step={0.5}
                value={store.selectedSticker.height}
                onChange={(e) =>
                  store.updateSticker(store.selectedSticker!.id, {
                    height: Number(e.target.value),
                  })
                }
              />
            </label>
            <label>
              Rotation
              <input
                type="range"
                min={-Math.PI}
                max={Math.PI}
                step={0.01}
                value={store.selectedSticker.rotation}
                onChange={(e) =>
                  store.updateSticker(store.selectedSticker!.id, {
                    rotation: Number(e.target.value),
                  })
                }
              />
            </label>
            {(store.selectedSticker.mode === 'raise' ||
              store.selectedSticker.mode === 'combined') && (
              <label>
                Raise (mm)
                <input
                  type="range"
                  min={0.1}
                  max={3}
                  step={0.05}
                  value={store.selectedSticker.raiseMm}
                  onChange={(e) =>
                    store.updateSticker(store.selectedSticker!.id, {
                      raiseMm: Number(e.target.value),
                    })
                  }
                />
              </label>
            )}
            {(store.selectedSticker.mode === 'recess' ||
              store.selectedSticker.mode === 'combined') && (
              <label>
                Recess (mm)
                <input
                  type="range"
                  min={0.1}
                  max={3}
                  step={0.05}
                  value={store.selectedSticker.recessMm}
                  onChange={(e) =>
                    store.updateSticker(store.selectedSticker!.id, {
                      recessMm: Number(e.target.value),
                    })
                  }
                />
              </label>
            )}
            <div className="mode-row">
              <button
                type="button"
                className={`chip ${(store.selectedSticker.matchMode ?? 'stack') === 'nearest' ? 'on' : ''}`}
                onClick={() =>
                  store.updateSticker(store.selectedSticker!.id, { matchMode: 'nearest' })
                }
              >
                Nearest
              </button>
              <button
                type="button"
                className={`chip ${(store.selectedSticker.matchMode ?? 'stack') === 'stack' ? 'on' : ''}`}
                onClick={() =>
                  store.updateSticker(store.selectedSticker!.id, { matchMode: 'stack' })
                }
              >
                TD stack
              </button>
            </div>

            {(store.selectedSticker.matchMode ?? 'stack') === 'nearest' ? (
              <label>
                Max colors
                <input
                  type="range"
                  min={1}
                  max={Math.max(1, store.palette.length)}
                  step={1}
                  value={store.selectedSticker.maxColors}
                  onChange={(e) =>
                    store.updateSticker(store.selectedSticker!.id, {
                      maxColors: Number(e.target.value),
                    })
                  }
                />
              </label>
            ) : (
              <>
                <p className="hint">
                  Stacks thin layers using each filament’s TD so mixed colors can print from the
                  palette you have. Front-lit uses a ~10× TD scale (HueForge-style).
                </p>
                <label>
                  Layer height {store.selectedSticker.layerHeightMm ?? 0.08} mm
                  <input
                    type="range"
                    min={0.04}
                    max={0.2}
                    step={0.02}
                    value={store.selectedSticker.layerHeightMm ?? 0.08}
                    onChange={(e) =>
                      store.updateSticker(store.selectedSticker!.id, {
                        layerHeightMm: Number(e.target.value),
                      })
                    }
                  />
                </label>
                <label>
                  Max layers {store.selectedSticker.maxLayers ?? 8}
                  <input
                    type="range"
                    min={1}
                    max={12}
                    step={1}
                    value={store.selectedSticker.maxLayers ?? 8}
                    onChange={(e) =>
                      store.updateSticker(store.selectedSticker!.id, {
                        maxLayers: Number(e.target.value),
                      })
                    }
                  />
                </label>
                <div className="mode-row">
                  <button
                    type="button"
                    className={`chip ${(store.selectedSticker.lighting ?? 'front') === 'front' ? 'on' : ''}`}
                    onClick={() =>
                      store.updateSticker(store.selectedSticker!.id, { lighting: 'front' })
                    }
                  >
                    Front-lit
                  </button>
                  <button
                    type="button"
                    className={`chip ${store.selectedSticker.lighting === 'back' ? 'on' : ''}`}
                    onClick={() =>
                      store.updateSticker(store.selectedSticker!.id, { lighting: 'back' })
                    }
                  >
                    Backlit
                  </button>
                </div>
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
        <button
          type="button"
          className="btn primary wide"
          disabled={!store.modelUrl || exporting}
          onClick={doExport}
        >
          {exporting ? 'Exporting…' : 'Download GLB'}
        </button>
        <p className="hint">
          Multi-mesh GLB: base + one body per filament. TD stack stickers export as layered shells
          of those same filaments.
        </p>
      </section>

      {store.status && <p className="status">{store.status}</p>}
    </aside>
  )
}
