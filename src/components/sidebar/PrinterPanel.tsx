import { useEffect, useRef, useState } from 'react'
import type * as THREE from 'three'
import { bedPlacement } from '../../lib/modelScale'
import type { AppStore } from '../../hooks/useAppStore'
import { NOZZLE_OPTIONS_MM } from '../../lib/printCheck'
import {
  filterPrinterGroups,
  findPrinter,
  NO_PRINTER,
  presetNozzle,
  printerOverflow,
  printerMatches,
  printerPresetName,
  printersByBrand,
  printerSlicer,
  type PrinterProfile,
} from '../../lib/printerProfiles'
import { CUSTOM_SETUP, MAX_FILAMENTS, setupsFor } from '../../lib/printerSetups'
import type { SlicerTarget } from '../../types'
import { CustomPrinters } from './CustomPrinters'
import { SavedPrinters } from './SavedPrinters'
import { NumInput, Panel, type OpenHelp } from './ui'
import { MAX_LAYER_HEIGHT_MM, MIN_LAYER_HEIGHT_MM } from '../../lib/mixLayers'

const SLICERS: { id: SlicerTarget; label: string }[] = [
  { id: 'orca', label: 'Orca' },
  { id: 'bambu', label: 'Bambu' },
  { id: 'snapmaker', label: 'Snapmaker Orca' },
  { id: 'prusa', label: 'Prusa' },
]

