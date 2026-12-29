import { useEffect, useMemo, useRef } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import { MIN_FILAMENTS, setupShortName } from '../../lib/printerSetups'
import { buildFilamentMixPalette } from '../../lib/color'
import { stickerMatchThicknessMm } from '../../lib/stickerFrame'
import type { Filament } from '../../types'
import { Panel, type OpenHelp } from './ui'
import { useNumericDraft } from './uiState'
import { addMyFilament, parseTd } from './filamentActions'
import { MATERIAL_SUGGESTIONS } from '../../lib/slicerFilament'
import { findLoadedFilament, myFilamentState, savedEntry } from '../../lib/myFilaments'
import { MAX_FILAMENTS, MAX_MIX_COLORS } from '../../lib/limits'

export const MATERIAL_LIST_ID = 'filament-material-suggestions'

/** Optional text field: trimmed, empty = unset. */
function optionalText(text: string): string | undefined {
  return text.trim() ? text : undefined
}

/** Material and Brand for a filament, written into the 3MF for the slicer. */
function MaterialBrandInputs({
  material,
  brand,
  onChange,
}: {
  material: string | undefined
  brand: string | undefined
  onChange: (patch: { material?: string; brand?: string }) => void
}) {
  return (
    <div className="filament-material">
      <input
        className="inline-input meta-input"
        list={MATERIAL_LIST_ID}
        placeholder="Material"
        aria-label="Material"
        title="Material, written into the 3MF as the slicer's filament type. Empty = PLA."
        value={material ?? ''}
        onChange={(e) => onChange({ material: optionalText(e.target.value) })}
      />
      <input
        className="inline-input meta-input"
        placeholder="Brand"
        aria-label="Brand"
        title="Brand, written into the 3MF as the filament vendor. Empty = Generic."
        value={brand ?? ''}
        onChange={(e) => onChange({ brand: optionalText(e.target.value) })}
      />
    </div>
  )
}

