import { useEffect, useId, useRef } from 'react'
import type { LogEntry } from '../lib/statusLog'
import { onDialogClosed } from './onDialogClosed'
import { HelpLink, type OpenHelp } from './sidebar/ui'

/**
 * Help › Show logs…: every status message since Spoolmark was opened.
 * It stays mounted while shut, so the latest status is always in the page.
 */
export function LogsDialog({
  open,
  onClose,
  log,
  onHelp,
}: {
  open: boolean
  onClose: () => void
  log: LogEntry[]
  onHelp: OpenHelp
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const titleId = useId()

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])

  // Oldest first, so open at the newest and follow what arrives.
  useEffect(() => {
    const list = listRef.current
    if (open && list) list.scrollTop = list.scrollHeight
  }, [open, log])

  return (
    <dialog
      ref={ref}
      className="import-dialog logs-dialog"
      aria-labelledby={titleId}
      onClose={onDialogClosed(() => {
        if (open) onClose()
      })}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="import-dialog-body logs-body">
        <div className="logs-head">
          <h2 id={titleId}>Logs</h2>
          <HelpLink
            topic="logs"
            label="Logs"
            // Help opens in place of this dialog, not under it.
            onHelp={(topic) => {
              onClose()
              onHelp(topic)
            }}
          />
        </div>
        {log.length ? (
          <div ref={listRef} className="logs-list" tabIndex={0}>
            {log.map((entry, i) => (
              <div key={entry.id} className="logs-entry">
                <time dateTime={new Date(entry.time).toISOString()}>
                  {new Date(entry.time).toLocaleTimeString()}
                </time>
                {/* The latest is the app's status line, announced as it changes. */}
                <p
                  className={i === log.length - 1 ? 'status' : undefined}
                  role={i === log.length - 1 ? 'status' : undefined}
                >
                  {entry.text}
                  {entry.count > 1 ? ` (×${entry.count})` : ''}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="hint">No messages yet.</p>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </dialog>
  )
}
