import { useEffect, useId, useMemo, useState } from 'react'
import {
  FILAMENTCOLORS_ATTRIBUTION,
  FILAMENTCOLORS_LICENSE,
  FILAMENTCOLORS_SITE,
  FILAMENTCOLORS_TD_MAX,
  catalogFacets,
  filterSnapshotSwatches,
  loadFilamentColorsCatalog,
  materialFamily,
  swatchToFilament,
  topBrands,
  type FilamentColorsSwatch,
  type MaterialFamily,
} from '../lib/filamentColors'
import type { Filament } from '../types'

type Props = {
  disabled?: boolean
  /** FilamentColors swatch ids already in the filament list (shown as Added). */
  addedIds?: ReadonlyArray<number | undefined>
  onAdd: (filament: Omit<Filament, 'id'>) => void
  onStatus?: (message: string) => void
  /** Label of each row's button (default Add). */
  addLabel?: string
  /** Show the library at once, without the button that opens it. */
  inline?: boolean
}

const PAGE = 40

function tdLabel(td: number): string {
  return td >= FILAMENTCOLORS_TD_MAX ? 'TD ≥100 mm (clear)' : `TD ≈${td} mm`
}

/** " (PLA)" after product lines like "Panchroma Starlight" that don't name the base material. */
function familyHint(filamentType: string): string {
  const fam = materialFamily(filamentType)
  return fam === 'Other' || filamentType.toUpperCase().includes(fam.toUpperCase())
    ? ''
    : ` (${fam})`
}

