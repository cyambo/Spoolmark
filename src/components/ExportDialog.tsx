import { useEffect, useId, useRef, useState } from 'react'
import type * as THREE from 'three'
import type { AppStore } from '../hooks/useAppStore'
import type { Filament } from '../types'
import { onDialogClosed } from './onDialogClosed'
import { ExportActions } from './sidebar/ExportActions'

/** File › Export…: the color change estimate and the downloads. */
export function ExportDialog({
  open,
  onClose,
  onExported,
  ...props
}: {
  open: boolean
  onClose: () => void
  /** A file downloaded; `message` says what is in it and what to watch for. */
  onExported: (message: string) => void
  store: AppStore
  geometry: THREE.BufferGeometry | null
  objectFilament: Filament | null
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  // The typed file name is kept while the window is closed, until another model is loaded.
  const [typed, setTyped] = useState<{ model: string | null; name: string } | null>(null)
  const model = props.store.modelName
  const fileName = typed && typed.model === model ? typed.name : null
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className="import-dialog preferences-dialog"
      aria-labelledby={titleId}
      onClose={onDialogClosed(() => {
        if (open) onClose()
      })}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {open ? (
        <ExportDialogBody
          titleId={titleId}
          onClose={onClose}
          fileName={fileName}
          setFileName={(name) => setTyped({ model, name })}
          onExported={(message) => {
            onExported(message)
            onClose()
          }}
          {...props}
        />
      ) : null}
    </dialog>
  )
}

function ExportDialogBody({
  titleId,
  onClose,
  store,
  geometry,
  objectFilament,
  fileName,
  setFileName,
  onExported,
}: {
  titleId: string
  onClose: () => void
  onExported: (message: string) => void
  fileName: string | null
  setFileName: (name: string) => void
  store: AppStore
  geometry: THREE.BufferGeometry | null
  objectFilament: Filament | null
}) {
  const [exporting, setExporting] = useState(false)
  // The sidebar's status line is behind the dialog, so repeat it here once an export starts.
  const [started, setStarted] = useState(false)
  return (
    <div className="import-dialog-body preferences-body">
      <h2 id={titleId}>Export</h2>
      <ExportActions
        store={store}
        geometry={geometry}
        objectFilament={objectFilament}
        fileName={fileName}
        setFileName={setFileName}
        onExported={onExported}
        exporting={exporting}
        setExporting={(value) => {
          setStarted(true)
          setExporting(value)
        }}
      />
      {started && store.status ? (
        <p className="hint" role="status">
          {store.status}
        </p>
      ) : null}
      <div className="dialog-actions">
        <button type="button" className="btn ghost" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}
