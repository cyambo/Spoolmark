import { useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import type { AppStore } from '../hooks/useAppStore'
import { isWebSerialSupported, readTd1sOnce, requestTd1sPort } from '../lib/td1s'
import { exportPrintableGlb } from '../lib/exportGlb'
import type { StickerMode } from '../types'
import * as THREE from 'three'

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
  const [manualName, setManualName] = useState('')
  const [manualColor, setManualColor] = useState('#C45C26')
  const [manualTd, setManualTd] = useState('')
  const [scanning, setScanning] = useState(false)
  const [exporting, setExporting] = useState(false)

  const baseFilament =
    store.filaments.find((f) => f.id === store.baseFilamentId) ?? store.filaments[0]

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

  const addManual = () => {
    const name = manualName.trim() || `Filament ${store.filaments.length + 1}`
    const td = manualTd.trim() === '' ? undefined : Number(manualTd)
    store.addFilament({
      name,
      color: manualColor,
      td: Number.isFinite(td) ? td : undefined,
      source: 'manual',
    })
    setManualName('')
    setManualTd('')
    store.setStatus(`Added ${name}`)
  }

  const scanTd1s = async () => {
    if (!isWebSerialSupported()) {
      store.setStatus('Web Serial needs Chrome or Edge on desktop')
      return
    }
    setScanning(true)
    store.setStatus('Select your TD-1S, then insert filament…')
    try {
      const port = await requestTd1sPort()
      const m = await readTd1sOnce(port, 45000)
      const name = `TD-1S ${m.color}`
      store.addFilament({
        name,
        color: m.color,
        td: m.td,
        source: 'td1s',
      })
      store.setStatus(`Scanned ${m.color} · TD ${m.td}`)
    } catch (err) {
      store.setStatus(err instanceof Error ? err.message : 'TD-1S scan failed')
    } finally {
      setScanning(false)
    }
  }

  const doExport = async () => {
    if (!geometryRef.current) {
      store.setStatus('Load an STL first')
      return
    }
    if (store.filaments.length === 0) {
      store.setStatus('Add at least one filament')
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
        filaments: store.filaments,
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

      <section className="panel">
        <h2>Filaments</h2>
        <p className="hint">
          Palette for sticker color matching. TD is stored for later — v1 maps nearest solid colors
          only (no stacking).
        </p>
        <ul className="filament-list">
          {store.filaments.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                className={`swatch ${store.baseFilamentId === f.id ? 'base' : ''}`}
                style={{ background: f.color }}
                title="Set as base model color"
                onClick={() => store.setBaseFilamentId(f.id)}
              />
              <div className="filament-info">
                <input
                  className="inline-input"
                  value={f.name}
                  onChange={(e) => store.updateFilament(f.id, { name: e.target.value })}
                />
                <span className="meta">
                  {f.color}
                  {f.td != null ? ` · TD ${f.td}` : ''}
                  {f.source === 'td1s' ? ' · TD-1S' : ''}
                  {store.baseFilamentId === f.id ? ' · base' : ''}
                </span>
              </div>
              <input
                type="color"
                value={f.color}
                onChange={(e) => store.updateFilament(f.id, { color: e.target.value.toUpperCase() })}
              />
              <button
                type="button"
                className="btn ghost icon"
                onClick={() => store.removeFilament(f.id)}
                aria-label="Remove filament"
              >
                ×
              </button>
            </li>
          ))}
        </ul>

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

        <button
          type="button"
          className="btn secondary"
          onClick={scanTd1s}
          disabled={scanning}
        >
          {scanning ? 'Waiting for TD-1S…' : 'Scan with TD-1S'}
        </button>
        {!isWebSerialSupported() && (
          <p className="hint warn">Web Serial unavailable here — use Chrome/Edge desktop.</p>
        )}
      </section>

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
            <label>
              Max colors
              <input
                type="range"
                min={1}
                max={Math.max(1, store.filaments.length)}
                step={1}
                value={store.selectedSticker.maxColors}
                onChange={(e) =>
                  store.updateSticker(store.selectedSticker!.id, {
                    maxColors: Number(e.target.value),
                  })
                }
              />
            </label>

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
          Multi-mesh GLB: base + one body per filament color so slicers can auto-assign materials.
        </p>
      </section>

      {store.status && <p className="status">{store.status}</p>}
    </aside>
  )
}
