import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppStore } from '../hooks/useAppStore'
import { defaultLibrary, exportLibraryJson } from '../lib/filamentLibrary'
import {
  SAMPLE_TD1S_LINE,
  Td1sLiveReader,
  isWebSerialSupported,
  parseTd1sMeasurement,
  type Td1sMeasurement,
} from '../lib/td1s'

export function FilamentLibraryPanel({ store }: { store: AppStore }) {
  const importInput = useRef<HTMLInputElement>(null)
  const [manualName, setManualName] = useState('')
  const [manualColor, setManualColor] = useState('#C45C26')
  const [manualTd, setManualTd] = useState('')
  const [query, setQuery] = useState('')
  const [listening, setListening] = useState(false)
  const [liveReading, setLiveReading] = useState<Td1sMeasurement | null>(null)
  const [pasteLine, setPasteLine] = useState('')
  const readerRef = useRef<Td1sLiveReader | null>(null)

  useEffect(
    () => () => {
      void readerRef.current?.stop()
    },
    [],
  )

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return store.filaments
    return store.filaments.filter((f) => {
      const hay = `${f.name} ${f.color} ${f.td ?? ''} ${f.brand ?? ''} ${f.material ?? ''} ${f.source}`
      return hay.toLowerCase().includes(q)
    })
  }, [store.filaments, query])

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
    store.setStatus(`${name} saved to this browser’s filament library`)
  }

  const saveMeasurement = (m: Td1sMeasurement) => {
    const name = `TD-1S ${m.color}`
    store.addFilament({
      name,
      color: m.color,
      td: m.td,
      source: 'td1s',
    })
    store.setStatus(`Saved ${m.color} · TD ${m.td} to the local library`)
  }

  const connectTd1s = async () => {
    if (!isWebSerialSupported()) {
      store.setStatus('Web Serial needs Chrome or Edge on desktop')
      return
    }
    if (listening) {
      await readerRef.current?.stop()
      readerRef.current = null
      setListening(false)
      store.setStatus('TD-1S disconnected')
      return
    }
    store.setStatus('Select your TD-1S, then insert filament…')
    const reader = new Td1sLiveReader()
    readerRef.current = reader
    try {
      await reader.start(
        (measurement) => {
          setLiveReading(measurement)
          store.setStatus(`TD-1S live · ${measurement.color} · TD ${measurement.td}`)
        },
        (error) => {
          setListening(false)
          store.setStatus(error.message)
        },
      )
      setListening(true)
      store.setStatus('TD-1S listening — insert filament to capture TD and color')
    } catch (err) {
      readerRef.current = null
      setListening(false)
      store.setStatus(err instanceof Error ? err.message : 'TD-1S connect failed')
    }
  }

  const savePastedLine = () => {
    const parsed = parseTd1sMeasurement(pasteLine.trim())
    if (!parsed) {
      store.setStatus('That is not a TD-1S CSV line (need TD in field 5 and hex in field 6)')
      return
    }
    setLiveReading(parsed)
    saveMeasurement(parsed)
    setPasteLine('')
  }

  const exportLib = () => {
    const blob = new Blob([exportLibraryJson(store.library)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'stick-stl-filaments.json'
    a.click()
    URL.revokeObjectURL(url)
    store.setStatus('Filament library JSON downloaded')
  }

  const onImport = async (file: File | undefined, mode: 'merge' | 'replace') => {
    if (!file) return
    try {
      const text = await file.text()
      const count = store.importLibrary(JSON.parse(text), mode)
      store.setStatus(
        mode === 'replace'
          ? `Replaced library with ${count} filament${count === 1 ? '' : 's'}`
          : `Merged ${count} filament${count === 1 ? '' : 's'} into the local library`,
      )
    } catch (err) {
      store.setStatus(err instanceof Error ? err.message : 'Could not import library')
    }
  }

  return (
    <details className="panel" open>
      <summary>Filament library</summary>
      <p className="hint">
        Saved in this browser. Check a swatch to use it for matching and export. Click a color to
        set the model base.
      </p>
      <p className="meta">
        {store.palette.length} active · {store.filaments.length} saved
      </p>

      <input
        type="search"
        placeholder="Search library"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      <ul className="filament-list">
        {visible.map((f) => {
          const active = store.library.activeIds.includes(f.id)
          return (
            <li key={f.id}>
              <label className="active-toggle" title={active ? 'In palette' : 'Not in palette'}>
                <input
                  type="checkbox"
                  checked={active}
                  onChange={() => store.toggleFilamentActive(f.id)}
                />
              </label>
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
                  {f.source === 'td1s' ? 'TD-1S' : 'Manual'}
                  {store.baseFilamentId === f.id ? ' · base' : ''}
                  {active ? '' : ' · stored'}
                </span>
              </div>
              <input
                className="td-input"
                inputMode="decimal"
                title="HueForge TD — thickness in mm that blocks ~95% of light"
                placeholder="TD"
                value={f.td ?? ''}
                onChange={(e) => {
                  const value = e.target.value.trim()
                  if (value === '') {
                    store.updateFilament(f.id, { td: undefined })
                    return
                  }
                  const td = Number(value)
                  if (Number.isFinite(td)) store.updateFilament(f.id, { td })
                }}
              />
              <input
                type="color"
                value={f.color}
                onChange={(e) => store.updateFilament(f.id, { color: e.target.value.toUpperCase() })}
              />
              <button
                type="button"
                className="btn ghost icon"
                onClick={() => store.removeFilament(f.id)}
                aria-label={`Remove ${f.name}`}
              >
                ×
              </button>
            </li>
          )
        })}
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
          title="HueForge TD (mm at ~95% block)"
          value={manualTd}
          onChange={(e) => setManualTd(e.target.value)}
          className="td-input"
        />
        <button type="button" className="btn" onClick={addManual}>
          Save
        </button>
      </div>

      <div className="td1s-live">
        <button type="button" className="btn secondary" onClick={() => void connectTd1s()}>
          {listening ? 'Disconnect TD-1S' : 'Connect TD-1S'}
        </button>
        {liveReading && (
          <div className="live-reading">
            <span className="live-swatch" style={{ background: liveReading.color }} />
            <span>
              {liveReading.color} · TD {liveReading.td}
            </span>
            <button type="button" className="btn" onClick={() => saveMeasurement(liveReading)}>
              Save reading
            </button>
          </div>
        )}
        <div className="paste-row">
          <input
            placeholder="Paste TD-1S CSV line"
            value={pasteLine}
            onChange={(e) => setPasteLine(e.target.value)}
            aria-label="TD-1S CSV line"
          />
          <button type="button" className="btn" onClick={savePastedLine}>
            Save line
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => setPasteLine(SAMPLE_TD1S_LINE)}
          >
            Sample
          </button>
        </div>
      </div>
      {!isWebSerialSupported() && (
        <p className="hint warn">Web Serial unavailable here — use Chrome/Edge desktop or paste a CSV line.</p>
      )}
      {isWebSerialSupported() && (
        <p className="hint">
          Live listen over Web Serial (115200, VID E4B2 / PID 0045). Keep the port open and save each
          filament, or paste a CSV line from the OLED / serial monitor.
        </p>
      )}

      <input
        ref={importInput}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          void onImport(file, 'merge')
        }}
      />
      <div className="row-2">
        <button type="button" className="btn" onClick={exportLib}>
          Export library
        </button>
        <button type="button" className="btn" onClick={() => importInput.current?.click()}>
          Import JSON
        </button>
      </div>
      <button
        type="button"
        className="btn ghost"
        onClick={() => {
          if (!window.confirm('Replace this browser’s library with the starter swatches?')) return
          store.replaceLibrary(defaultLibrary())
          store.setStatus('Library reset to starter swatches')
        }}
      >
        Reset starters
      </button>
    </details>
  )
}
