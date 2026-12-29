import { useEffect, useRef, useState, type ChangeEvent, type Dispatch, type SetStateAction } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import {
  MAX_PRINTER_MM,
  MIN_PRINTER_MM,
  newCustomPrinterId,
  parseFilamentCount,
  parsePrinterMm,
  type CustomPrinter,
} from '../../lib/customPrinters'
import { NEW_CUSTOM_PRINTER, type CustomPrinterDraft } from './customPrinterDraft'
import { MAX_FILAMENTS } from '../../lib/printerSetups'
import { onDialogClosed } from '../onDialogClosed'

function draftOf(p: CustomPrinter): CustomPrinterDraft {
  return {
    id: p.id,
    name: p.name,
    width: String(p.bed[0]),
    depth: String(p.bed[1]),
    height: String(p.height),
    filaments: String(p.filaments),
  }
}

/**
 * Printers the user describes by hand: a name, bed size, build height and
 * how many filaments it holds. They join the Printer menu under "Custom".
 */
export function CustomPrinters({ store }: { store: AppStore }) {
  const [draft, setDraft] = useState<CustomPrinterDraft | null>(null)
  return (
    <div className="custom-printers">
      <p className="hint">Custom printers</p>
      {store.customPrinters.length ? (
        <ul className="saved-printer-list custom-printer-list">
          {store.customPrinters.map((p) => (
            <li key={p.id}>
              <div className="filament-info">
                <strong className="saved-printer-name">{p.name}</strong>
                <span className="meta">
                  {p.bed[0]} × {p.bed[1]} × {p.height} mm · {p.filaments}{' '}
                  {p.filaments === 1 ? 'filament' : 'filaments'}
                </span>
              </div>
              <button type="button" className="btn ghost" onClick={() => setDraft(draftOf(p))}>
                Edit
              </button>
              <button
                type="button"
                className="btn ghost icon"
                aria-label={`Delete custom printer ${p.name}`}
                title="Delete"
                onClick={() => {
                  if (window.confirm(`Delete the custom printer "${p.name}"?`)) {
                    store.deleteCustomPrinter(p.id)
                  }
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <button type="button" className="btn ghost" onClick={() => setDraft({ ...NEW_CUSTOM_PRINTER })}>
        Add custom printer
      </button>

      <CustomPrinterDialog store={store} draft={draft} setDraft={setDraft} />
    </div>
  )
}

/** The window that adds or edits a custom printer; open while there is a draft. */
export function CustomPrinterDialog({
  store,
  draft,
  setDraft,
}: {
  store: AppStore
  draft: CustomPrinterDraft | null
  setDraft: Dispatch<SetStateAction<CustomPrinterDraft | null>>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = dialog.current
    if (!d) return
    if (draft && !d.open) d.showModal()
    else if (!draft && d.open) d.close()
  }, [draft])

  const name = draft?.name.trim() ?? ''
  const width = draft ? parsePrinterMm(draft.width) : null
  const depth = draft ? parsePrinterMm(draft.depth) : null
  const height = draft ? parsePrinterMm(draft.height) : null
  const filaments = draft ? parseFilamentCount(draft.filaments) : null
  const valid = !!name && width != null && depth != null && height != null && filaments != null

  const save = () => {
    if (!draft || !valid) return
    store.saveCustomPrinter({
      id: draft.id ?? newCustomPrinterId(),
      name,
      bed: [width, depth],
      height,
      filaments,
    })
    setDraft(null)
  }

  const set = (key: keyof Omit<CustomPrinterDraft, 'id'>) => (e: ChangeEvent<HTMLInputElement>) =>
    setDraft((d) => (d ? { ...d, [key]: e.target.value } : d))

  const mmField = (key: 'width' | 'depth' | 'height', label: string, ok: boolean) => (
    <label className="custom-printer-field">
      <span>{label} (mm)</span>
      <input
        type="number"
        inputMode="decimal"
        min={MIN_PRINTER_MM}
        max={MAX_PRINTER_MM}
        step="any"
        value={draft?.[key] ?? ''}
        aria-invalid={!ok}
        onChange={set(key)}
      />
    </label>
  )

  return (
    <dialog
      ref={dialog}
      className="import-dialog"
      aria-labelledby="custom-printer-dialog-title"
      onClose={onDialogClosed(() => setDraft(null))}
      onClick={(e) => {
        if (e.target === e.currentTarget) setDraft(null)
      }}
    >
      {draft ? (
        <form
          className="import-dialog-body custom-printer-form"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <h2 id="custom-printer-dialog-title">
            {draft.id ? 'Edit custom printer' : 'Add custom printer'}
          </h2>
          <label className="import-dialog-name">
            <span className="hint">Name</span>
            <input
              value={draft.name}
              maxLength={60}
              placeholder="My printer"
              autoFocus
              onChange={set('name')}
            />
          </label>
          <div className="custom-printer-grid">
            {mmField('width', 'Bed width', width != null)}
            {mmField('depth', 'Bed depth', depth != null)}
            {mmField('height', 'Max height', height != null)}
            <label className="custom-printer-field">
              <span>Filaments</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_FILAMENTS}
                step={1}
                value={draft.filaments}
                aria-invalid={filaments == null}
                onChange={set('filaments')}
              />
            </label>
          </div>
          <p className="meta">
            Sizes from {MIN_PRINTER_MM} to {MAX_PRINTER_MM} mm; up to {MAX_FILAMENTS} filaments.
            The model is centered on this bed. The 3MF keeps the printer selected in your slicer,
            so pick your own preset there.
          </p>
          <div className="custom-printer-actions">
            <button type="button" className="btn ghost" onClick={() => setDraft(null)}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={!valid}>
              Save
            </button>
          </div>
        </form>
      ) : null}
    </dialog>
  )
}
