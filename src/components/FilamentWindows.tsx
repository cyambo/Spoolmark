import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { AppStore } from '../hooks/useAppStore'
import { FILAMENT_FILE_ACCEPT } from '../lib/filamentLibrary'
import { MAX_FILAMENTS } from '../lib/limits'
import { resolveObjectFilament } from '../lib/objectFilament'
import { isWebSerialSupported } from '../lib/td1s'
import { FilamentLibraryPicker } from './FilamentLibraryPicker'
import type { FilamentWindow } from './filamentWindow'
import { onDialogClosed } from './onDialogClosed'
import { addLibraryFilament, addMyFilament, parseTd, type Td1Scan } from './sidebar/filamentActions'
import { ImportClashDialog } from './sidebar/ImportClashDialog'
import { MyFilamentsPicker } from './sidebar/MyFilaments'
import { useMyFilamentFiles } from './sidebar/myFilamentFiles'
import { SuggestFilamentsDialog } from './sidebar/SuggestFilamentsDialog'
import type { TagScan } from './sidebar/tagScanActions'
import { HelpLink, type OpenHelp } from './sidebar/ui'
import { useCancelEdits } from './useCancelEdits'

const TITLES: Record<Exclude<FilamentWindow, 'suggest'>, string> = {
  add: 'Add filament',
  mine: 'My filaments',
  browse: 'Browse FilamentColors',
  import: 'Import filaments',
  export: 'Export filaments',
}

/**
 * The window behind each Filaments menu item (and the panel's Add filament…).
 * Always mounted: a scan or an import goes on after its window is closed.
 */
export function FilamentWindows({
  open,
  onOpen,
  store,
  td1,
  tags,
  onHelp,
}: {
  open: FilamentWindow | null
  /** Switch to another window, or close (null). */
  onOpen: (next: FilamentWindow | null) => void
  store: AppStore
  td1: Td1Scan
  tags: TagScan
  onHelp: OpenHelp
}) {
  const files = useMyFilamentFiles(store)
  const close = () => {
    // The Cancel scan button goes with the window.
    td1.cancel()
    tags.cancel()
    onOpen(null)
  }
  const full = store.filaments.length >= MAX_FILAMENTS
  const scanning = td1.scanning || tags.scanning
  // Switching between these windows keeps one session, so Cancel undoes it all.
  const revert = useCancelEdits(store, open !== null && open !== 'suggest')
  const cancel = () => {
    revert()
    close()
  }

  return (
    <>
      {open === 'suggest' && (
        <SuggestFilamentsDialog
          store={store}
          objectFilament={resolveObjectFilament(store.filaments, store.baseFilamentId)}
          onClose={close}
          onHelp={onHelp}
        />
      )}
      {open && open !== 'suggest' && (
        <Window
          title={TITLES[open]}
          status={store.status ?? ''}
          onClose={close}
          onCancel={cancel}
          onHelp={onHelp}
        >
          {full && (open === 'add' || open === 'mine' || open === 'browse') && (
            <p className="hint warn">
              Maximum {MAX_FILAMENTS} filaments: remove one in the Filaments panel first.
            </p>
          )}
          {open === 'add' && (
            <AddFilament store={store} td1={td1} tags={tags} onOpen={onOpen} />
          )}
          {open === 'mine' && (
            <>
              <MyFilamentsPicker
                inline
                entries={store.myFilaments}
                loaded={store.filaments}
                disabled={scanning || full}
                onAdd={(entry) => void addMyFilament(store, entry)}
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
                  onExport: () => files.exportList(store.myFilaments),
                  onExportHueForge: () => files.exportHueForge(store.myFilaments),
                  onExportTag: files.exportTag,
                  onImport: files.importFile,
                }}
              />
            </>
          )}
          {open === 'browse' && (
            <FilamentLibraryPicker
              inline
              disabled={scanning || full}
              addedIds={store.filaments.map((f) => f.libraryId)}
              onAdd={(filament) => void addLibraryFilament(store, filament)}
              onStatus={(message) => store.setStatus(message)}
            />
          )}
          {open === 'import' && <ImportFilaments onImport={files.importFile} />}
          {open === 'export' && (
            <>
              <p className="hint">
                {store.myFilaments.length
                  ? `Saves My filaments (${store.myFilaments.length}) as a file. To export one spool as an OpenPrintTag file, use ⤓ in My filaments.`
                  : 'My filaments is empty. Save a filament with ☆ in the Filaments panel first.'}
              </p>
              <button
                type="button"
                className="btn secondary"
                disabled={!store.myFilaments.length}
                onClick={() => files.exportList(store.myFilaments)}
                title="Save My filaments as a filament library file (.json)"
              >
                Export…
              </button>
              <button
                type="button"
                className="btn secondary"
                disabled={!store.myFilaments.length}
                onClick={() => files.exportHueForge(store.myFilaments)}
                title="Save My filaments as a HueForge filament library (.json)"
              >
                Export for HueForge…
              </button>
            </>
          )}
        </Window>
      )}
      <ImportClashDialog {...files.clashDialog} />
    </>
  )
}

