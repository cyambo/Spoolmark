import { useEffect, useId, useRef } from 'react'
import type { AppStore } from '../hooks/useAppStore'
import { onDialogClosed } from './onDialogClosed'
import { HelpLink, type OpenHelp } from './sidebar/ui'

/**
 * Help › System…: the latest status message and the license line.
 * It stays mounted while shut, so the status is always in the page.
 */
export function SystemDialog({
  open,
  onClose,
  store,
  onHelp,
}: {
  open: boolean
  onClose: () => void
  store: AppStore
  onHelp: OpenHelp
}) {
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
      className="import-dialog system-dialog"
      aria-labelledby={titleId}
      onClose={onDialogClosed(() => {
        if (open) onClose()
      })}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="import-dialog-body system-body">
        <div className="system-head">
          <h2 id={titleId}>System</h2>
          <HelpLink
            topic="system"
            label="System"
            // Help opens in place of this dialog, not under it.
            onHelp={(topic) => {
              onClose()
              onHelp(topic)
            }}
          />
        </div>
        {store.status ? (
          <p className="status" role="status">
            {store.status}
          </p>
        ) : (
          <p className="hint">No messages yet.</p>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Close
          </button>
        </div>
        <p className="system-legal">
          Free and open source under{' '}
          <a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noreferrer">
            AGPL-3.0-or-later
          </a>
          {' · Built with Claude · '}
          <a href="https://github.com/cyambo/Spoolmark" target="_blank" rel="noreferrer">
            Source code
          </a>
          {' · '}
          <a href="https://buymeacoffee.com/_cristiana" target="_blank" rel="noreferrer">
            Buy me a coffee
          </a>
          {' · '}
          <span className="app-version" title={`Build ${__APP_COMMIT__}`}>
            v{__APP_VERSION__}
          </span>
        </p>
      </div>
    </dialog>
  )
}
