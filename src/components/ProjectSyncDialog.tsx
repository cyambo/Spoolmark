import { useEffect, useRef } from 'react'
import type { AppStore } from '../hooks/useAppStore'

/**
 * Asks before a change to a saved spool reaches the same spool in the open
 * project. Closing it any other way leaves the project as it is.
 */
export function ProjectSyncDialog({ store }: { store: AppStore }) {
  const ref = useRef<HTMLDialogElement>(null)
  const sync = store.projectSync
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (sync && !d.open) d.showModal()
    else if (!sync && d.open) d.close()
  }, [sync])

  return (
    <dialog
      ref={ref}
      className="import-dialog"
      aria-labelledby="project-sync-title"
      onClose={() => {
        if (store.projectSync) store.answerProjectSync(false)
      }}
    >
      {sync && (
        <div className="import-dialog-body">
          <h2 id="project-sync-title">Update this project too?</h2>
          <p>
            You changed {sync.length === 1 ? 'a filament' : `${sync.length} filaments`} that this
            project uses: <strong>{sync.map((s) => s.name).join(', ')}</strong>. Updating changes how
            the stickers are matched. My filaments keeps the change either way.
          </p>
          <div className="mode-row">
            <button type="button" className="btn ghost" onClick={() => store.answerProjectSync(false)}>
              Keep the project as it is
            </button>
            <button
              type="button"
              className="btn primary"
              autoFocus
              onClick={() => store.answerProjectSync(true)}
            >
              Update project
            </button>
          </div>
        </div>
      )}
    </dialog>
  )
}
