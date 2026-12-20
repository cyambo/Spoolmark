import { useState } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import { isWebSerialSupported } from '../../lib/td1s'
import { FilamentLibraryPicker } from '../FilamentLibraryPicker'
import { addLibraryFilament, addMyFilament, parseTd, type Td1Scan } from './filamentActions'
import { MyFilamentsPicker } from './MyFilaments'
import type { TagScan } from './tagScanActions'
import type { OpenHelp } from './ui'
import { MAX_FILAMENTS } from '../../lib/limits'


/**
 * Filaments in Choose colours: the loaded filaments, and Add filament… to
 * add one by hand, from My filaments, the FilamentColors library, a TD-1 scan or
 * a spool's NFC tag. A
 * new filament goes into Filaments and the previews redo in it.
 */
export function ColourPickFilaments({
  store,
  td1,
  tags,
  onHelp,
}: {
  store: AppStore
  td1: Td1Scan
  tags: TagScan
  onHelp: OpenHelp
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [color, setColor] = useState('#C45C26')
  const [td, setTd] = useState('')
  const filaments = store.filaments
  const full = filaments.length >= MAX_FILAMENTS
  const serialOk = isWebSerialSupported()

  const addManual = () => {
    if (full) {
      store.setStatus(`Maximum ${MAX_FILAMENTS} filaments`)
      return
    }
    const n = name.trim() || `Filament ${filaments.length + 1}`
    store.addFilament({ name: n, color: color.toUpperCase(), td: parseTd(td), source: 'manual' })
    setName('')
    setTd('')
    store.setStatus(`Added ${n}`)
  }

  return (
    <div className="colour-pick-filaments">
      <div className="colour-pick-filaments-head">
        <span className="colour-pick-filaments-title">Filaments</span>
        <div className="colour-pick-filament-chips" aria-label="Loaded filaments">
          {filaments.map((f) => (
            <span key={f.id} className="chip static" title={f.td != null ? `TD ${f.td} mm` : undefined}>
              <span className="swatch static mini" style={{ background: f.color }} aria-hidden />
              {f.name}
            </span>
          ))}
        </div>
        <button
          type="button"
          className="btn ghost"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? 'Done adding' : 'Add filament…'}
        </button>
      </div>
      {open && (
        <div className="colour-pick-filaments-add">
          {full ? (
            <p className="hint warn">Maximum {MAX_FILAMENTS} filaments: remove one in the Filaments panel first.</p>
          ) : (
            <div className="row">
              <input
                placeholder="Name"
                aria-label="Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <input
                type="color"
                aria-label="Colour"
                value={color}
                onChange={(e) => setColor(e.target.value)}
              />
              <input
                placeholder="TD"
                aria-label="TD"
                value={td}
                onChange={(e) => setTd(e.target.value)}
                className="td-input"
                inputMode="decimal"
                title="Transmission distance (mm). Empty = estimated from colour."
              />
              <button type="button" className="btn" onClick={addManual}>
                Add
              </button>
            </div>
          )}
          {(td1.enabled || td1.scanning || tags.enabled || tags.scanning) && (
            <div className="mode-row">
              {(td1.enabled || td1.scanning) &&
                (td1.scanning ? (
                  <button type="button" className="btn ghost" onClick={td1.cancel}>
                    Cancel scan
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={full || !serialOk || tags.scanning}
                    title={
                      !serialOk
                        ? 'TD-1 scanning needs Chrome or Edge on desktop'
                        : 'Scan a spool and add it to your filaments'
                    }
                    onClick={() =>
                      void td1.scan({ name, fallbackColor: color, onAdded: () => setName('') })
                    }
                  >
                    Scan with TD-1 (USB)
                  </button>
                ))}
              {(tags.enabled || tags.scanning) &&
                (tags.scanning ? (
                  <button type="button" className="btn ghost" onClick={tags.cancel}>
                    Cancel scan
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={full || !serialOk || td1.scanning}
                    title={
                      !serialOk
                        ? 'Scanning tags needs Chrome or Edge on desktop'
                        : 'Read a spool’s NFC tag and add it to your filaments'
                    }
                    onClick={() => void tags.scan()}
                  >
                    Scan tag (USB)
                  </button>
                ))}
            </div>
          )}
          <MyFilamentsPicker
            entries={store.myFilaments}
            loaded={filaments}
            disabled={td1.scanning || tags.scanning || full}
            onAdd={(entry) => void addMyFilament(store, entry)}
            onHelp={() => onHelp('myfilaments')}
          />
          <FilamentLibraryPicker
            disabled={td1.scanning || tags.scanning || full}
            addedIds={filaments.map((f) => f.libraryId)}
            onAdd={(filament) => void addLibraryFilament(store, filament)}
            onStatus={(message) => store.setStatus(message)}
          />
          <p className="hint">
            New filaments are added to Filaments and the previews above redo with them.
          </p>
        </div>
      )}
    </div>
  )
}