/** Slicer, printer and nozzle: what the 3MF is set up for and what Print check measures against. */
export function PrinterPanel({
  store,
  geometry,
  onHelp,
}: {
  store: AppStore
  geometry: THREE.BufferGeometry | null
  onHelp: OpenHelp
}) {
  /** Printer just picked that the model doesn't fit; shown as a warning only. */
  const [tooBig, setTooBig] = useState<{
    printer: PrinterProfile
    over: ReturnType<typeof printerOverflow>
  } | null>(null)
  const tooBigDialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = tooBigDialog.current
    if (!d) return
    if (tooBig && !d.open) d.showModal()
    else if (!tooBig && d.open) d.close()
  }, [tooBig])

  /** Search typed above the Printer menu; it narrows the menu to matching printers. */
  const [printerQuery, setPrinterQuery] = useState('')
  const shownGroups = filterPrinterGroups(printersByBrand('all'), printerQuery)
  const shownCustom = store.customProfiles.filter((p) => printerMatches(p, printerQuery))
  const shownCount =
    shownCustom.length + shownGroups.reduce((n, g) => n + g.printers.length, 0)
  // The picked printer stays in the menu while a search hides it, so the menu
  // still shows what is picked rather than falling back to the first option.
  const pickedHidden =
    !!store.printer &&
    !shownCustom.some((p) => p.id === store.printer!.id) &&
    !shownGroups.some((g) => g.printers.some((p) => p.id === store.printer!.id))

  const choosePrinter = (id: string) => {
    store.setPrinterId(id)
    const slicer = printerSlicer(id, store.slicerTarget, store.customProfiles)
    const p = findPrinter(id, slicer, store.customProfiles)
    if (!p || !geometry) return
    // As it prints: in its print orientation, at its current scale.
    const over = printerOverflow(p, bedPlacement(geometry, store.printUp).size)
    if (over.length) setTooBig({ printer: p, over })
  }

  return (
    <Panel title="Printer" help="printer" onHelp={onHelp}>
      <SavedPrinters store={store} />
      <label className="hint" htmlFor="export-printer">
        Printer
      </label>
      <input
        type="search"
        className="printer-search"
        placeholder="Search printers"
        aria-label="Search printers"
        value={printerQuery}
        onChange={(e) => setPrinterQuery(e.target.value)}
      />
      <select
        id="export-printer"
        className="select-input"
        value={store.printerId}
        onChange={(e) => choosePrinter(e.target.value)}
      >
        <option value={NO_PRINTER}>Keep the slicer's printer</option>
        {pickedHidden && store.printer ? (
          <option value={store.printer.id}>{store.printer.label}</option>
        ) : null}
        {shownCustom.length ? (
          <optgroup label="Custom">
            {shownCustom.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </optgroup>
        ) : null}
        {shownGroups.map((g) => (
          <optgroup key={g.brand} label={g.brand}>
            {g.printers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {printerQuery.trim() && (
        <p className="hint" aria-live="polite">
          {shownCount
            ? `${shownCount} ${shownCount === 1 ? 'printer matches' : 'printers match'} “${printerQuery.trim()}”.`
            : `No printer matches “${printerQuery.trim()}”.`}
        </p>
      )}
      <p className="hint">Slicer (the 3MF opens as a project there; picking a printer picks its maker's, else Orca)</p>
      <div className="mode-row" role="group" aria-label="Slicer">
        {SLICERS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`chip ${store.slicerTarget === s.id ? 'on' : ''}`}
            aria-pressed={store.slicerTarget === s.id}
            onClick={() => store.setSlicerTarget(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>
      {store.printer && (
        <>
          <label className="hint" htmlFor="printer-filament-setup">
            Filament setup
          </label>
          <select
            id="printer-filament-setup"
            className="select-input"
            value={store.filamentSetupId}
            onChange={(e) => store.setFilamentSetupId(e.target.value)}
          >
            {setupsFor(store.printer).map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
            <option value={CUSTOM_SETUP}>Custom (2–{MAX_FILAMENTS} filaments)</option>
          </select>
        </>
      )}
      {store.printer && (
        <p className="hint">
          {store.printer.custom
            ? `Centres the model on the ${store.printer.bed[0]} × ${store.printer.bed[1]} mm bed and keeps the slicer's printer: pick your own preset there.`
            : store.slicerTarget === 'prusa'
            ? `Centres the model on the ${store.printer.label} bed. Pick the printer in PrusaSlicer.`
            : `Opens with ${printerPresetName(store.printer, store.nozzleMm)} selected${
                presetNozzle(store.printer, store.nozzleMm) !== store.nozzleMm
                  ? ` (no ${store.nozzleMm} mm preset)`
                  : ''
              }.`}
        </p>
      )}
      {store.printer && (
        <label className="inline-label">
          <input
            type="checkbox"
            checked={store.showBed}
            onChange={(e) => store.setShowBed(e.target.checked)}
          />
          Show bed in the 3D view
        </label>
      )}
      <CustomPrinters store={store} />
      <p className="hint">Nozzle</p>
      <div className="mode-row" role="group" aria-label="Nozzle">
        {NOZZLE_OPTIONS_MM.map((mm) => (
          <button
            key={mm}
            type="button"
            className={`chip ${store.nozzleMm === mm ? 'on' : ''}`}
            aria-pressed={store.nozzleMm === mm}
            onClick={() => store.setNozzleMm(mm)}
          >
            {mm} mm
          </button>
        ))}
      </div>
      <p className="hint">
        Print check measures against the nozzle, and new stickers print one colour cell per nozzle
        line (Detail).
      </p>
      {store.slicerTarget !== 'prusa' && (
        <>
          <label className="inline-label layer-height">
            Layer height (mm)
            <NumInput
              label="Layer height (mm)"
              value={store.layerHeightMm}
              min={MIN_LAYER_HEIGHT_MM}
              max={MAX_LAYER_HEIGHT_MM}
              step={0.02}
              onChange={store.setLayerHeightMm}
            />
          </label>
          {store.slicerTarget !== 'snapmaker' && (
            <label className="inline-label layer-check">
              <input
                type="checkbox"
                checked={store.mixSublayers}
                onChange={(e) => store.setMixSublayers(e.target.checked)}
              />
              Sub-layers (Orca's Mixed color sublayer)
            </label>
          )}
          <p className="hint">
            Set these as in your slicer. A mix gives each filament a share of the layers, so a thin
            sticker on a flat top only has room for coarse mixes (at 0.2 mm, a 0.4 mm sticker gets
            pure filaments and 50/50). Colours are matched to what each spot can print; walls,
            thicker stickers{store.slicerTarget !== 'snapmaker' ? ' or Sub-layers' : ''} allow finer mixes.
          </p>
        </>
      )}

      <dialog
        ref={tooBigDialog}
        className="import-dialog"
        aria-labelledby="too-big-dialog-title"
        onClose={() => setTooBig(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) setTooBig(null)
        }}
      >
        {tooBig ? (
          <form method="dialog" className="import-dialog-body">
            <h2 id="too-big-dialog-title">Model too big</h2>
            <p>The model is bigger than the {tooBig.printer.label} can print:</p>
            <dl className="import-dialog-stats too-big-stats">
              {tooBig.over.map((o) => (
                <div key={o.axis}>
                  <dt>{o.axis[0].toUpperCase() + o.axis.slice(1)}</dt>
                  <dd>
                    {o.model.toFixed(1)} mm (max {o.max} mm)
                  </dd>
                </div>
              ))}
            </dl>
            <p className="meta">
              Scale it down under Model › Size, or export it as it is.
            </p>
            <button type="submit" className="btn primary wide" autoFocus>
              OK
            </button>
          </form>
        ) : null}
      </dialog>
    </Panel>
  )
}
