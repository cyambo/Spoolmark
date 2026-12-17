import { useState } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import { findPrinter, type PrinterProfile } from '../../lib/printerProfiles'
import type { SavedPrinter } from '../../lib/savedPrinters'

const SLICER_LABEL = { orca: 'Orca', bambu: 'Bambu', snapmaker: 'Snapmaker Orca', prusa: 'Prusa' } as const

function summary(p: SavedPrinter, custom: readonly PrinterProfile[]): string {
  const preset = findPrinter(p.printerId, p.slicerTarget, custom)
  return [
    SLICER_LABEL[p.slicerTarget],
    preset?.label ?? "slicer's printer",
    `${p.nozzleMm} mm`,
    `${p.filaments.length} filaments`,
  ].join(' · ')
}

/**
 * Printers saved for later: each keeps the slicer, printer preset, nozzle and
 * filaments, so switching machines is one click.
 */
export function SavedPrinters({ store }: { store: AppStore }) {
  const [name, setName] = useState('')
  const trimmed = name.trim()
  const replaces = store.savedPrinters.some(
    (p) => p.name.trim().toLowerCase() === trimmed.toLowerCase(),
  )
  const save = () => {
    if (!trimmed) return
    store.saveCurrentPrinter(trimmed)
    setName('')
  }

  return (
    <div className="saved-printers">
      <p className="hint">Saved printers</p>
      {store.savedPrinters.length ? (
        <ul className="saved-printer-list">
          {store.savedPrinters.map((p) => (
            <li key={p.id}>
              <div className="saved-printer-swatches" aria-hidden="true">
                {p.filaments.map((f) => (
                  <span key={f.id} style={{ background: f.color }} title={f.name} />
                ))}
              </div>
              <div className="filament-info">
                <strong className="saved-printer-name">{p.name}</strong>
                <span className="meta">{summary(p, store.customProfiles)}</span>
              </div>
              <button type="button" className="btn ghost" onClick={() => store.applySavedPrinter(p.id)}>
                Load
              </button>
              <button
                type="button"
                className="btn ghost icon"
                aria-label={`Delete saved printer ${p.name}`}
                title="Delete"
                onClick={() => {
                  if (window.confirm(`Delete the saved printer "${p.name}"?`)) {
                    store.deleteSavedPrinter(p.id)
                  }
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">No saved printers yet.</p>
      )}
      <form
        className="saved-printer-save"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <input
          placeholder="Printer name"
          aria-label="Saved printer name"
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="btn ghost" disabled={!trimmed}>
          {replaces ? 'Update' : 'Save current'}
        </button>
      </form>
      <p className="hint">
        Saves the slicer target, printer, filament setup, nozzle and filaments as they are now. Load
        puts them all back.
      </p>
    </div>
  )
}