/** The line under a filament's name: slot, color, TD and where it came from. */
function filamentMeta(f: Filament, i: number, isObject: boolean): string {
  return [
    `#${i + 1}`,
    f.color,
    f.td != null ? `TD ${f.tdApprox ? '~' : ''}${f.td}${f.tdApprox ? ' (library)' : ''}` : 'TD est.',
    f.source === 'td1s' ? 'TD-1S' : null,
    f.source === 'filamentcolors' ? 'FilamentColors' : null,
    isObject ? 'object' : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** ☆ / ★ on a filament row: save it to My filaments, update it, or remove it. */
function MyFilamentStar({ store, filament }: { store: AppStore; filament: Filament }) {
  const state = myFilamentState(store.myFilaments, filament)
  const name = filament.name.trim()
  const title = !name
    ? 'Name the filament to save it to My filaments'
    : state === 'saved'
      ? 'Saved in My filaments · click to remove it'
      : state === 'changed'
        ? 'Saved in My filaments with other values · click to update it'
        : 'Save to My filaments'
  return (
    <button
      type="button"
      className={`btn ghost icon my-filament-star ${state}`}
      aria-label={title}
      aria-pressed={state === 'saved'}
      title={title}
      disabled={!name}
      onClick={() => {
        if (state === 'saved') {
          const m = savedEntry(store.myFilaments, filament)
          if (m) store.removeMyFilament(m.id)
          store.setStatus(`Removed ${name} from My filaments`)
        } else {
          store.saveToMyFilaments([filament])
          store.setStatus(
            state === 'changed' ? `Updated ${name} in My filaments` : `Saved ${name} to My filaments`,
          )
        }
      }}
    >
      {state === 'saved' ? '★' : '☆'}
    </button>
  )
}

/** Tooltip of a filament's Not used tag. */
const UNUSED_TITLE =
  'Not used: no sticker prints with this filament with the current images and Mix colors, and it is not the object filament. It still takes a slot in the 3MF.'

/** Object filament options for My filaments entries not in the project. */
const MY_OPTION = 'my:'

/** Rows the filament list shows before it scrolls. */
const VISIBLE_FILAMENTS = 4

/**
 * Size the list to show exactly VISIBLE_FILAMENTS rows, measured from the
 * first row so fonts, theme and panel width don't leave a row cut in half.
 */
function useFilamentListHeight(count: number) {
  const ref = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const ul = ref.current
    const first = ul?.firstElementChild as HTMLElement | null
    if (!ul || !first) return
    const fit = () => {
      const rows = [...ul.children].slice(0, VISIBLE_FILAMENTS) as HTMLElement[]
      const last = rows[rows.length - 1]
      const h = last.offsetTop + last.offsetHeight - first.offsetTop
      ul.style.setProperty('--filament-list-max', `${Math.ceil(h) + 1}px`)
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(first)
    return () => ro.disconnect()
  }, [count])
  return ref
}

/**
 * TD field that edits a text draft, so partial input like "1." or "0." isn't
 * rewritten to "1" / "0" mid-typing, and junk never reaches the filament.
 */
function TdInput({
  value,
  onChange,
}: {
  value: number | undefined
  onChange: (td: number | undefined) => void
}) {
  const draft = useNumericDraft(value)
  return (
    <input
      className="td-input"
      inputMode="decimal"
      placeholder="TD"
      value={draft.text(value != null ? String(value) : '')}
      onChange={(e) => {
        const td = parseTd(e.target.value)
        if (td !== value && (td != null || e.target.value.trim() === '')) {
          onChange(td)
          draft.set(e.target.value, td)
        } else {
          draft.set(e.target.value, value)
        }
      }}
      onBlur={() => draft.clear()}
      title="Transmission distance (mm). Empty = estimated from color."
    />
  )
}

export function FilamentsPanel({
  store,
  objectFilament,
  unusedIds,
  onHelp,
  onAddFilament,
}: {
  store: AppStore
  objectFilament: Filament | null
  /** Filaments neither the model nor any sticker prints with. */
  unusedIds: readonly string[]
  onHelp: OpenHelp
  /** Opens the Add filament window. */
  onAddFilament: () => void
}) {
  return (
    <Panel title="Filaments" help="filament" onHelp={onHelp}>
      <FilamentSettings
        setupNote
        store={store}
        objectFilament={objectFilament}
        unusedIds={unusedIds}
        onAddFilament={onAddFilament}
      />
    </Panel>
  )
}

/**
 * The Filaments panel's controls. The first-visit setup shows them too, without
 * the "set these up first" note, which the setup step replaces.
 */
export function FilamentSettings({
  store,
  objectFilament,
  unusedIds,
  onAddFilament,
  setupNote = false,
}: {
  store: AppStore
  objectFilament: Filament | null
  /** Filaments neither the model nor any sticker prints with. */
  unusedIds: readonly string[]
  /** Opens the Add filament window. */
  onAddFilament: () => void
  /** Show the "set these to your spools first" note. */
  setupNote?: boolean
}) {
  const listRef = useFilamentListHeight(store.filaments.length)
  const unloadedMine = store.myFilaments.filter((m) => !findLoadedFilament(store.filaments, m))
  const full = store.filaments.length >= MAX_FILAMENTS
  const pickObjectFilament = (value: string) => {
    if (!value.startsWith(MY_OPTION)) {
      store.setBaseFilamentId(value)
      return
    }
    const entry = store.myFilaments.find((m) => m.id === value.slice(MY_OPTION.length))
    if (!entry) return
    const f = addMyFilament(store, entry)
    if (!f) return
    store.setBaseFilamentId(f.id)
    store.setStatus(`Added ${f.name} from My filaments as the object filament`)
  }
  const mixPaletteSize = useMemo(
    () =>
      buildFilamentMixPalette(store.filaments, MAX_MIX_COLORS, {
        objectFilament,
        thicknessMm: store.selectedSticker ? stickerMatchThicknessMm(store.selectedSticker) : 0.4,
      }).length,
    [store.filaments, objectFilament, store.selectedSticker],
  )

  return (
    <>
      {setupNote && store.filamentsNeedSetup && (
        <div className="setup-callout" role="note">
          <p>
            <strong>Set these to your spools first.</strong> Sticker colors are mixed from them,
            so the preview only looks like your print once they match. These are the starter
            White, Black and Red.
          </p>
          <p className="hint">
            Change a name or color, use <strong>Add filament…</strong> below, or load one of your{' '}
            <strong>Saved printers</strong>.
          </p>
          <button type="button" className="btn ghost" onClick={() => store.confirmFilaments()}>
            These are my filaments
          </button>
        </div>
      )}
      {store.printer && store.filamentSetup && (
        <p className={`hint${store.filaments.length > store.filamentCapacity ? ' warn' : ''}`}>
          {store.filaments.length > store.filamentCapacity
            ? `More than the ${store.filamentCapacity} the ${store.printer.label} with ${setupShortName(store.filamentSetup)} holds: swap the rest by hand during the print.`
            : `The ${store.printer.label} with ${setupShortName(store.filamentSetup)} holds ${store.filamentCapacity}.`}{' '}
          Change it under <strong>Filament setup</strong> in the Printer panel.
          {store.filaments.length <= store.filamentCapacity &&
            store.filamentSetup.slots < MIN_FILAMENTS &&
            ' Stickers need a second filament: without a multi-material unit, swap it by hand.'}
        </p>
      )}

      <label>
        Object filament
        <select
          className="select-input"
          value={store.baseFilamentId ?? ''}
          onChange={(e) => pickObjectFilament(e.target.value)}
        >
          {store.filaments.map((f, i) => (
            <option key={f.id} value={f.id}>
              #{i + 1} {f.name}
              {f.td != null ? ` · TD ${f.tdApprox ? '~' : ''}${f.td}` : ' · TD est.'}
            </option>
          ))}
          {unloadedMine.length > 0 && <hr />}
          {unloadedMine.length > 0 && (
            <optgroup label={full ? 'My filaments (remove one to add)' : 'My filaments'}>
              {unloadedMine.map((m) => (
                <option key={m.id} value={`${MY_OPTION}${m.id}`} disabled={full}>
                  {m.name}
                  {m.td != null ? ` · TD ${m.tdApprox ? '~' : ''}${m.td}` : ' · TD est.'}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      <p className="hint">
        The model prints in this filament. Sticker mixes are matched using TD + color as they
        appear over it ({mixPaletteSize} mix colors available).
      </p>
      {unusedIds.length > 0 && (
        <p className="hint filament-unused-hint">
          {unusedIds.length === 1
            ? '1 filament is not used by the model or any sticker. It still takes a slot in the 3MF.'
            : `${unusedIds.length} filaments are not used by the model or any sticker. They still take a slot each in the 3MF.`}
        </p>
      )}
      <ul className="filament-list" ref={listRef}>
        {store.filaments.map((f, i) => (
          <li key={f.id} className={unusedIds.includes(f.id) ? 'unused' : undefined}>
            <button
              type="button"
              className={`swatch ${store.baseFilamentId === f.id ? 'base' : ''}`}
              style={{ background: f.color }}
              title="Set as object filament"
              onClick={() => store.setBaseFilamentId(f.id)}
            />
            <input
              className="inline-input"
              aria-label="Filament name"
              value={f.name}
              onChange={(e) => store.updateFilament(f.id, { name: e.target.value })}
            />
            <input
              type="color"
              value={f.color}
              onChange={(e) => store.updateFilament(f.id, { color: e.target.value.toUpperCase() })}
              title="Color"
            />
            <TdInput
              value={f.td}
              onChange={(td) => store.updateFilament(f.id, { td, tdApprox: undefined })}
            />
            <MyFilamentStar store={store} filament={f} />
            <button
              type="button"
              className="btn ghost icon"
              onClick={() => store.removeFilament(f.id)}
              aria-label="Remove filament"
              title={
                store.filaments.length <= 2
                  ? 'Spoolmark needs at least two filaments: add another first, or edit this one'
                  : 'Remove filament'
              }
              disabled={store.filaments.length <= 2}
            >
              ×
            </button>
            <span
              className="meta filament-meta"
              title={
                (unusedIds.includes(f.id) ? `${UNUSED_TITLE}\n` : '') +
                filamentMeta(f, i, store.baseFilamentId === f.id)
              }
            >
              {unusedIds.includes(f.id) && <span className="filament-unused">Not used</span>}
              {filamentMeta(f, i, store.baseFilamentId === f.id)}
            </span>
            <MaterialBrandInputs
              material={f.material}
              brand={f.brand}
              onChange={(patch) => store.updateFilament(f.id, patch)}
            />
          </li>
        ))}
      </ul>
      <datalist id={MATERIAL_LIST_ID}>
        {MATERIAL_SUGGESTIONS.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>

      <button
        type="button"
        className="btn secondary"
        aria-haspopup="dialog"
        disabled={store.filaments.length >= MAX_FILAMENTS}
        title={store.filaments.length >= MAX_FILAMENTS ? `Maximum ${MAX_FILAMENTS} filaments` : undefined}
        onClick={onAddFilament}
      >
        Add filament…
      </button>
    </>
  )
}
