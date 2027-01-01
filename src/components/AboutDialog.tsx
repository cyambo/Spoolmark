import { useEffect, useId, useRef } from 'react'
import { BrandLogo } from './BrandLogo'
import { onDialogClosed } from './onDialogClosed'

/** Help › About Spoolmark…: what it is, the version, and ways to support it. */
export function AboutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      className="import-dialog about-dialog"
      aria-labelledby={titleId}
      onClose={onDialogClosed(() => {
        if (open) onClose()
      })}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="import-dialog-body">
        <BrandLogo className="about-logo" />
        <h2 id={titleId}>Spoolmark</h2>
        <span className="app-version about-note" title={`Build ${__APP_COMMIT__}`}>
          Version {__APP_VERSION__}
        </span>
        <p>Put image and text stickers on 3D-print models, in the colors of your filaments.</p>
        <a
          className="btn primary"
          href="https://buymeacoffee.com/_cristiana"
          target="_blank"
          rel="noreferrer"
        >
          Buy me a coffee
        </a>
        <p className="about-note">
          Free and open source under{' '}
          <a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noreferrer">
            AGPL-3.0-or-later
          </a>
          {' · Built with Claude · '}
          <a href="https://github.com/cyambo/Spoolmark" target="_blank" rel="noreferrer">
            Source code
          </a>
        </p>
        <div className="dialog-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </dialog>
  )
}
