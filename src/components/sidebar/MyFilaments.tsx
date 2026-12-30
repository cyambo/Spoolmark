import { useState } from 'react'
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

/**
 * My filaments: the user's own spools, kept in this browser. Opens a list to
 * add (or Use) one in this project. My filaments… in the Filaments menu is
 * where they are edited, imported and exported.
 */
export function MyFilamentsPicker({
  entries,
  loaded,
  onAdd,
  addLabel = 'Add',
  disabled,
  onHelp,
}: {
  entries: readonly MyFilament[]
  /** The project's filaments: entries already loaded show as Added. */
  loaded: readonly Filament[]
  onAdd: (entry: MyFilament) => void
  addLabel?: 'Add' | 'Use'
  disabled?: boolean
  /** Opens the My filaments help. */
  onHelp?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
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
        disabled={disabled}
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
            <p className="hint">No saved filaments yet. Save filaments with ☆ in the Filaments panel.</p>
          ) : shown.length === 0 ? (
            <p className="hint">No saved filament matches “{query.trim()}”.</p>
          ) : (
            <ul className="filament-library-results my-filament-list">
              {shown.map((m) => {
                const isLoaded = !!findLoadedFilament(loaded, m)
                const added = addLabel === 'Add' && isLoaded
                return (
                  <li key={m.id}>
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
                  </li>
                )
              })}
            </ul>
          )}
          {onHelp && (
            <div className="my-filaments-actions">
              <HelpButton onHelp={onHelp} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
