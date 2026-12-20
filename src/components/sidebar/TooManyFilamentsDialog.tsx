import { useEffect, useRef, useState } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import { KEEP_ALL_FILAMENTS_KEY } from '../../lib/layoutKeys'
import { MIN_FILAMENTS, setupShortName } from '../../lib/printerSetups'

/** The slicer, printer and setup "Keep all" was pressed for, kept in this browser. */
const ACCEPTED_KEY = KEEP_ALL_FILAMENTS_KEY

function loadAccepted(): string | null {
  try {
    return localStorage.getItem(ACCEPTED_KEY)
  } catch {
    return null
  }
}

function saveAccepted(key: string) {
  try {
    localStorage.setItem(ACCEPTED_KEY, key)
  } catch {
    // Storage may be unavailable (private mode); it just won't be remembered.
  }
}

/**
 * Pops up when more filaments are loaded than the printer's filament setup
 * holds: tick the ones to keep and remove the rest, keep them all (swapped by
 * hand), or, when a printer, setup or slicer change caused it, Cancel that.
 */
export function TooManyFilamentsDialog({ store }: { store: AppStore }) {
  const over = store.filaments.length > store.filamentCapacity
  /**
   * Printer + setup whose capacity the user chose to go over ("Keep all"):
   * no more pop-ups for it until another printer or setup is picked, also
   * after a reload.
   */
  const [accepted, setAccepted] = useState<string | null>(() => loadAccepted())
  const setupKey = `${store.slicerTarget}|${store.printerId}|${store.filamentSetupId}`
  const show = over && accepted !== setupKey
  /** Filaments ticked to keep; null until one is ticked or unticked. */
  const [choice, setChoice] = useState<string[] | null>(null)
  // Starts with the object filament, then the list in order, up to the limit.
  const keep = show
    ? (choice?.filter((id) => store.filaments.some((f) => f.id === id)) ??
      [...store.filaments]
        .sort(
          (a, b) =>
            Number(b.id === store.baseFilamentId) - Number(a.id === store.baseFilamentId),
        )
        .slice(0, store.filamentCapacity)
        .map((f) => f.id))
    : null

  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = dialog.current
    if (!d) return
    if (show && !d.open) d.showModal()
    else if (!show && d.open) d.close()
  }, [show])

  const keepAll = () => {
    setChoice(null)
    setAccepted(setupKey)
    saveAccepted(setupKey)
    store.setStatus(
      `Keeping all ${store.filaments.length} filaments · more than the ${store.filamentCapacity} the setup holds`,
    )
  }
  /** Cancel (or Esc): undo the printer change if one caused this, else keep all. */
  const cancel = () => {
    if (!store.canUndoPrinterChange) {
      keepAll()
      return
    }
    setChoice(null)
    store.undoPrinterChange()
  }
  const remove = () => {
    if (!keep) return
    const dropping = store.filaments.filter((f) => !keep.includes(f.id))
    store.guardFilaments(dropping, 'Removing filaments drops them from this project.', () => {
      setChoice(null)
      store.keepFilaments(keep)
    })
  }

  const setupName =
    store.printer && store.filamentSetup
      ? `${store.printer.label} with ${setupShortName(store.filamentSetup)}`
      : null
  const removing = keep ? store.filaments.length - keep.length : 0

  return (
    <dialog
      ref={dialog}
      className="import-dialog"
      aria-labelledby="trim-dialog-title"
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) cancel()
      }}
    >
      {keep ? (
        <div className="import-dialog-body">
          <h2 id="trim-dialog-title">More filaments than the printer holds</h2>
          <p>
            {setupName
              ? `The ${setupName} holds ${store.filamentCapacity} filaments`
              : `This setup holds ${store.filamentCapacity} filaments`}
            ; you have {store.filaments.length}. Keep them all and swap spools by hand during the
            print, or choose the ones to keep.
          </p>
          <ul className="trim-list">
            {store.filaments.map((f, i) => {
              const kept = keep.includes(f.id)
              return (
                <li key={f.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={kept}
                      disabled={!kept && keep.length >= store.filamentCapacity}
                      onChange={() =>
                        setChoice(kept ? keep.filter((id) => id !== f.id) : [...keep, f.id])
                      }
                    />
                    <span className="swatch static mini" style={{ background: f.color }} aria-hidden />
                    <span>
                      #{i + 1} {f.name}
                      {f.id === store.baseFilamentId && <span className="meta"> · object</span>}
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
          <p className="meta">
            Keeping {keep.length} of {store.filamentCapacity}
            {keep.length < MIN_FILAMENTS ? ` · keep at least ${MIN_FILAMENTS}` : ''}
          </p>
          <button
            type="button"
            className="btn primary wide"
            disabled={keep.length < MIN_FILAMENTS || removing < 1}
            onClick={remove}
          >
            Remove {removing} {removing === 1 ? 'filament' : 'filaments'}
          </button>
          <button type="button" className="btn secondary wide" onClick={keepAll}>
            Keep all {store.filaments.length}
          </button>
          {store.canUndoPrinterChange && (
            <button type="button" className="btn ghost wide" onClick={cancel}>
              Cancel
            </button>
          )}
        </div>
      ) : null}
    </dialog>
  )
}
