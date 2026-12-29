import { useEffect, useRef, useState } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import { onDialogClosed } from '../onDialogClosed'
import type { Td1Scan } from './filamentActions'

/** Optional text field: trimmed, empty = unset. */
const optionalText = (text: string) => (text.trim() ? text : undefined)

/** Imported filament: what a TD-1 scan just added, to name before going on. */
export function ImportedFilamentDialog({
  store,
  td1,
  materialListId,
}: {
  store: AppStore
  td1: Td1Scan
  materialListId: string
}) {
  const imported = td1.imported
  const setImported = td1.setImported
  const [saveImported, setSaveImported] = useState(false)
  // Unticked again for each new scan.
  const [askedId, setAskedId] = useState<string | null>(null)
  if ((imported?.id ?? null) !== askedId) {
    setAskedId(imported?.id ?? null)
    setSaveImported(false)
  }
  const ref = useRef<HTMLDialogElement>(null)
  const close = () => {
    if (imported && !imported.name.trim()) {
      store.updateFilament(imported.id, { name: imported.defaultName })
    }
    if (imported && saveImported) {
      const f = store.filaments.find((x) => x.id === imported.id)
      const name = imported.name.trim() || imported.defaultName
      if (f) {
        store.saveToMyFilaments([{ ...f, name }])
        store.setStatus(`Saved ${name} to My filaments`)
      }
    }
    setImported(null)
  }
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (imported && !d.open) d.showModal()
    else if (!imported && d.open) d.close()
  }, [imported])

  return (
    <dialog
      ref={ref}
      className="import-dialog"
      aria-labelledby="import-dialog-title"
      onClose={onDialogClosed(close)}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      {imported ? (
        <form method="dialog" className="import-dialog-body">
          <h2 id="import-dialog-title">Imported filament</h2>
          <div className="import-dialog-swatch" style={{ background: imported.color }} />
          <label className="import-dialog-name">
            <span className="meta">Name</span>
            <input
              type="text"
              value={imported.name}
              placeholder={imported.defaultName}
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => {
                const name = e.target.value
                setImported({ ...imported, name })
                store.updateFilament(imported.id, { name: name.trim() || imported.defaultName })
              }}
            />
          </label>
          <div className="import-dialog-material">
            <label className="import-dialog-name">
              <span className="meta">Material</span>
              <input
                type="text"
                list={materialListId}
                placeholder="PLA"
                value={imported.material}
                onChange={(e) => {
                  const material = e.target.value
                  setImported({ ...imported, material })
                  store.updateFilament(imported.id, { material: optionalText(material) })
                }}
              />
            </label>
            <label className="import-dialog-name">
              <span className="meta">Brand</span>
              <input
                type="text"
                placeholder="Generic"
                value={imported.brand}
                onChange={(e) => {
                  const brand = e.target.value
                  setImported({ ...imported, brand })
                  store.updateFilament(imported.id, { brand: optionalText(brand) })
                }}
              />
            </label>
          </div>
          <dl className="import-dialog-stats">
            <div>
              <dt>Color</dt>
              <dd>{imported.color}</dd>
            </div>
            <div>
              <dt>TD</dt>
              <dd>{imported.td}</dd>
            </div>
          </dl>
          <label className="inline-label filament-library-check">
            <input
              type="checkbox"
              checked={saveImported}
              onChange={(e) => setSaveImported(e.target.checked)}
            />
            Save to My filaments
          </label>
          {!imported.hasColor ? (
            <p className="meta">No color sensor on this unit — color taken from the Add filament window.</p>
          ) : null}
          <button type="submit" className="btn primary wide">
            OK
          </button>
        </form>
      ) : null}
    </dialog>
  )
}
