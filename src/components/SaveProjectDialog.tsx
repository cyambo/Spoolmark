import { useEffect, useId, useRef, useState } from 'react'
import { cleanProjectName } from '../lib/projectName'
import { onDialogClosed } from './onDialogClosed'

/**
 * Asks what to call the project, on its first save and for Save project as….
 * `suggested` is filled in and selected; null keeps the dialog shut.
 */
export function SaveProjectDialog({
  suggested,
  onSave,
  onClose,
}: {
  suggested: string | null
  onSave: (name: string) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const titleId = useId()
  const open = suggested !== null
  const [name, setName] = useState('')

  const [shownFor, setShownFor] = useState<string | null>(null)
  if (suggested !== shownFor) {
    setShownFor(suggested)
    setName(suggested ?? '')
  }

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      input.current?.select()
    } else if (!open && d.open) d.close()
  }, [open])

  const clean = cleanProjectName(name)

  return (
    <dialog
      ref={ref}
      className="import-dialog"
      aria-labelledby={titleId}
      onClose={onDialogClosed(() => {
        if (open) onClose()
      })}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {open ? (
        <form
          className="import-dialog-body"
          onSubmit={(e) => {
            e.preventDefault()
            if (clean) onSave(clean)
          }}
        >
          <h2 id={titleId}>Save project</h2>
          <label className="save-name-field">
            Project name
            <input ref={input} type="text" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <p className="hint">Saved as {clean ? <strong>{clean}.spoolmark</strong> : '…'}</p>
          <div className="dialog-actions">
            <button type="button" className="btn ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={!clean}>
              Save
            </button>
          </div>
        </form>
      ) : null}
    </dialog>
  )
}
