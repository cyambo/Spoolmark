import { useEffect, useMemo, useRef, useState } from 'react'
import type * as THREE from 'three'
import { bedPlacement } from '../../lib/modelScale'
import type { AppStore } from '../../hooks/useAppStore'
import { NOZZLE_OPTIONS_MM } from '../../lib/printCheck'
import {
  findPrinter,
  presetNozzle,
  printerOverflow,
  printerPresetName,
  printersByBrand,
  printerSlicer,
  shownPrinterSlicer,
  type PrinterProfile,
} from '../../lib/printerProfiles'
import { CUSTOM_SETUP, MAX_FILAMENTS, setupsFor } from '../../lib/printerSetups'
import { SLICER_NAMES, type SlicerTarget } from '../../types'
import { SLICERS, SLICER_NEEDS } from './slicers'
import type { PrinterDialogId } from './PrinterDialogs'
import { useHiddenSlicers } from '../../hooks/usePreferences'
import { setSlicerShown } from '../../lib/preferences'
import { CustomPrinters } from './CustomPrinters'
import { KEEP_LABEL, PrinterPicker } from './PrinterPicker'
import { SavedPrinters } from './SavedPrinters'
import { ConfirmDialog, NumInput, Panel, type OpenHelp } from './ui'
import { MAX_LAYER_HEIGHT_MM, MIN_LAYER_HEIGHT_MM } from '../../lib/mixLayers'
import { onDialogClosed } from '../onDialogClosed'

/**
 * The printer as it is set: printer, filament setup, slicer, nozzle and layer
 * height. Clicking one opens just that setting; Printer settings… in the
 * Printer menu has them all.
 */
export function PrinterPanel({
  store,
  onOpen,
  onHelp,
}: {
  store: AppStore
  onOpen: (dialog: PrinterDialogId) => void
  onHelp: OpenHelp
}) {
  const setup =
    store.printer &&
    (setupsFor(store.printer).find((s) => s.id === store.filamentSetupId)?.label ??
      `Custom (${store.filamentCapacity} filaments)`)
  const rows: [string, string, PrinterDialogId][] = [
    ['Printer', store.printer?.label ?? KEEP_LABEL, 'model'],
    ...(setup ? [['Filament setup', setup, 'setup'] as [string, string, PrinterDialogId]] : []),
    ['Slicer', SLICER_NAMES[store.slicerTarget], 'slicer'],
    ['Nozzle', `${store.nozzleMm} mm`, 'nozzle'],
    ['Layer height', `${Math.round(store.layerHeightMm * 100) / 100} mm`, 'layer'],
  ]
  return (
    <Panel title="Printer" help="printer" onHelp={onHelp}>
      <div className="printer-summary">
        {rows.map(([name, value, dialog]) => (
          <button
            key={name}
            type="button"
            className="printer-summary-row"
            aria-haspopup="dialog"
            title={`Change the ${name.toLowerCase()}`}
            onClick={() => onOpen(dialog)}
          >
            <span className="printer-summary-name">{name}</span>
            <span className="printer-summary-value">{value}</span>
          </button>
        ))}
      </div>
    </Panel>
  )
}

/** Every printer setting: in the Printer settings window and the first-visit setup. */
export function PrinterSettings({
  store,
  geometry,
  idPrefix = '',
  showSaved = true,
}: {
  store: AppStore
  geometry: THREE.BufferGeometry | null
  /** Keeps field ids unique while the setup shows a second copy. */
  idPrefix?: string
  /** Saved printers; the first-visit setup leaves them out, as there are none yet. */
  showSaved?: boolean
}) {
  return (
    <>
      {showSaved && <SavedPrinters store={store} />}
      <PrinterModelField store={store} geometry={geometry} idPrefix={idPrefix} />
      <SlicerChips store={store} />
      <FilamentSetupField store={store} idPrefix={idPrefix} />
      {store.printer && (
        <p className="hint">
          {store.printer.custom
            ? `Centers the model on the ${store.printer.bed[0]} × ${store.printer.bed[1]} mm bed and keeps the slicer's printer: pick your own preset there.`
            : store.slicerTarget === 'prusa'
            ? `Centers the model on the ${store.printer.label} bed. Pick the printer in PrusaSlicer.`
            : `Opens with ${printerPresetName(store.printer, store.nozzleMm)} selected${
                presetNozzle(store.printer, store.nozzleMm) !== store.nozzleMm
                  ? ` (no ${store.nozzleMm} mm preset)`
                  : ''
              }.`}
        </p>
      )}
      <CustomPrinters store={store} />
      <NozzleChips store={store} />
      <LayerHeightFields store={store} />
    </>
  )
}

/**
 * The Printer menu field, with the questions picking a printer can raise: its
 * maker's slicer is hidden, or the model doesn't fit it.
 */
