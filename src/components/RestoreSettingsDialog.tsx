import { useEffect, useId, useRef, useState } from 'react'
import type { BackupInfo, GroupChanges, SettingsGroup } from '../lib/settingsBackup'
import { onDialogClosed } from './onDialogClosed'

/** A backup file read and compared with this browser, waiting on the user. */
export type PendingRestore = {
  fileName: string
  info: BackupInfo
  groups: GroupChanges[]
}

/**
 * File › Restore settings…: what each part of the backup would change, with a
 * box to restore it or leave it as it is. Nothing changes until Restore.
 * Parts that are the same as now are listed but can't be ticked.
 */
export function RestoreSettingsDialog({
  pending,
  onRestore,
  onClose,
}: {
  pending: PendingRestore | null
  onRestore: (groups: Set<SettingsGroup>) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const open = !!pending
  const [ticked, setTicked] = useState<Set<SettingsGroup>>(new Set())

  // A new file starts with every part that changes something ticked.
  const [shownFor, setShownFor] = useState<PendingRestore | null>(null)
  if (pending !== shownFor) {
    setShownFor(pending)
    setTicked(new Set(pending?.groups.filter((g) => g.changes.length).map((g) => g.group) ?? []))
  }

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])

  const toggle = (g: SettingsGroup, on: boolean) =>
    setTicked((prev) => {
      const next = new Set(prev)
      if (on) next.add(g)
      else next.delete(g)
      return next
    })

  const anyChange = !!pending?.groups.some((g) => g.changes.length)
  const made = pending?.info.savedAt
    ? pending.info.savedAt.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : null

  return (
    <dialog
      ref={ref}
      className="import-dialog preferences-dialog restore-settings-dialog"
      aria-labelledby={titleId}
      onClose={onDialogClosed(() => {
        if (open) onClose()
      })}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {pending ? (
        <form
          method="dialog"
          className="import-dialog-body preferences-body"
          onSubmit={(e) => {
            e.preventDefault()
            if (ticked.size) onRestore(ticked)
          }}
        >
          <h2 id={titleId}>Restore settings</h2>
          <p className="hint">
            From <strong>{pending.fileName}</strong>
            {made ? `, backed up ${made}` : ''}
            {pending.info.spoolmarkVersion ? ` with Spoolmark ${pending.info.spoolmarkVersion}` : ''}.{' '}
            {anyChange
              ? 'Ticked parts replace what this browser has now. Your open model and stickers stay.'
              : 'Everything in it is the same as what this browser has now.'}
          </p>
          {pending.groups.map((g) => (
            <fieldset key={g.group} className="plain-fieldset preferences-group">
              <label className="inline-label">
                <input
                  type="checkbox"
                  checked={ticked.has(g.group)}
                  disabled={!g.changes.length}
                  onChange={(e) => toggle(g.group, e.target.checked)}
                />
                {g.name}
              </label>
              {g.changes.length ? (
                <ul className="hint restore-settings-changes">
                  {g.changes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              ) : (
                <p className="hint">Same as now</p>
              )}
              {g.group === 'layout' && g.changes.length ? (
                <p className="hint">The layout takes effect the next time you open Spoolmark.</p>
              ) : null}
            </fieldset>
          ))}
          <div className="dialog-actions">
            <button type="button" className="btn ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={!ticked.size}>
              Restore
            </button>
          </div>
        </form>
      ) : null}
    </dialog>
  )
}
