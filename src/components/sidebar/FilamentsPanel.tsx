import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import { isWebSerialSupported } from '../../lib/td1s'
import { MIN_FILAMENTS, setupShortName } from '../../lib/printerSetups'
import { buildFilamentMixPalette } from '../../lib/color'
import { stickerMatchThicknessMm } from '../../lib/stickerFrame'
import type { Filament } from '../../types'
import { FilamentLibraryPicker } from '../FilamentLibraryPicker'
import { Panel, type OpenHelp } from './ui'
import { useNumericDraft } from './uiState'
import { addLibraryFilament, addMyFilament, parseTd, type Td1Scan } from './filamentActions'
import { MATERIAL_SUGGESTIONS } from '../../lib/slicerFilament'
import { downloadBlob } from '../../lib/download'
import {
  findLoadedFilament,
  importClashes,
  myFilamentState,
  savedEntry,
  type ClashChoice,
} from '../../lib/myFilaments'
import {
  LIBRARY_FILE_NAME,
  LIBRARY_MIME,
  readFilamentFile,
  type FilamentFile,
  serializeFilamentLibrary,
} from '../../lib/filamentLibrary'
import { MAX_MY_FILAMENTS } from '../../lib/myFilaments'
import { HUEFORGE_FILE_NAME, serializeHueForge } from '../../lib/filamentInterchange'
import { filamentToOpenPrintTag, openPrintTagFileName } from '../../lib/openPrintTag'
import { MyFilamentsPicker } from './MyFilaments'
import { ImportClashDialog, type PendingImport } from './ImportClashDialog'
import { SuggestFilamentsDialog } from './SuggestFilamentsDialog'
import type { TagScan } from './tagScanActions'
import { MAX_FILAMENTS, MAX_MIX_COLORS } from '../../lib/limits'

const MATERIAL_LIST_ID = 'filament-material-suggestions'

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
  td1,
  tags,
  unusedIds,
  onHelp,
}: {
  store: AppStore
  objectFilament: Filament | null
  /** The app's TD-1 scanner (shared with a sticker's Change color…). */
  td1: Td1Scan
  /** The app's NFC tag scanner, used the same way. */
  tags: TagScan
  /** Filaments neither the model nor any sticker prints with. */
  unusedIds: readonly string[]
  onHelp: OpenHelp
}) {
  const [suggesting, setSuggesting] = useState(false)
  return (
    <Panel title="Filaments" help="filament" onHelp={onHelp}>
      <FilamentSettings
        store={store}
        objectFilament={objectFilament}
        td1={td1}
        tags={tags}
        unusedIds={unusedIds}
        onHelp={onHelp}
        onSuggest={() => setSuggesting(true)}
      />
      {suggesting && (
        <SuggestFilamentsDialog
          store={store}
          objectFilament={objectFilament}
          onClose={() => setSuggesting(false)}
          onHelp={onHelp}
        />
      )}
    </Panel>
  )
}

/**
 * The Filaments panel's controls. The first-visit setup shows them too,
 * without the TD-1 and tag scanners (their dialogs belong to the panel's copy) and
 * without the "set these up first" note, which the setup step replaces.
 */
