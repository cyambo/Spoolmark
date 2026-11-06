import { useEffect, useId, useState } from 'react'
import {
  FILAMENTCOLORS_ATTRIBUTION,
  FILAMENTCOLORS_LICENSE,
  FILAMENTCOLORS_SITE,
  searchFilamentColors,
  swatchToFilament,
  type FilamentColorsSwatch,
} from '../lib/filamentColors'
import type { Filament } from '../types'

type Props = {
  disabled?: boolean
  onAdd: (filament: Omit<Filament, 'id'>) => void
  onStatus?: (message: string) => void
}

export function FilamentLibraryPicker({ disabled, onAdd, onStatus }: Props) {
  const searchId = useId()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<FilamentColorsSwatch[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const trimmed = query.trim()
  const canSearch = open && trimmed.length >= 2

  useEffect(() => {
    if (!canSearch) return
    let cancelled = false
    const handle = window.setTimeout(() => {
      void (async () => {
        setLoading(true)
        setError(null)
        try {
          const rows = await searchFilamentColors({ query: trimmed })
          if (cancelled) return
          setResults(rows)
        } catch (err) {
          if (cancelled) return
          setResults([])
          setError(err instanceof Error ? err.message : 'Search failed')
        } finally {
          if (!cancelled) setLoading(false)
        }
      })()
    }, 320)
    return () => {
      cancelled = true
      window.clearTimeout(handle)
    }
  }, [canSearch, trimmed])

  const visibleResults = canSearch ? results : []
  const showHintShort = open && trimmed.length > 0 && trimmed.length < 2
  const showEmpty =
    canSearch && !loading && !error && visibleResults.length === 0

  const addSwatch = (swatch: FilamentColorsSwatch) => {
    onAdd(swatchToFilament(swatch))
    onStatus?.(
      `Added ${swatch.manufacturer} ${swatch.colorName} from FilamentColors (color only — set TD or scan TD-1)`,
    )
  }

  return (
    <div className="filament-library">
      <button
        type="button"
        className="btn secondary"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        {open ? 'Hide FilamentColors library' : 'Browse FilamentColors…'}
      </button>

      {open && (
        <div className="filament-library-panel">
          <label htmlFor={searchId}>
            Search brand or color
            <input
              id={searchId}
              type="search"
              placeholder="e.g. Bambu red, Prusament, Polymaker white"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
              disabled={disabled}
            />
          </label>

          {loading && <p className="hint">Searching FilamentColors…</p>}
          {error && <p className="hint warn">{error}</p>}
          {showEmpty && <p className="hint">No swatches matched.</p>}
          {showHintShort && <p className="hint">Type at least 2 characters.</p>}

          {visibleResults.length > 0 && (
            <ul className="filament-library-results">
              {visibleResults.map((s) => (
                <li key={s.id}>
                  <span className="swatch" style={{ background: s.hex }} aria-hidden />
                  <div className="filament-info">
                    <span className="filament-library-name">
                      {s.manufacturer} {s.colorName}
                    </span>
                    <span className="meta">
                      {s.filamentType} · {s.hex}
                      {s.tdIndex != null
                        ? ` · FC TD index ${s.tdIndex} (not mm)`
                        : ''}
                    </span>
                  </div>
                  <a
                    className="btn ghost icon"
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open on FilamentColors.xyz"
                  >
                    ↗
                  </a>
                  <button
                    type="button"
                    className="btn"
                    disabled={disabled}
                    onClick={() => addSwatch(s)}
                  >
                    Add
                  </button>
                </li>
              ))}
            </ul>
          )}

          <p className="filament-library-attribution">
            {FILAMENTCOLORS_ATTRIBUTION}{' '}
            <a href={FILAMENTCOLORS_SITE} target="_blank" rel="noopener noreferrer">
              filamentcolors.xyz
            </a>
            {' · '}
            <a href={FILAMENTCOLORS_LICENSE} target="_blank" rel="noopener noreferrer">
              CC BY 4.0
            </a>
            . Bundled snapshot + optional live API. Colors are measured swatches;
            FilamentColors Transmission Distance is a 0–100 index and is not imported as
            Spoolmark millimetre TD — enter TD or scan TD-1 for mix matching.
          </p>
        </div>
      )}
    </div>
  )
}
