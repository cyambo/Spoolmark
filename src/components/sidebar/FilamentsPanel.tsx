import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import { acquireTd1sPort, isWebSerialSupported, readTd1sOnce } from '../../lib/td1s'
import { buildFilamentMixPalette } from '../../lib/color'
import { stickerMatchThicknessMm } from '../../lib/stickerFrame'
import type { Filament } from '../../types'
import { FilamentLibraryPicker } from '../FilamentLibraryPicker'
import { Panel, type OpenHelp } from './ui'
import { useNumericDraft } from './uiState'

/** TD in mm from user text: positive finite number, else unset (estimated). */
function parseTd(text: string): number | undefined {
  const v = Number(text.trim().replace(',', '.'))
  return text.trim() !== '' && Number.isFinite(v) && v > 0 ? v : undefined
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
      title="Transmission distance (mm). Empty = estimated from colour."
    />
  )
}

export function FilamentsPanel({
  store,
  objectFilament,
  onHelp,
}: {
  store: AppStore
  objectFilament: Filament | null
  onHelp: OpenHelp
}) {
  const [manualName, setManualName] = useState('')
  const [manualColor, setManualColor] = useState('#C45C26')
  const [manualTd, setManualTd] = useState('')
  const [scanning, setScanning] = useState(false)
  const scanAbort = useRef<AbortController | null>(null)
  const [imported, setImported] = useState<{
    id: string
    defaultName: string
    name: string
    color: string
    td: number
    hasColor: boolean
  } | null>(null)
  const importedDialog = useRef<HTMLDialogElement>(null)
  const closeImported = () => {
    if (imported && !imported.name.trim()) {
      store.updateFilament(imported.id, { name: imported.defaultName })
    }
    setImported(null)
  }
  useEffect(() => {
    const d = importedDialog.current
    if (!d) return
    if (imported && !d.open) d.showModal()
    else if (!imported && d.open) d.close()
  }, [imported])

  const mixPaletteSize = useMemo(
    () =>
      buildFilamentMixPalette(store.filaments, 32, {
        objectFilament,
        thicknessMm: store.selectedSticker ? stickerMatchThicknessMm(store.selectedSticker) : 0.4,
      }).length,
    [store.filaments, objectFilament, store.selectedSticker],
  )

  const addManual = () => {
    if (store.filaments.length >= 16) {
      store.setStatus('Maximum 16 filaments')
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

  const scanTd1s = async (forcePrompt = false) => {
    if (!isWebSerialSupported()) {
      store.setStatus('Web Serial needs Chrome or Edge on desktop')
      return
    }
    const abort = new AbortController()
    scanAbort.current = abort
    setScanning(true)
    store.setStatus(
      forcePrompt
        ? 'Pick the TD-1 USB serial port (cu.usbmodem… on Mac)…'
        : 'Connecting to TD-1 over USB…',
    )
    try {
      const port = await acquireTd1sPort({
        forcePrompt,
        onStatus: (message) => store.setStatus(message),
      })
      const m = await readTd1sOnce(port, {
        timeoutMs: 60000,
        signal: abort.signal,
        onStatus: (message) => store.setStatus(message),
      })
      // TD-0 measures TD only: keep the colour picked in the Add row.
      const color = m.hasColor ? m.color : manualColor.toUpperCase()
      const name = manualName.trim() || (m.hasColor ? `TD-1S ${m.color}` : `TD-0 TD ${m.td}`)
      const added = store.addFilament({ name, color, td: m.td, source: 'td1s' })
      setManualName('')
      setImported({ id: added.id, defaultName: name, name, color, td: m.td, hasColor: m.hasColor })
      store.setStatus(
        m.hasColor
          ? `Scanned ${m.color} · TD ${m.td}`
          : `Scanned TD ${m.td} (no colour sensor — set the colour by hand)`,
      )
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        store.setStatus('TD-1 scan cancelled')
      } else if (err instanceof DOMException && err.name === 'NotFoundError') {
        store.setStatus(
          'No serial port selected. If TD-1 showed as Paired with Connect disabled, Cancel and click Scan with TD-1 (USB) instead.',
        )
      } else {
        store.setStatus(err instanceof Error ? err.message : 'TD-1S scan failed')
      }
    } finally {
      if (scanAbort.current === abort) scanAbort.current = null
      setScanning(false)
    }
  }

  return (
    <Panel title="Filaments" help="filament" onHelp={onHelp}>
      <label>
        Printer filament count
        <input
          type="range"
          min={2}
          max={16}
          step={1}
          value={store.filamentSlotCount}
          onChange={(e) => store.setFilamentSlotCount(Number(e.target.value))}
        />
        <span className="meta">{store.filamentSlotCount} slots</span>
      </label>

      <label>
        Object filament
        <select
          className="select-input"
          value={store.baseFilamentId ?? ''}
          onChange={(e) => store.setBaseFilamentId(e.target.value)}
        >
          {store.filaments.map((f, i) => (
            <option key={f.id} value={f.id}>
              #{i + 1} {f.name}
              {f.td != null ? ` · TD ${f.tdApprox ? '~' : ''}${f.td}` : ' · TD est.'}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">
        The model prints in this filament. Sticker mixes are matched using TD + color as they
        appear over it ({mixPaletteSize} mix colors available).
      </p>
      <ul className="filament-list">
        {store.filaments.map((f, i) => (
          <li key={f.id}>
            <button
              type="button"
              className={`swatch ${store.baseFilamentId === f.id ? 'base' : ''}`}
              style={{ background: f.color }}
              title="Set as object filament"
              onClick={() => store.setBaseFilamentId(f.id)}
            />
            <div className="filament-info">
              <input
                className="inline-input"
                value={f.name}
                onChange={(e) => store.updateFilament(f.id, { name: e.target.value })}
              />
              <span className="meta">
                #{i + 1} · {f.color}
                {f.td != null ? ` · TD ${f.tdApprox ? '~' : ''}${f.td}` : ' · TD est.'}
                {f.tdApprox ? ' (library)' : ''}
                {f.source === 'td1s' ? ' · TD-1S' : ''}
                {f.source === 'filamentcolors' ? ' · FilamentColors' : ''}
                {store.baseFilamentId === f.id ? ' · object' : ''}
              </span>
            </div>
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
            <button
              type="button"
              className="btn ghost icon"
              onClick={() => store.removeFilament(f.id)}
              aria-label="Remove filament"
              disabled={store.filaments.length <= 2}
            >
              ×
            </button>
          </li>
        ))}
      </ul>

      {store.filaments.length < 16 && (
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

      <FilamentLibraryPicker
        disabled={scanning || store.filaments.length >= 16}
        addedIds={store.filaments.map((f) => f.libraryId)}
        onAdd={(filament) => {
          if (store.filaments.length >= 16) {
            store.setStatus('Maximum 16 filaments')
            return
          }
          if (
            filament.libraryId != null &&
            store.filaments.some((f) => f.libraryId === filament.libraryId)
          ) {
            store.setStatus(`${filament.name} is already in your filaments`)
            return
          }
          store.addFilament(filament)
        }}
        onStatus={(message) => store.setStatus(message)}
      />

      <button
        type="button"
        className="btn secondary"
        onClick={() => void scanTd1s(false)}
        disabled={scanning || store.filaments.length >= 16}
      >
        {scanning ? 'Listening for TD-1…' : 'Scan with TD-1 (USB)'}
      </button>
      {scanning ? (
        <button type="button" className="btn ghost" onClick={() => scanAbort.current?.abort()}>
          Cancel scan
        </button>
      ) : (
        <button
          type="button"
          className="btn ghost"
          onClick={() => void scanTd1s(true)}
          disabled={store.filaments.length >= 16}
        >
          Pick USB port…
        </button>
      )}
      {!isWebSerialSupported() && (
        <p className="hint warn">Web Serial unavailable here — use Chrome/Edge desktop.</p>
      )}
      <details className="trouble">
        <summary>Trouble connecting?</summary>
        <p className="hint">
          Spoolmark listens for the TD-1's readings (and sends <code>connect</code> →{' '}
          <code>P</code> only if it stays silent). The name in the Add row is used for the scan. If
          Chrome shows <code>TD-1 … Paired</code> with Connect greyed out, Cancel and use{' '}
          <strong>Scan with TD-1 (USB)</strong> (no dialog). First time: Pick USB port →{' '}
          <code>cu.usbmodem…</code> → Connect, then <strong>insert filament</strong>. Close
          HueForge if it locks the port.
        </p>
      </details>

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
            {!imported.hasColor ? (
              <p className="meta">No colour sensor on this unit — colour taken from the Add row.</p>
            ) : null}
            <button type="submit" className="btn primary wide">
              OK
            </button>
          </form>
        ) : null}
      </dialog>
    </Panel>
  )
}