export function FilamentSettings({
  store,
  objectFilament,
  td1,
  tags,
  unusedIds,
  onHelp,
  onSuggest,
}: {
  store: AppStore
  objectFilament: Filament | null
  /** Opens Suggest filaments; leave it out to hide the button. */
  onSuggest?: () => void
  /** The TD-1 scanner; leave it out to hide scanning. */
  td1?: Td1Scan
  /** The NFC tag scanner; leave it out to hide it. */
  tags?: TagScan
  /** Filaments neither the model nor any sticker prints with. */
  unusedIds: readonly string[]
  onHelp: OpenHelp
}) {
  const listRef = useFilamentListHeight(store.filaments.length)
  const [manualName, setManualName] = useState('')
  const [manualColor, setManualColor] = useState('#C45C26')
  const [manualTd, setManualTd] = useState('')
  const serialOk = isWebSerialSupported()
  const [importAsk, setImportAsk] = useState<PendingImport | null>(null)
  const finishImport = (
    { fileName, read }: { fileName: string; read: FilamentFile },
    choices?: Record<string, ClashChoice>,
  ) => {
    const { imported, skipped, dropped } = store.importMyFilaments(read.filaments, choices)
    const spools = (n: number) => `${n} ${n === 1 ? 'filament' : 'filaments'}`
    store.setStatus(
      !imported
        ? dropped
          ? `My filaments is full: ${fileName} was not imported`
          : skipped
            ? `Skipped ${spools(skipped)}: My filaments is unchanged`
            : `${fileName} has no filaments to import`
        : dropped
          ? `Imported ${imported} of ${read.filaments.length} filaments (My filaments is full)`
          : (read.kind === 'openprinttag'
              ? `Imported ${read.filaments[0].name} from an OpenPrintTag file into My filaments`
              : `Imported ${spools(imported)} into My filaments`) +
            (skipped ? ` · ${skipped} skipped` : '') +
            ('left' in read && read.left ? ` · ${read.left} in the file left out` : '') +
            ('cut' in read && read.cut ? ` · only the first ${MAX_MY_FILAMENTS} were read` : ''),
    )
  }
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
  const scanning = (td1?.scanning ?? false) || (tags?.scanning ?? false)
  const showTd1 = !!td1 && (td1.enabled || td1.scanning)
  const showTags = !!tags && (tags.enabled || tags.scanning)
  const imported = td1?.imported ?? null
  const setImported = (next: typeof imported) => td1?.setImported(next)
  const [saveImported, setSaveImported] = useState(false)
  const importedDialog = useRef<HTMLDialogElement>(null)
  const closeImported = () => {
    if (imported && !imported.name.trim()) {
      store.updateFilament(imported.id, { name: imported.defaultName })
    }
    if (imported && saveImported) {
      const f = store.filaments.find((x) => x.id === imported.id)
      const name = imported.name.trim() || imported.defaultName
      if (f) {
        store.saveToMyFilaments([{ ...f, name }])
        store.setStatus(`Saved ${name} to My filaments`)
      }
    }
    setImported(null)
  }
  useEffect(() => {
    const d = importedDialog.current
    if (!d) return
    if (imported && !d.open) {
      setSaveImported(false)
      d.showModal()
    }
    else if (!imported && d.open) d.close()
  }, [imported])

  const mixPaletteSize = useMemo(
    () =>
      buildFilamentMixPalette(store.filaments, MAX_MIX_COLORS, {
        objectFilament,
        thicknessMm: store.selectedSticker ? stickerMatchThicknessMm(store.selectedSticker) : 0.4,
      }).length,
    [store.filaments, objectFilament, store.selectedSticker],
  )

  const addManual = () => {
    if (store.filaments.length >= MAX_FILAMENTS) {
      store.setStatus(`Maximum ${MAX_FILAMENTS} filaments`)
      return
    }
    const name = manualName.trim() || `Filament ${store.filaments.length + 1}`
    store.addFilament({
      name,
      color: manualColor.toUpperCase(),
      td: parseTd(manualTd),
      source: 'manual',
    })
    setManualName('')
    setManualTd('')
    store.setStatus(`Added ${name}`)
  }

  const scanTd1s = () =>
    td1?.scan({
      // The Add row's name and color (TD-0 has no color sensor) are used for the scan.
      name: manualName,
      fallbackColor: manualColor,
      onAdded: () => setManualName(''),
    })

  return (
    <>
      {td1 && store.filamentsNeedSetup && (
        <div className="setup-callout" role="note">
          <p>
            <strong>Set these to your spools first.</strong> Sticker colors are mixed from them,
            so the preview only looks like your print once they match. These are the starter
            White, Black and Red.
          </p>
          <p className="hint">
            Change a name or color, add filaments below, or load one of your{' '}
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

      {store.filaments.length < MAX_FILAMENTS && (
        <div className="row">
          <input placeholder="Name" value={manualName} onChange={(e) => setManualName(e.target.value)} />
          <input type="color" value={manualColor} onChange={(e) => setManualColor(e.target.value)} />
          <input
            placeholder="TD"
            value={manualTd}
            onChange={(e) => setManualTd(e.target.value)}
            className="td-input"
          />
          <button type="button" className="btn" onClick={addManual}>
            Add
          </button>
        </div>
      )}

      <MyFilamentsPicker
        entries={store.myFilaments}
        loaded={store.filaments}
        disabled={scanning || store.filaments.length >= MAX_FILAMENTS}
        onAdd={(entry) => void addMyFilament(store, entry)}
        onHelp={() => onHelp('myfilaments')}
        manage={{
          onSaveAll: () => {
            store.saveToMyFilaments(store.filaments)
            const n = store.filaments.filter((f) => f.name.trim()).length
            store.setStatus(`Saved ${n} ${n === 1 ? 'filament' : 'filaments'} to My filaments`)
          },
          onRemove: (entry) => {
            store.removeMyFilament(entry.id)
            store.setStatus(`Removed ${entry.name} from My filaments`)
          },
          onExport: () => {
            const json = serializeFilamentLibrary(store.myFilaments)
            downloadBlob(new Blob([json], { type: LIBRARY_MIME }), LIBRARY_FILE_NAME)
            const n = store.myFilaments.length
            store.setStatus(`Exported ${n} ${n === 1 ? 'filament' : 'filaments'}`)
          },
          onExportHueForge: () => {
            const json = serializeHueForge(store.myFilaments)
            downloadBlob(new Blob([json], { type: LIBRARY_MIME }), HUEFORGE_FILE_NAME)
            const n = store.myFilaments.length
            store.setStatus(`Exported ${n} ${n === 1 ? 'filament' : 'filaments'} for HueForge`)
          },
          onExportTag: (entry) => {
            try {
              const bytes = filamentToOpenPrintTag(entry)
              downloadBlob(
                new Blob([bytes as BlobPart], { type: 'application/octet-stream' }),
                openPrintTagFileName(entry),
              )
              store.setStatus(`Exported ${entry.name} as an OpenPrintTag file`)
            } catch (err) {
              store.setStatus(err instanceof Error ? err.message : `Could not export ${entry.name}`)
            }
          },
          onImport: (file) => {
            void file
              .arrayBuffer()
              .then((buffer) => {
                const read = readFilamentFile(new Uint8Array(buffer))
                const pending = { fileName: file.name, read }
                const clashes = importClashes(store.myFilaments, read.filaments)
                if (clashes.length) setImportAsk({ ...pending, clashes })
                else finishImport(pending)
              })
              .catch((err: unknown) =>
                store.setStatus(`${file.name}: ${err instanceof Error ? err.message : 'could not import it'}`),
              )
          },
        }}
      />

      {onSuggest && store.myFilaments.length > 0 && (
        <button type="button" className="btn secondary" onClick={onSuggest} disabled={scanning}>
          Suggest filaments…
        </button>
      )}

      <ImportClashDialog
        pending={importAsk}
        onImport={(choices) => {
          if (importAsk) finishImport(importAsk, choices)
          setImportAsk(null)
        }}
        onClose={() => setImportAsk(null)}
      />

      <FilamentLibraryPicker
        disabled={scanning || store.filaments.length >= MAX_FILAMENTS}
        addedIds={store.filaments.map((f) => f.libraryId)}
        onAdd={(filament) => void addLibraryFilament(store, filament)}
        onStatus={(message) => store.setStatus(message)}
      />

      {(showTd1 || showTags) && (
        <>
          {!serialOk && (
            <p className="hint warn" role="note">
              Scanning needs Chrome or Edge on a desktop computer: this browser can't connect to USB
              devices. Type the TD above or use <strong>Browse FilamentColors…</strong> instead
              {showTags ? ', and for a tagged spool, Import… a tag file in My filaments' : ''}.
            </p>
          )}
          {showTd1 && (
            <>
              <button
                type="button"
                className="btn secondary"
                onClick={() => void scanTd1s()}
                disabled={!serialOk || scanning || store.filaments.length >= MAX_FILAMENTS}
                title={serialOk ? undefined : 'TD-1 scanning needs Chrome or Edge on desktop'}
              >
                {td1?.scanning ? 'Listening for TD-1…' : 'Scan with TD-1 (USB)'}
              </button>
              {td1?.scanning && (
                <button type="button" className="btn ghost" onClick={td1.cancel}>
                  Cancel scan
                </button>
              )}
            </>
          )}
          {showTags && tags && (
            <>
              <button
                type="button"
                className="btn secondary"
                onClick={() => void tags.scan()}
                disabled={!serialOk || scanning || store.filaments.length >= MAX_FILAMENTS}
                title={
                  serialOk
                    ? 'Read a spool’s NFC tag (OpenSpool, TigerTag, Bambu Lab) with a PN532 reader'
                    : 'Scanning tags needs Chrome or Edge on desktop'
                }
              >
                {tags.scanning ? 'Reading tag…' : 'Scan tag (USB)'}
              </button>
              {tags.scanning && (
                <button type="button" className="btn ghost" onClick={tags.cancel}>
                  Cancel scan
                </button>
              )}
            </>
          )}
          {serialOk && showTd1 && (
            <details className="trouble">
              <summary>Trouble connecting?</summary>
              <p className="hint">
                Spoolmark listens for the TD-1's readings (and sends <code>connect</code> →{' '}
                <code>P</code> only if it stays silent). The name in the Add row is used for the scan. If
                Chrome shows <code>TD-1 … Paired</code> with Connect grayed out, Cancel and use{' '}
                <strong>Scan with TD-1 (USB)</strong> (no dialog). First time, Scan asks for the port:
                pick <code>cu.usbmodem…</code> → Connect, then <strong>insert filament</strong>. If a
                remembered port won't open, Scan asks again; if it stays silent, click Scan again to
                pick another. Close
                HueForge if it locks the port. Only a port that reports as a TD-1, or one you picked,
                is reused without asking.
              </p>
            </details>
          )}
          {serialOk && showTags && (
            <details className="trouble">
              <summary>Trouble reading tags?</summary>
              <p className="hint">
                <strong>Scan tag (USB)</strong> needs a PN532 reader in its serial (HSU) mode (a
                switch or jumpers on the board). The first scan asks for its USB port; then hold the
                tag flat on the reader until the Scanned filament box opens. If no PN532 answers on a
                port, the next scan asks for the port again. It reads OpenSpool, TigerTag and Bambu
                Lab tags; Prusa's OpenPrintTag tags need another kind of reader, so Import… their
                file in My filaments.
              </p>
            </details>
          )}
        </>
      )}

      {td1 && (
        <dialog
          ref={importedDialog}
          className="import-dialog"
          aria-labelledby="import-dialog-title"
          onClose={() => closeImported()}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeImported()
          }}
        >
          {imported ? (
            <form method="dialog" className="import-dialog-body">
              <h2 id="import-dialog-title">Imported filament</h2>
              <div className="import-dialog-swatch" style={{ background: imported.color }} />
              <label className="import-dialog-name">
                <span className="meta">Name</span>
                <input
                  type="text"
                  value={imported.name}
                  placeholder={imported.defaultName}
                  autoFocus
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => {
                    const name = e.target.value
                    setImported({ ...imported, name })
                    store.updateFilament(imported.id, { name: name.trim() || imported.defaultName })
                  }}
                />
              </label>
              <div className="import-dialog-material">
                <label className="import-dialog-name">
                  <span className="meta">Material</span>
                  <input
                    type="text"
                    list={MATERIAL_LIST_ID}
                    placeholder="PLA"
                    value={imported.material}
                    onChange={(e) => {
                      const material = e.target.value
                      setImported({ ...imported, material })
                      store.updateFilament(imported.id, { material: optionalText(material) })
                    }}
                  />
                </label>
                <label className="import-dialog-name">
                  <span className="meta">Brand</span>
                  <input
                    type="text"
                    placeholder="Generic"
                    value={imported.brand}
                    onChange={(e) => {
                      const brand = e.target.value
                      setImported({ ...imported, brand })
                      store.updateFilament(imported.id, { brand: optionalText(brand) })
                    }}
                  />
                </label>
              </div>
              <dl className="import-dialog-stats">
                <div>
                  <dt>Color</dt>
                  <dd>{imported.color}</dd>
                </div>
                <div>
                  <dt>TD</dt>
                  <dd>{imported.td}</dd>
                </div>
              </dl>
              <label className="inline-label filament-library-check">
                <input
                  type="checkbox"
                  checked={saveImported}
                  onChange={(e) => setSaveImported(e.target.checked)}
                />
                Save to My filaments
              </label>
              {!imported.hasColor ? (
                <p className="meta">No color sensor on this unit — color taken from the Add row.</p>
              ) : null}
              <button type="submit" className="btn primary wide">
                OK
              </button>
            </form>
          ) : null}
        </dialog>
      )}
    </>
  )
}
