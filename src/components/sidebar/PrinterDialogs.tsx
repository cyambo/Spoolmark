import { useEffect, useRef, useState, type ReactNode } from 'react'
import type * as THREE from 'three'
import type { AppStore } from '../../hooks/useAppStore'
import { onDialogClosed } from '../onDialogClosed'
import { useCancelEdits } from '../useCancelEdits'
import { NEW_CUSTOM_PRINTER, type CustomPrinterDraft } from './customPrinterDraft'
import { CustomPrinterDialog } from './CustomPrinters'
import {
  FilamentSetupField,
  LayerHeightFields,
  NozzleChips,
  PrinterModelField,
  PrinterSettings,
  SlicerChips,
} from './PrinterPanel'

/** The windows the Printer menu and the Printer panel open. */
export type PrinterDialogId = 'settings' | 'save' | 'model' | 'setup' | 'slicer' | 'nozzle' | 'custom' | 'layer'

export function PrinterDialogs({
  open,
  store,
  geometry,
  onClose,
}: {
  open: PrinterDialogId | null
  store: AppStore
  geometry: THREE.BufferGeometry | null
  onClose: () => void
}) {
  const revert = useCancelEdits(store, open !== null)
  const cancel = () => {
    revert()
    onClose()
  }
  return (
    <>
      <PrinterWindow
        open={open === 'settings'}
        title="Printer settings"
        wide
        onClose={onClose}
        onCancel={cancel}
      >
        <div className="panel">
          <PrinterSettings store={store} geometry={geometry} />
        </div>
      </PrinterWindow>
      {/* Nothing changes until Save, so its one button is Cancel. */}
      <PrinterWindow
        open={open === 'save'}
        title="Save current printer"
        onClose={onClose}
        onCancel={onClose}
        cancelOnly
      >
        <SaveForm store={store} onSaved={onClose} />
      </PrinterWindow>
      <PrinterWindow open={open === 'model'} title="Select printer model" onClose={onClose} onCancel={cancel}>
        <div className="panel">
          <PrinterModelField store={store} geometry={geometry} idPrefix="model-" />
        </div>
      </PrinterWindow>
      <PrinterWindow open={open === 'setup'} title="Filament setup" onClose={onClose} onCancel={cancel}>
        <div className="panel">
          <FilamentSetupField store={store} idPrefix="setup-" />
        </div>
      </PrinterWindow>
      <PrinterWindow open={open === 'slicer'} title="Slicer" onClose={onClose} onCancel={cancel}>
        <div className="panel">
          <SlicerChips store={store} />
        </div>
      </PrinterWindow>
      <PrinterWindow open={open === 'nozzle'} title="Nozzle size" onClose={onClose} onCancel={cancel}>
        <div className="panel">
          <NozzleChips store={store} />
        </div>
      </PrinterWindow>
      <PrinterWindow open={open === 'layer'} title="Layer height" onClose={onClose} onCancel={cancel}>
        <div className="panel">
          <LayerHeightFields store={store} />
        </div>
      </PrinterWindow>
      <NewCustomPrinter open={open === 'custom'} store={store} onClose={onClose} />
    </>
  )
}

function PrinterWindow({
  open,
  title,
  wide,
  onClose,
  onCancel,
  cancelOnly,
  children,
}: {
  open: boolean
  title: string
  wide?: boolean
  onClose: () => void
  onCancel: () => void
  cancelOnly?: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className={`import-dialog printer-dialog${wide ? ' wide' : ''}`}
      aria-label={title}
      onClose={onDialogClosed(onClose)}
      // Pressing on the backdrop closes it; a drag that ends there doesn't.
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {open ? (
        <div className="printer-dialog-body">
          <h2>{title}</h2>
          {children}
          <div className="dialog-actions">
            <button type="button" className="btn ghost" onClick={onCancel}>
              Cancel
            </button>
            {!cancelOnly && (
              <button type="button" className="btn ghost" onClick={onClose}>
                Done
              </button>
            )}
          </div>
        </div>
      ) : null}
    </dialog>
  )
}

function SaveForm({ store, onSaved }: { store: AppStore; onSaved: () => void }) {
  const [name, setName] = useState('')
  const trimmed = name.trim()
  const replaces = store.savedPrinters.some(
    (p) => p.name.trim().toLowerCase() === trimmed.toLowerCase(),
  )
  return (
    <form
      className="saved-printer-save"
      onSubmit={(e) => {
        e.preventDefault()
        if (!trimmed) return
        store.saveCurrentPrinter(trimmed)
        onSaved()
      }}
    >
      <input
        placeholder="Printer name"
        aria-label="Saved printer name"
        value={name}
        maxLength={60}
        autoFocus
        onChange={(e) => setName(e.target.value)}
      />
      <button type="submit" className="btn primary" disabled={!trimmed}>
        {replaces ? 'Update' : 'Save'}
      </button>
    </form>
  )
}

/** Add custom printer, starting empty each time it is opened. */
function NewCustomPrinter({
  open,
  store,
  onClose,
}: {
  open: boolean
  store: AppStore
  onClose: () => void
}) {
  const [draft, setDraft] = useState<CustomPrinterDraft | null>(null)
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    setDraft(open ? { ...NEW_CUSTOM_PRINTER } : null)
  }
  return (
    <CustomPrinterDialog
      store={store}
      draft={draft}
      // The dialog only clears the draft when it is saved or canceled.
      setDraft={(next) => {
        setDraft(next)
        if (next === null) onClose()
      }}
    />
  )
}