export function PrinterModelField({
  store,
  geometry,
  idPrefix = '',
}: {
  store: AppStore
  geometry: THREE.BufferGeometry | null
  idPrefix?: string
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

  // The catalog doesn't change, so the picker's filtering can rely on one list.
  const allGroups = useMemo(() => printersByBrand('all'), [])

  const hidden = useHiddenSlicers()
  /** A printer whose maker's slicer is hidden in Preferences: ask before using it. */
  const [askSlicer, setAskSlicer] = useState<{
    id: string
    brand: string
    own: SlicerTarget
    fallback: SlicerTarget
  } | null>(null)

  const choosePrinter = (id: string) => {
    const own = printerSlicer(id, store.slicerTarget, store.customProfiles)
    if (own !== store.slicerTarget && hidden.includes(own)) {
      const fallback = shownPrinterSlicer(id, store.slicerTarget, store.customProfiles, hidden)
      const brand = findPrinter(id, own, store.customProfiles)?.brand ?? 'This'
      setAskSlicer({ id, brand, own, fallback })
      return
    }
    applyPrinter(id, own)
  }

  const applyPrinter = (id: string, slicer: SlicerTarget) => {
    store.setPrinterId(id, slicer)
    const p = findPrinter(id, slicer, store.customProfiles)
    if (!p || !geometry) return
    // As it prints: in its print orientation, at its current scale.
    const over = printerOverflow(p, bedPlacement(geometry, store.printUp, store.printSpin).size)
    if (over.length) setTooBig({ printer: p, over })
  }

  return (
    <>
      <label className="hint" htmlFor={`${idPrefix}export-printer`}>
        Printer
      </label>
      <PrinterPicker
        id={`${idPrefix}export-printer`}
        value={store.printerId}
        selected={store.printer}
        custom={store.customProfiles}
        groups={allGroups}
        onChange={choosePrinter}
      />
      <ConfirmDialog
        open={!!askSlicer}
        title={askSlicer ? `Turn on ${SLICER_NAMES[askSlicer.own]}?` : ''}
        confirmLabel={askSlicer ? `Turn on ${SLICER_NAMES[askSlicer.own]}` : ''}
        onConfirm={() => {
          if (!askSlicer) return
          setSlicerShown(askSlicer.own, true)
          setAskSlicer(null)
          applyPrinter(askSlicer.id, askSlicer.own)
        }}
        onCancel={() => setAskSlicer(null)}
        alternative={
          askSlicer && askSlicer.fallback !== askSlicer.own
            ? {
                label: `Use ${SLICER_NAMES[askSlicer.fallback]}`,
                onSelect: () => {
                  setAskSlicer(null)
                  applyPrinter(askSlicer.id, askSlicer.fallback)
                },
              }
            : undefined
        }
      >
        {askSlicer && (
          <p>
            {askSlicer.brand} printers open in {SLICER_NAMES[askSlicer.own]}, which is hidden in
            Preferences. Turn it on and use it for this printer
            {askSlicer.fallback !== askSlicer.own
              ? `, or use ${SLICER_NAMES[askSlicer.fallback]} instead`
              : ''}
            ?
          </p>
        )}
      </ConfirmDialog>
      <dialog
        ref={tooBigDialog}
        className="import-dialog"
        aria-labelledby="too-big-dialog-title"
        onClose={onDialogClosed(() => setTooBig(null))}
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
    </>
  )
}

/** Layer height and, where the slicer has it, Sub-layers. */
export function LayerHeightFields({ store }: { store: AppStore }) {
  return (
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
      {store.slicerTarget === 'prusa' ? (
        <p className="hint">Set it as in your slicer: the color change estimate in File › Export… counts layers.</p>
      ) : (
        <>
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
            Set these as in your slicer. Thinner layers{store.slicerTarget !== 'snapmaker' ? ' or Sub-layers' : ''} allow finer color mixes.
          </p>
        </>
      )}
    </>
  )
}

export function SlicerChips({ store }: { store: AppStore }) {
  const hidden = useHiddenSlicers()
  return (
    <>
      <p className="hint">Slicer the 3MF opens in</p>
      <div className="mode-row" role="group" aria-label="Slicer">
        {/* The slicer in use stays, even if hidden (an older project, a saved printer). */}
        {SLICERS.filter((s) => !hidden.includes(s.id) || s.id === store.slicerTarget).map((s) => (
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
      <p className="hint">Needs {SLICER_NEEDS[store.slicerTarget]} or newer.</p>
    </>
  )
}

/** How the chosen printer is fed (AMS, MMU3, …); nothing without a printer. */
export function FilamentSetupField({ store, idPrefix = '' }: { store: AppStore; idPrefix?: string }) {
  if (!store.printer) return null
  return (
    <>
      <label className="hint" htmlFor={`${idPrefix}printer-filament-setup`}>
        Filament setup
      </label>
      <select
        id={`${idPrefix}printer-filament-setup`}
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
  )
}

export function NozzleChips({ store }: { store: AppStore }) {
  return (
    <>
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
    </>
  )
}
