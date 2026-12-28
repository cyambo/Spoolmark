import { useEffect, useId, useRef, useState } from 'react'
import { myFilamentSummary, type ClashChoice, type ImportClash } from '../../lib/myFilaments'
import type { FilamentFile } from '../../lib/filamentLibrary'
import { onDialogClosed } from '../onDialogClosed'

/** An imported file waiting on what to do with names already saved. */
export type PendingImport = { fileName: string; read: FilamentFile; clashes: ImportClash[] }

const CHOICES: [ClashChoice, string][] = [
  ['replace', 'Replace'],
  ['keep', 'Keep both'],
  ['skip', 'Skip'],
]

/**
 * My filaments › Import…: the file holds spools saved here under the same
 * name with other details. Nothing is imported until Import.
 */
export function ImportClashDialog({
  pending,
  onImport,
  onClose,
}: {
  pending: PendingImport | null
  onImport: (choices: Record<string, ClashChoice>) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const open = !!pending
  const [choices, setChoices] = useState<Record<string, ClashChoice>>({})

  // A new file starts on Keep both, which loses nothing.
  const [shownFor, setShownFor] = useState<PendingImport | null>(null)
  if (pending !== shownFor) {
    setShownFor(pending)
    setChoices({})
  }

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])

  const spool = (label: string, f: ImportClash['incoming']) => (
    <p className="hint import-clash-spool">
      <span className="swatch static" style={{ background: f.color }} aria-hidden />
      {label}: {myFilamentSummary(f)}
    </p>
  )

  return (
    <dialog
      ref={ref}
      className="import-dialog preferences-dialog restore-settings-dialog"
      aria-labelledby={titleId}
      onClose={onDialogClosed(() => {
        if (open) onClose()
      })}
    >
      {pending ? (
        <form
          method="dialog"
          className="import-dialog-body preferences-body"
          onSubmit={(e) => {
            e.preventDefault()
            onImport(choices)
          }}
        >
          <h2 id={titleId}>Same name, different filament</h2>
          <p className="hint">
            <strong>{pending.fileName}</strong> has{' '}
            {pending.clashes.length === 1
              ? 'a spool whose name is'
              : `${pending.clashes.length} spools whose names are`}{' '}
            already in My filaments with other details.
          </p>
          {pending.clashes.length > 1 && (
            <div className="mode-row" role="group" aria-label="For all of them">
              {CHOICES.map(([choice, label]) => (
                <button
                  key={choice}
                  type="button"
                  className="btn ghost"
                  onClick={() => setChoices(Object.fromEntries(pending.clashes.map((c) => [c.key, choice])))}
                >
                  {label} all
                </button>
              ))}
            </div>
          )}
          {pending.clashes.map((c) => (
            <fieldset key={c.key} className="plain-fieldset preferences-group">
              <legend>{c.incoming.name}</legend>
              {spool('Saved', c.saved)}
              {spool('In the file', c.incoming)}
              <div className="mode-row">
                {CHOICES.map(([choice, label]) => (
                  <label key={choice} className="inline-label">
                    <input
                      type="radio"
                      name={`${titleId}-${c.key}`}
                      checked={(choices[c.key] ?? 'keep') === choice}
                      onChange={() => setChoices((prev) => ({ ...prev, [c.key]: choice }))}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <div className="dialog-actions">
            <button type="button" className="btn ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn primary">
              Import
            </button>
          </div>
        </form>
      ) : null}
    </dialog>
  )
}
