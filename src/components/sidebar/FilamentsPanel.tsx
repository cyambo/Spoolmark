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

/** A filament row's tooltip: slot, color, TD and where it came from. */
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

/** Rows the filament list always shows, even when the column has no room left. */
const VISIBLE_FILAMENTS = 4

/**
 * Measure what the list's CSS needs to run to the bottom of the column: the
 * height of the first VISIBLE_FILAMENTS rows (the list's smallest size, so
 * fonts, theme and panel width don't leave one of them cut in half), and the
 * panel's height with every row showing (where the panel stops growing).
 */
function useFilamentListHeight(count: number) {
  const ref = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const ul = ref.current
    const panel = ul?.closest<HTMLElement>('.panel')
    const first = ul?.firstElementChild as HTMLElement | null
    if (!ul || !panel || !first) return
    const fit = () => {
      // A folded panel has no heights to measure.
      if (!ul.offsetHeight) return
      const rows = [...ul.children].slice(0, VISIBLE_FILAMENTS) as HTMLElement[]
      const last = rows[rows.length - 1]
      const h = last.offsetTop + last.offsetHeight - first.offsetTop
      ul.style.setProperty('--filament-list-max', `${Math.ceil(h) + 1}px`)
      // From the rows, not scrollHeight, which is never less than the list's
      // own height and so would keep the panel too tall after it shrinks.
      const end = ul.lastElementChild as HTMLElement
      const content = end.offsetTop + end.offsetHeight - first.offsetTop + 6
      // Where the panel's last button ends, not the panel's own height, which
      // is stale while the cap holds it too short or too tall.
      const style = getComputedStyle(panel)
      const natural =
        panel.lastElementChild!.getBoundingClientRect().bottom -
        panel.getBoundingClientRect().top +
        parseFloat(style.paddingBottom) +
        parseFloat(style.borderBottomWidth)
      const full = natural - ul.offsetHeight + content
      panel.style.setProperty('--filament-panel-max', `${Math.ceil(full)}px`)
    }
    fit()
    // The panel's other parts too: a note appearing or rewrapping changes the
    // total without the list or a capped panel changing size.
    const ro = new ResizeObserver(fit)
    const watch = () => {
      for (const el of [ul, ...ul.children, ...panel.children]) ro.observe(el)
    }
    watch()
    const added = new MutationObserver(() => {
      watch()
      fit()
    })
    added.observe(panel, { childList: true })
    return () => {
      ro.disconnect()
      added.disconnect()
    }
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
      placeholder="est."
      aria-label="TD"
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
      <button
        type="button"
        className={`chip ${store.paintTool?.target === 'model' ? 'on' : ''}`}
        aria-pressed={store.paintTool?.target === 'model'}
        disabled={!store.modelUrl}
        title="Brush or fill filament colors onto the model itself"
        onClick={() => (store.paintTool?.target === 'model' ? store.stopPaint() : store.startModelPaint())}
      >
        Paint model…
      </button>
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
            <strong>Set these to your spools first.</strong> Sticker colors are mixed from them.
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
          Change it at <strong>Filament setup</strong> in the Printer panel.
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
      <p className="hint">The model prints in this. {mixPaletteSize} mix colors available.</p>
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
            <input
              type="color"
              className={store.baseFilamentId === f.id ? 'base' : undefined}
              value={f.color}
              onChange={(e) => store.updateFilament(f.id, { color: e.target.value.toUpperCase() })}
              title={`Color · ${filamentMeta(f, i, store.baseFilamentId === f.id)}`}
              aria-label="Filament color"
            />
            <div className="filament-name-line">
              <input
                className="inline-input"
                aria-label="Filament name"
                title={f.name}
                value={f.name}
                onChange={(e) => store.updateFilament(f.id, { name: e.target.value })}
              />
              {unusedIds.includes(f.id) && (
                <span className="filament-unused" title={UNUSED_TITLE}>
                  Not used
                </span>
              )}
            </div>
            <span className="meta filament-slot" title={filamentMeta(f, i, store.baseFilamentId === f.id)}>
              #{i + 1}
            </span>
            <label className="meta filament-td">
              {f.tdApprox ? 'TD ~' : 'TD'}
              <TdInput
                value={f.td}
                onChange={(td) => store.updateFilament(f.id, { td, tdApprox: undefined })}
              />
            </label>
            <MaterialBrandInputs
              material={f.material}
              brand={f.brand}
              onChange={(patch) => store.updateFilament(f.id, patch)}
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
