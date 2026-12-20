import { useRef, useState } from 'react'
import { FILAMENT_FILE_ACCEPT } from '../../lib/filamentLibrary'
import {
  findLoadedFilament,
  myFilamentSummary,
  type MyFilament,
} from '../../lib/myFilaments'
import type { Filament } from '../../types'

/** The "?" that opens the My filaments help. */
function HelpButton({ onHelp }: { onHelp: () => void }) {
  return (
    <button
      type="button"
      className="help-link my-filaments-help"
      aria-label="Help: My filaments"
      title="Help: My filaments"
      onClick={onHelp}
    >
      ?
    </button>
  )
}

/** Show a search box once the list is longer than this. */
const SEARCH_FROM = 8

type Manage = {
  /** Save every loaded filament to My filaments. */
  onSaveAll: () => void
  onRemove: (entry: MyFilament) => void
  /** Download the whole list as a filament library file. */
  onExport: () => void
  /** Download one entry as an OpenPrintTag file. */
  onExportTag: (entry: MyFilament) => void
  /** Read a filament library or OpenPrintTag file into the list. */
  onImport: (file: File) => void
  /** Scan a spool's NFC tag over USB; missing where the browser has no Web Serial. */
  scan?: { scanning: boolean; onScan: () => void; onCancel: () => void }
}

/**
 * My filaments: the user's own spools, kept in this browser. Opens a list to
 * add (or Use) one in this project; in the Filaments panel it also saves,
 * removes, exports and imports them: the list as a filament library file,
 * one spool as an OpenPrintTag file. Scan tag… reads a spool's NFC tag with a
 * USB reader, in browsers with Web Serial; Import… is the way in elsewhere.
 */
export function MyFilamentsPicker({
  entries,
  loaded,
  onAdd,
  addLabel = 'Add',
  disabled,
  manage,
  onHelp,
}: {
  entries: readonly MyFilament[]
  /** The project's filaments: entries already loaded show as Added. */
  loaded: readonly Filament[]
  onAdd: (entry: MyFilament) => void
  addLabel?: 'Add' | 'Use'
  disabled?: boolean
  manage?: Manage
  /** Opens the My filaments help. */
  onHelp?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const q = query.trim().toLowerCase()
  const shown = q
    ? entries.filter((m) =>
        [m.name, m.brand, m.material, m.color].some((v) => v?.toLowerCase().includes(q)),
      )
    : entries

  return (
    <div className="filament-library my-filaments">
      <button
        type="button"
        className="btn secondary"
        disabled={disabled && !manage}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? 'Hide My filaments' : `My filaments (${entries.length})…`}
      </button>
      {open && (
        <div className="filament-library-panel">
          {entries.length > SEARCH_FROM && (
            <input
              type="search"
              placeholder="Search my filaments"
              aria-label="Search my filaments"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          {entries.length === 0 ? (
            <p className="hint">
              No saved filaments yet.{' '}
              {manage
                ? 'Click ☆ next to a filament above to save it here, or Save all.'
                : 'Save filaments with ☆ in the Filaments panel.'}
            </p>
          ) : shown.length === 0 ? (
            <p className="hint">No saved filament matches “{query.trim()}”.</p>
          ) : (
            <ul className="filament-library-results my-filament-list">
              {shown.map((m) => {
                const isLoaded = !!findLoadedFilament(loaded, m)
                const added = addLabel === 'Add' && isLoaded
                return (
                  <li key={m.id} className={manage ? 'managed' : undefined}>
                    <span className="swatch static" style={{ background: m.color }} aria-hidden />
                    <span className="filament-info">
                      <span className="filament-library-name" title={m.name}>
                        {m.name}
                      </span>
                      <span className="meta">{myFilamentSummary(m)}</span>
                    </span>
                    <button
                      type="button"
                      className={`btn ghost${added ? ' added' : ''}`}
                      disabled={added || disabled}
                      title={
                        added
                          ? 'Already in this project'
                          : addLabel === 'Use'
                            ? `Print the sticker in ${m.name}`
                            : `Add ${m.name} to this project`
                      }
                      onClick={() => onAdd(m)}
                    >
                      {added ? 'Added' : addLabel}
                    </button>
                    {manage && (
                      <button
                        type="button"
                        className="btn ghost icon"
                        aria-label={`Export ${m.name} as an OpenPrintTag file`}
                        title="Export as an OpenPrintTag file (.bin), for an NFC tag on the spool"
                        onClick={() => manage.onExportTag(m)}
                      >
                        ⤓
                      </button>
                    )}
                    {manage && (
                      <button
                        type="button"
                        className="btn ghost icon"
                        aria-label={`Remove ${m.name} from My filaments`}
                        title="Remove from My filaments"
                        onClick={() => {
                          if (window.confirm(`Remove "${m.name}" from My filaments?`)) {
                            manage.onRemove(m)
                          }
                        }}
                      >
                        ×
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {!manage && onHelp && (
            <div className="my-filaments-actions">
              <HelpButton onHelp={onHelp} />
            </div>
          )}
          {manage && (
            <div className="mode-row my-filaments-actions">
              <button
                type="button"
                className="btn ghost"
                onClick={manage.onSaveAll}
                title="Save every filament in this project to My filaments"
              >
                Save all
              </button>
              <button
                type="button"
                className="btn ghost"
                disabled={!entries.length}
                onClick={manage.onExport}
                title="Save My filaments as a filament library file (.json)"
              >
                Export…
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => fileRef.current?.click()}
                title="Add filaments from a filament library file (.json) or an OpenPrintTag file (.bin)"
              >
                Import…
              </button>
              {manage.scan &&
                (manage.scan.scanning ? (
                  <button type="button" className="btn ghost" onClick={manage.scan.onCancel}>
                    Cancel scan
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={manage.scan.onScan}
                    title="Read a spool's NFC tag with a PN532 USB reader (OpenSpool, TigerTag, Bambu Lab)"
                  >
                    Scan tag…
                  </button>
                ))}
              <input
                ref={fileRef}
                type="file"
                aria-label="Import filaments"
                accept={FILAMENT_FILE_ACCEPT}
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) manage.onImport(file)
                }}
              />
              {onHelp && <HelpButton onHelp={onHelp} />}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
