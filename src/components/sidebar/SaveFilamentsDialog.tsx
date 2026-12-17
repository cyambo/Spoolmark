import { useEffect, useRef } from 'react'
import type { AppStore } from '../../hooks/useAppStore'

/**
 * "Save your filaments first?": shown before an action drops filaments that
 * aren't in My filaments (opening a project, removing slots), so a user's
 * spools aren't lost with the project they were set up in.
 */
export function SaveFilamentsDialog({ store }: { store: AppStore }) {
  const ask = store.filamentSaveAsk
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = dialog.current
    if (!d) return
    if (ask && !d.open) d.showModal()
    else if (!ask && d.open) d.close()
  }, [ask])

  const n = ask?.filaments.length ?? 0
  return (
    <dialog
      ref={dialog}
      className="import-dialog"
      aria-labelledby="save-filaments-title"
      onCancel={(e) => {
        e.preventDefault()
        store.answerFilamentSave('cancel')
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) store.answerFilamentSave('cancel')
      }}
    >
      {ask ? (
        <div className="import-dialog-body">
          <h2 id="save-filaments-title">Save your filaments first?</h2>
          <p>
            {ask.reason} {n === 1 ? 'This one isn’t' : 'These aren’t'} in My filaments yet:
          </p>
          <ul className="trim-list">
            {ask.filaments.map((f) => (
              <li key={f.id} className="filament-row">
                <span className="swatch static mini" style={{ background: f.color }} aria-hidden />
                <span>{f.name}</span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="btn primary wide"
            autoFocus
            onClick={() => store.answerFilamentSave('save')}
          >
            Save to My filaments
          </button>
          <button
            type="button"
            className="btn secondary wide"
            onClick={() => store.answerFilamentSave('skip')}
          >
            Don't save
          </button>
          <button
            type="button"
            className="btn ghost wide"
            onClick={() => store.answerFilamentSave('cancel')}
          >
            Cancel
          </button>
        </div>
      ) : null}
    </dialog>
  )
}