/** A modal box with a title, the last status message, Cancel and Done. */
function Window({
  title,
  status,
  onClose,
  onCancel,
  onHelp,
  children,
}: {
  title: string
  status: string
  onClose: () => void
  onCancel: () => void
  onHelp: OpenHelp
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal()
  }, [])
  // Only messages from while this window is open: an older one isn't about it.
  const [before] = useState(status)
  return (
    <dialog
      ref={ref}
      className="import-dialog filament-window"
      aria-labelledby="filament-window-title"
      onClose={onDialogClosed(onClose)}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="filament-window-body">
        <div className="colour-pick-head">
          <h2 id="filament-window-title">{title}</h2>
          <HelpLink
            topic={title === 'Add filament' || title === 'Browse FilamentColors' ? 'filament' : 'myfilaments'}
            onHelp={onHelp}
            label={title}
          />
        </div>
        {children}
        {status && status !== before && (
          <p className="meta" role="status">
            {status}
          </p>
        )}
        <div className="colour-pick-actions">
          <button type="button" className="btn ghost" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn ghost" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </dialog>
  )
}

function ImportFilaments({ onImport }: { onImport: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <p className="hint">
        Adds to My filaments from a Spoolmark or HueForge filament library, a Spoolman export
        (JSON or CSV) or an OpenPrintTag file (.bin).
      </p>
      <button type="button" className="btn secondary" onClick={() => input.current?.click()}>
        Choose file…
      </button>
      <input
        ref={input}
        type="file"
        aria-label="Import filaments"
        accept={FILAMENT_FILE_ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) onImport(file)
        }}
      />
    </>
  )
}

/** A filament by hand or from a scan, with the way to the two libraries. */
function AddFilament({
  store,
  td1,
  tags,
  onOpen,
}: {
  store: AppStore
  td1: Td1Scan
  tags: TagScan
  onOpen: (next: FilamentWindow) => void
}) {
  const [name, setName] = useState('')
  const [color, setColor] = useState('#C45C26')
  const [td, setTd] = useState('')
  const full = store.filaments.length >= MAX_FILAMENTS
  const serialOk = isWebSerialSupported()
  const scanning = td1.scanning || tags.scanning

  const addManual = () => {
    const n = name.trim() || `Filament ${store.filaments.length + 1}`
    store.addFilament({ name: n, color: color.toUpperCase(), td: parseTd(td), source: 'manual' })
    setName('')
    setTd('')
    store.setStatus(`Added ${n}`)
  }

  return (
    <>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          if (!full) addManual()
        }}
      >
        <input placeholder="Name" aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <input type="color" aria-label="Color" value={color} onChange={(e) => setColor(e.target.value)} />
        <input
          placeholder="TD"
          aria-label="TD"
          className="td-input"
          inputMode="decimal"
          title="Transmission distance (mm). Empty = estimated from color."
          value={td}
          onChange={(e) => setTd(e.target.value)}
        />
        <button type="submit" className="btn" disabled={full}>
          Add
        </button>
      </form>

      {!serialOk && (
        <p className="hint warn" role="note">
          Scanning needs Chrome or Edge on a desktop computer: this browser can't connect to USB
          devices. Type the TD above or use <strong>Browse FilamentColors…</strong> instead, and for a
          tagged spool, Import… a tag file in My filaments.
        </p>
      )}
      <button
        type="button"
        className="btn secondary"
        // The Name box and color (TD-0 has no color sensor) are used for the scan.
        onClick={() => void td1.scan({ name, fallbackColor: color, onAdded: () => setName('') })}
        disabled={!serialOk || scanning || full}
        title={serialOk ? undefined : 'TD-1 scanning needs Chrome or Edge on desktop'}
      >
        {td1.scanning ? 'Listening for TD-1…' : 'Scan with TD-1 (USB)'}
      </button>
      {td1.scanning && (
        <button type="button" className="btn ghost" onClick={td1.cancel}>
          Cancel scan
        </button>
      )}
      <button
        type="button"
        className="btn secondary"
        onClick={() => void tags.scan()}
        disabled={!serialOk || scanning || full}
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
      <div className="mode-row">
        <button type="button" className="btn ghost" onClick={() => onOpen('mine')}>
          My filaments…
        </button>
        <button type="button" className="btn ghost" onClick={() => onOpen('browse')}>
          Browse FilamentColors…
        </button>
      </div>
      {serialOk && (
        <details className="trouble">
          <summary>Trouble connecting?</summary>
          <p className="hint">
            Spoolmark listens for the TD-1's readings (and sends <code>connect</code> →{' '}
            <code>P</code> only if it stays silent). The name in the Name box is used for the scan.
            If Chrome shows <code>TD-1 … Paired</code> with Connect grayed out, Cancel and use{' '}
            <strong>Scan with TD-1 (USB)</strong> (no dialog). First time, Scan asks for the port:
            pick <code>cu.usbmodem…</code> → Connect, then <strong>insert filament</strong>. If a
            remembered port won't open, Scan asks again; if it stays silent, click Scan again to
            pick another. Close HueForge if it locks the port. Only a port that reports as a TD-1,
            or one you picked, is reused without asking.
          </p>
        </details>
      )}
      {serialOk && (
        <details className="trouble">
          <summary>Trouble reading tags?</summary>
          <p className="hint">
            <strong>Scan tag (USB)</strong> needs a PN532 reader in its serial (HSU) mode (a switch
            or jumpers on the board). The first scan asks for its USB port; then hold the tag flat
            on the reader until the Scanned filament box opens. If no PN532 answers on a port, the
            next scan asks for the port again. It reads OpenSpool, TigerTag and Bambu Lab tags;
            Prusa's OpenPrintTag tags need another kind of reader, so Import… their file in My
            filaments.
          </p>
        </details>
      )}
    </>
  )
}
