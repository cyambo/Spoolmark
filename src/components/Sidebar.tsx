import { useEffect, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import type { AppStore } from '../hooks/useAppStore'
import { useStackPreview } from '../hooks/useStackPreview'
import { exportPrintable3mf } from '../lib/export3mf'
import { exportPrintableGlb } from '../lib/exportGlb'
import * as THREE from 'three'
import { projectStickerField, stickerProjectionRes } from '../lib/stickerProjection'
import { FilamentLibraryPanel } from './FilamentLibraryPanel'
import { StickerEditor } from './StickerEditor'

export function Sidebar({
  store,
  geometryRef,
}: {
  store: AppStore
  geometryRef: MutableRefObject<THREE.BufferGeometry | null>
}) {
  const stlInput = useRef<HTMLInputElement>(null)
  const imgInput = useRef<HTMLInputElement>(null)
  const [exporting, setExporting] = useState<'glb' | '3mf' | null>(null)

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

  const loadSample = async (filename: string, missing: string) => {
    try {
      const res = await fetch(`/${filename}`)
      if (!res.ok) throw new Error(missing)
      const blob = await res.blob()
      store.loadStl(new File([blob], filename))
    } catch (err) {
      store.setStatus(err instanceof Error ? err.message : 'Could not load sample')
    }
  }

  const onImage = (file: File | undefined) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') store.beginPlaceSticker(reader.result)
    }
    reader.readAsDataURL(file)
  }

  const doExport = async (format: 'glb' | '3mf') => {
    if (!geometryRef.current) {
      store.setStatus('Load an STL first')
      return
    }
    if (store.palette.length === 0) {
      store.setStatus('Add at least one filament to the library palette')
      return
    }
    setExporting(format)
    store.setStatus(format === '3mf' ? 'Building multi-material 3MF…' : 'Building multi-mesh GLB…')
    try {
      const baseName = (store.modelName ?? 'model').replace(/\.stl$/i, '')
      const shared = {
        baseGeometry: geometryRef.current,
        baseColor: baseFilament?.color ?? '#CCCCCC',
        baseName: `${baseName}_base`,
        stickers: store.stickers,
        filaments: store.palette,
      }
      if (format === '3mf') {
        const result = await exportPrintable3mf({
          ...shared,
          filename: `${baseName}-stickers.3mf`,
        })
        store.setStatus(
          `3MF downloaded · ${result.objectCount} object${result.objectCount === 1 ? '' : 's'} — open in Bambu / Prusa / Cura`,
        )
      } else {
        const result = await exportPrintableGlb({
          ...shared,
          filename: `${baseName}-stickers.glb`,
        })
        store.setStatus(
          `GLB downloaded · ${result.meshCount} mesh${result.meshCount === 1 ? '' : 'es'} — import into your slicer`,
        )
      }
    } catch (err) {
      store.setStatus(err instanceof Error ? err.message : 'Export failed')
    } finally {
      setExporting(null)
    }
  }

  const preview = useStackPreview(
    store.selectedSticker,
    store.palette,
    baseFilament?.color ?? '#C8B8A4',
  )

  const [coverage, setCoverage] = useState<number | null>(null)
  useEffect(() => {
    const sticker = store.selectedSticker
    const geometry = geometryRef.current
    if (!sticker || !geometry) {
      setCoverage(null)
      return
    }
    const { gridW, gridH } = stickerProjectionRes(sticker)
    setCoverage(
      projectStickerField(geometry, sticker, Math.min(16, gridW), Math.min(16, gridH)).coverage,
    )
  }, [store.selectedSticker, store.modelUrl, geometryRef])

  return (
    <aside className="sidebar">
      <header className="brand">
        <div className="brand-mark">Stick</div>
        <div className="brand-sub">STL stickers for multi-material FDM</div>
      </header>

      <details className="panel" open>
        <summary>Model</summary>
        <input
          ref={stlInput}
          type="file"
          accept=".stl,model/stl"
          hidden
          onChange={(e) => onStl(e.target.files?.[0])}
        />
        <button type="button" className="btn primary wide" onClick={() => stlInput.current?.click()}>
          Upload STL
        </button>
        <div className="row-2">
          <button
            type="button"
            className="btn"
            onClick={() => void loadSample('sample-cube.stl', 'Sample cube missing')}
          >
            Sample cube
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => void loadSample('sample-torus.stl', 'Sample torus missing')}
          >
            Sample torus
          </button>
        </div>
        <button
          type="button"
          className="btn wide"
          onClick={() => void loadSample('sample-spiral.stl', 'Sample spiral missing')}
        >
          Sample spiral
        </button>
        {store.modelName && <p className="meta">{store.modelName}</p>}
        <p className="hint">Drag rotates the model. Scroll scales. Esc cancels placement.</p>
      </details>

      <FilamentLibraryPanel store={store} />

      <details className="panel" open>
        <summary>Stickers</summary>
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

        {store.stickers.length === 0 && (
          <p className="hint">Load a model, then add an image or the sample sticker.</p>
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
                <span>
                  {s.name}
                  <em>{s.matchMode === 'nearest' ? 'Nearest' : 'TD stack'}</em>
                </span>
              </button>
            </li>
          ))}
        </ul>

        {store.selectedSticker && (
          <StickerEditor
            sticker={store.selectedSticker}
            paletteCount={store.palette.length}
            previewUrl={preview.previewUrl}
            recipeNote={preview.recipeNote}
            previewBusy={preview.busy}
            coverage={coverage}
            onChange={(patch) => store.updateSticker(store.selectedSticker!.id, patch)}
            onDelete={() => store.removeSticker(store.selectedSticker!.id)}
          />
        )}
      </details>

      <details className="panel export" open>
        <summary>Export</summary>
        <div className="row-2">
          <button
            type="button"
            className="btn primary"
            disabled={!store.modelUrl || exporting !== null}
            onClick={() => void doExport('glb')}
          >
            {exporting === 'glb' ? 'Exporting…' : 'Download GLB'}
          </button>
          <button
            type="button"
            className="btn secondary"
            disabled={!store.modelUrl || exporting !== null}
            onClick={() => void doExport('3mf')}
          >
            {exporting === '3mf' ? 'Exporting…' : 'Download 3MF'}
          </button>
        </div>
        <p className="hint">
          Stickers project onto the mesh, then raise / lower boolean along the surface. GLB for
          MakerWorld-style imports; 3MF for Bambu / Prusa / Cura.
        </p>
      </details>

      {store.status && <p className="status">{store.status}</p>}
    </aside>
  )
}
