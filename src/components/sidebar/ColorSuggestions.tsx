import { useEffect, useEffectEvent, useState } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import type { FarColors } from '../../lib/farColors'
import {
  FILAMENTCOLORS_ATTRIBUTION,
  loadFilamentColorsCatalog,
  type FilamentColorsSwatch,
} from '../../lib/filamentColors'
import { MAX_FILAMENTS } from '../../lib/limits'
import { suggestForColors, type ColorSuggestion } from '../../lib/suggestColor'
import type { Filament } from '../../types'
import { addLibraryFilament, addMyFilament } from './filamentActions'

/** Under the far-colors warning: a filament to add for each color out of reach. */
export function ColorSuggestions({
  store,
  far,
  objectFilament,
  thicknessMm,
}: {
  store: AppStore
  far: FarColors
  objectFilament: Filament | null
  thicknessMm: number
}) {
  const [result, setResult] = useState<{ key: string; list: ColorSuggestion[] } | null>(null)
  const { filaments, myFilaments } = store
  const full = filaments.length >= MAX_FILAMENTS
  const key = [
    far.colors.map((c) => c.hex).join(),
    filaments.map((f) => `${f.id}:${f.color}:${f.td ?? ''}:${f.material ?? ''}`).join(),
    myFilaments.map((f) => `${f.id}:${f.color}:${f.td ?? ''}:${f.material ?? ''}`).join(),
    objectFilament?.id ?? '',
    thicknessMm,
  ].join('|')

  const search = useEffectEvent(async (forKey: string, isCancelled: () => boolean) => {
    // Without the library the user's own spools can still be named.
    const library = await loadFilamentColorsCatalog().catch((): FilamentColorsSwatch[] => [])
    const list = await suggestForColors({
      colors: far.colors,
      filaments,
      objectFilament,
      thicknessMm,
      myFilaments,
      library,
      isCancelled,
    })
    if (list && !isCancelled()) setResult({ key: forKey, list })
  })

  // key covers everything search reads.
  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => void search(key, () => cancelled), 250)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [key])

  if (full) return null
  if (result?.key !== key) return <p className="hint">Looking for filaments that would help…</p>
  const found = result.list.filter((s) => s.pick)
  if (!found.length) return null
  return (
    <div className="color-suggestions" data-testid="color-suggestions">
      <ul>
        {found.map(({ hex, name, pick }) => (
          <li key={hex}>
            <span>
              <span className="far-swatch" style={{ background: hex }} aria-hidden="true" />
              {name}: <span className="far-swatch" style={{ background: pick!.filament.color }} aria-hidden="true" />
              <strong>{pick!.filament.name}</strong>{' '}
              <span className="meta">
                {pick!.from === 'mine' ? 'in My filaments' : 'from FilamentColors'}
                {pick!.reaches ? '' : ' · nearer, not a match'}
              </span>
            </span>
            <button
              type="button"
              className="btn ghost"
              aria-label={`Add ${pick!.filament.name}`}
              onClick={() => {
                if (pick!.from === 'mine') addMyFilament(store, pick!.filament)
                else {
                  const { id: _id, ...filament } = pick!.filament
                  addLibraryFilament(store, filament)
                }
              }}
            >
              Add
            </button>
          </li>
        ))}
      </ul>
      {found.some((s) => s.pick!.from === 'library') && (
        <p className="meta">{FILAMENTCOLORS_ATTRIBUTION}</p>
      )}
    </div>
  )
}