export function FilamentLibraryPicker({ disabled, addedIds, onAdd, onStatus, addLabel = 'Add', inline }: Props) {
  const searchId = useId()
  const brandId = useId()
  const familyId = useId()
  const [toggled, setOpen] = useState(false)
  const open = inline || toggled
  const [query, setQuery] = useState('')
  const [brand, setBrand] = useState('')
  const [family, setFamily] = useState<MaterialFamily | ''>('')
  const [withTd, setWithTd] = useState(false)
  // How many rows to show, for one search + filter combination: a new search
  // or filter starts from the first page again (derived, not reset in an effect).
  const searchSig = JSON.stringify([query, brand, family, withTd])
  const [paging, setPaging] = useState({ sig: searchSig, limit: PAGE })
  const limit = paging.sig === searchSig ? paging.limit : PAGE
  const [catalog, setCatalog] = useState<FilamentColorsSwatch[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!open || catalog) return
    let cancelled = false
    loadFilamentColorsCatalog()
      .then((rows) => {
        if (!cancelled) setCatalog(rows)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load library')
      })
    return () => {
      cancelled = true
    }
  }, [open, catalog, reloadKey])

  const trimmed = query.trim()
  const filters = useMemo(
    () => ({ brand: brand || undefined, family: family || undefined, withTd }),
    [brand, family, withTd],
  )
  const facets = useMemo(
    () => (catalog ? catalogFacets(catalog, filters) : null),
    [catalog, filters],
  )
  const popularBrands = useMemo(() => (catalog ? topBrands(catalog) : []), [catalog])
  const added = useMemo(
    () => new Set(addedIds?.filter((id): id is number => id != null)),
    [addedIds],
  )
  const hasFilter = !!brand || !!family || withTd
  const clearFilters = () => {
    setBrand('')
    setFamily('')
    setWithTd(false)
  }
  const browsing = trimmed.length >= 2 || !!brand || !!family || withTd

  // One extra row tells us whether "Show more" has anything to show.
  const matches = useMemo(
    () =>
      catalog && browsing
        ? filterSnapshotSwatches(catalog, trimmed.length >= 2 ? trimmed : '', limit + 1, filters)
        : [],
    [catalog, browsing, trimmed, limit, filters],
  )
  const visible = matches.slice(0, limit)
  const hasMore = matches.length > limit

  const loading = open && !catalog && !error
  const showHintShort = trimmed.length === 1 && !brand && !family && !withTd
  const showIdle = catalog && !browsing && !showHintShort
  const showEmpty = catalog && browsing && visible.length === 0

  const addSwatch = (swatch: FilamentColorsSwatch) => {
    onAdd(swatchToFilament(swatch))
    const name = `${swatch.manufacturer} ${swatch.colorName}`
    onStatus?.(
      swatch.td != null
        ? `Added ${name} · ~TD ${swatch.td} from FilamentColors (approximate — a TD-1 scan or typed TD replaces it)`
        : `Added ${name} from FilamentColors · no library TD, estimated from color`,
    )
  }

  return (
    <div className="filament-library">
      {!inline && (
        <button
          type="button"
          className="btn secondary"
          disabled={disabled}
          onClick={() => {
            // Opening again after a failed load retries it from a clean state.
            setError(null)
            setOpen((v) => !v)
          }}
          aria-expanded={open}
        >
          {open ? 'Hide FilamentColors library' : 'Browse FilamentColors…'}
        </button>
      )}

      {open && (
        <div className="filament-library-panel">
          <div className="filament-library-filters">
            <label htmlFor={brandId}>
              Brand
              <select
                id={brandId}
                className="select-input"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                disabled={disabled || !facets}
              >
                <option value="">All brands</option>
                {/* Brands with nothing under the other filters are hidden (there are ~150). */}
                {facets?.brands.filter((b) => b.count > 0 || b.name === brand).map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name} ({b.count})
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor={familyId}>
              Material
              <select
                id={familyId}
                className="select-input"
                value={family}
                onChange={(e) => setFamily(e.target.value as MaterialFamily | '')}
                disabled={disabled || !facets}
              >
                <option value="">All materials</option>
                {facets?.families.map((f) => (
                  <option key={f.name} value={f.name} disabled={f.count === 0 && f.name !== family}>
                    {f.name} ({f.count})
                  </option>
                ))}
              </select>
            </label>
          </div>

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

          <label className="inline-label filament-library-check">
            <input
              type="checkbox"
              checked={withTd}
              onChange={(e) => setWithTd(e.target.checked)}
              disabled={disabled}
            />
            Only filaments with a TD value
            {facets ? <span className="meta"> ({facets.withTd})</span> : null}
          </label>

          {loading && <p className="hint">Loading FilamentColors library…</p>}
          {error && (
            <p className="hint warn">
              {error}{' '}
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  setError(null)
                  setReloadKey((k) => k + 1)
                }}
              >
                Retry
              </button>
            </p>
          )}
          {showIdle && (
            <div className="filament-library-idle">
              <p className="hint">
                Pick a brand or material, or type to search {catalog.length} swatches. Popular
                brands:
              </p>
              <div className="filament-library-chips">
                {popularBrands.map((name) => (
                  <button
                    key={name}
                    type="button"
                    className="chip"
                    disabled={disabled}
                    onClick={() => setBrand(name)}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
          )}
          {showHintShort && <p className="hint">Type at least 2 characters.</p>}
          {showEmpty && (
            <p className="hint">
              No swatches matched
              {hasFilter ? (
                <>
                  {' '}these filters.{' '}
                  <button type="button" className="btn ghost" onClick={clearFilters}>
                    Clear filters
                  </button>
                </>
              ) : (
                '.'
              )}
            </p>
          )}

          {visible.length > 0 && (
            <ul className="filament-library-results">
              {visible.map((s) => (
                <li key={s.id}>
                  <span className="swatch" style={{ background: s.hex }} aria-hidden />
                  <div className="filament-info">
                    <span className="filament-library-name">
                      {s.manufacturer} {s.colorName}
                    </span>
                    <span className="meta">
                      {s.filamentType}
                      {familyHint(s.filamentType)}
                      {' · '}
                      {s.hex}
                      {s.td != null ? ` · ${tdLabel(s.td)}` : ' · no TD'}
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
                  {added.has(s.id) ? (
                    <button
                      type="button"
                      className="btn added"
                      disabled
                      title="Already in your filament list"
                      aria-label="Already added"
                    >
                      ✓
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn"
                      disabled={disabled}
                      onClick={() => addSwatch(s)}
                    >
                      {addLabel}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {hasMore && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => setPaging({ sig: searchSig, limit: limit + PAGE })}
            >
              Show more
            </button>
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

          </p>
          <details className="filament-library-attribution">
            <summary>About TD values</summary>
            <p>
              Colors are measured swatches, from a bundled snapshot. Where FilamentColors lists a TD
              (mm, HueForge scale) it is imported as an approximate TD (shown as ~). Your spool may
              differ, so a TD-1 scan or a typed value replaces it.
            </p>
          </details>
        </div>
      )}
    </div>
  )
}
