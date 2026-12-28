import { useState } from 'react'
import * as THREE from 'three'
import type { AppStore } from '../../hooks/useAppStore'
import {
  buildDirectionForStore,
  stickerFaceSamples,
  stickersWithPrintIssues,
} from '../../hooks/useStickerCheck'
import { autoOrient, describeUp, type Vec3 } from '../../lib/printOrientation'
import { planCalibration } from '../../lib/calibrationPlan'
import { downloadBlob } from '../../lib/download'
import { modelBaseName } from '../../lib/loadModelGeometry'
import { printerPresetName } from '../../lib/printerProfiles'
import { modelUpAxis } from '../../lib/stickerFrame'
import { SLICER_NAMES, type Filament } from '../../types'
import { useFilamentChanges } from '../../hooks/useFilamentChanges'
import { clampChangeSeconds, formatDuration, MAX_CHANGE_SECONDS, MIN_CHANGE_SECONDS } from '../../lib/printTime'
import { NumInput, Panel, type OpenHelp } from './ui'

const SLICER_SHORT = { orca: 'Orca', bambu: 'Bambu', snapmaker: 'Snapmaker Orca', prusa: 'Prusa' } as const

export function ExportPanel({
  store,
  geometry,
  objectFilament,
  onHelp,
}: {
  store: AppStore
  geometry: THREE.BufferGeometry | null
  objectFilament: Filament | null
  onHelp: OpenHelp
}) {
  const [exporting, setExporting] = useState(false)
  const [orienting, setOrienting] = useState(false)
  // GLB export turns the model to glTF's +Y up from the file's own up axis.
  const modelUp = modelUpAxis(store.modelKind)[2] === 1 ? 'z' : 'y'
  const changes = useFilamentChanges({
    stickers: store.stickers,
    geometry,
    filaments: store.filaments,
    objectFilament,
    layerHeightMm: store.layerHeightMm,
    build: buildDirectionForStore(store),
  })

  const calibration = planCalibration(store.filaments, objectFilament, store.slicerTarget, store.layerHeightMm)

  const doExportCalibration = async () => {
    if (store.slicerTarget === 'prusa') return
    setExporting(true)
    try {
      const { buildCalibrationZip } = await import('../../lib/calibrationPrint')
      const { bytes, plates } = buildCalibrationZip({
        filaments: store.filaments,
        objectFilament,
        slicer: store.slicerTarget,
        layerHeightMm: store.layerHeightMm,
        printer: store.printer,
        nozzleMm: store.nozzleMm,
      })
      downloadBlob(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), 'spoolmark-calibration.zip')
      store.setStatus(
        `Calibration print downloaded: ${plates} ${plates === 1 ? 'plate' : 'plates'} and a chart of the expected colors`,
      )
    } catch (err) {
      store.setStatus(err instanceof Error ? err.message : 'Calibration export failed')
    } finally {
      setExporting(false)
    }
  }

  /** " · …" note naming stickers the print check flags, or "". */
  const printIssueNote = async (g: THREE.BufferGeometry) => {
    const names = await stickersWithPrintIssues({
      stickers: store.stickers,
      geometry: g,
      filaments: store.filaments,
      objectFilament,
      nozzleMm: store.nozzleMm,
      build: buildDirectionForStore(store),
    })
    if (!names.length) return ''
    const list =
      names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} +${names.length - 3}`
    return ` · print check: detail too small for a ${store.nozzleMm} mm nozzle in ${list}`
  }

  const doExport = async () => {
    if (!geometry) {
      store.setStatus('Load a model first')
      return
    }
    setExporting(true)
    const baseName = modelBaseName(store.modelName, 'model')
    try {
      if (store.filaments.length === 0) {
        store.setStatus('Add at least one filament')
        return
      }
      const slicerLabel = SLICER_NAMES[store.slicerTarget]
      store.setStatus(`Building 3MF for ${slicerLabel}…`)
      // The exporters (and Manifold's loader) load on first use, not with the page.
      const { exportPrintable3mf } = await import('../../lib/export3mf')
      const result = await exportPrintable3mf({
        baseGeometry: geometry,
        baseName: `${baseName}_base`,
        stickers: store.stickers,
        filaments: store.filaments,
        objectFilamentId: store.baseFilamentId,
        slicer: store.slicerTarget,
        printer: store.printer,
        nozzleMm: store.nozzleMm,
        printUp: store.printUp,
        layerHeightMm: store.layerHeightMm,
        mixSublayers: store.mixSublayers,
        filename: `${baseName}-stickers.3mf`,
      })
      const warn =
        store.slicerTarget === 'prusa'
          ? result.slotCount > 5
            ? ` · note: ${result.slotCount} solid slots (MMU often has 5; XL has 5 tools)`
            : ' · open as project'
          : result.overSlotLimit
            ? ` · note: ${result.slotCount} slots (more than ${slicerLabel} takes)`
            : ''
      const objName = objectFilament?.name ?? `slot ${result.objectFilamentIndex + 1}`
      const mixLabel =
        store.slicerTarget === 'prusa' ? `${result.mixCount} solid mix slots` : `${result.mixCount} mixes`
      const meshWarn = result.baseNotWatertight
        ? ` · model isn't watertight, exported as-is (${slicerLabel} will repair it on import)`
        : ''
      const printerNote = store.printer
        ? store.printer.custom || store.slicerTarget === 'prusa'
          ? ` · centered on a ${store.printer.label} bed`
          : ` · printer ${printerPresetName(store.printer, store.nozzleMm)}`
        : ''
      store.setStatus(
        `3MF for ${slicerLabel}${printerNote} — object ${objName} · ${result.slotCount} slots (${mixLabel})${warn}${meshWarn}${await printIssueNote(geometry)}`,
      )
    } catch (err) {
      store.setStatus(err instanceof Error ? err.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  /** Turn the print so the stickers print best (mixes facing up, nothing facing down). */
  const doAutoOrient = async () => {
    if (!geometry) return
    setOrienting(true)
    try {
      store.setStatus('Finding the best way up for the stickers…')
      const samples = await stickerFaceSamples({
        stickers: store.stickers,
        geometry,
        filaments: store.filaments,
        objectFilament,
        layeredMixes: store.slicerTarget !== 'prusa',
      })
      const result = autoOrient({
        geometry,
        samples,
        stickerNormals: store.stickers.map((s) => s.normal as Vec3),
        current: store.printUp,
      })
      const pct = (x: number) => `${Math.round(x * 100)}%`
      const bed = result.smallBedContact
        ? ' · little of the model touches the bed this way: it may need supports, a brim or a raft'
        : ''
      if (result.unchanged) {
        store.setStatus(`Auto orient: the current way up already suits the stickers best${bed}`)
        return
      }
      const isFile = Math.abs(result.up[2] - 1) < 1e-6
      store.setPrintUp(isFile ? null : result.up)
      const down = result.downShare > 0 ? ` · ${pct(result.downShare)} faces down` : ''
      store.setStatus(
        `Auto orient: ${describeUp(result.up)} now faces up · ${pct(result.mixedUpShare)} of mixed colors face up${down}${bed} — check strength and supports in the slicer`,
      )
    } catch (err) {
      store.setStatus(err instanceof Error ? err.message : 'Auto orient failed')
    } finally {
      setOrienting(false)
    }
  }

  /** Full-color textured GLB: the image's own colors, for full-color printers and renders. */
  const doExportGlb = async () => {
    if (!geometry) {
      store.setStatus('Load a model first')
      return
    }
    setExporting(true)
    try {
      store.setStatus('Building full-color GLB…')
      const baseName = modelBaseName(store.modelName, 'model')
      const { exportPrintableGlb } = await import('../../lib/exportGlb')
      const glb = await exportPrintableGlb({
        baseGeometry: geometry,
        baseColor: objectFilament?.color ?? '#D8D2C8',
        baseName: `${baseName}_base`,
        stickers: store.stickers,
        modelUp,
        filename: `${baseName}-stickers.glb`,
      })
      store.setStatus(
        'Full-color GLB downloaded — textured stickers, model in the object filament color' +
          (glb.baseNotWatertight ? " · model isn't watertight, exported as-is" : ''),
      )
    } catch (err) {
      store.setStatus(err instanceof Error ? err.message : 'GLB export failed')
    } finally {
      setExporting(false)
    }
  }

  return (
    <Panel title="Export" help="export" onHelp={onHelp} className="export">
      <p className="hint">Print orientation</p>
      <div className="mode-row" role="group" aria-label="Print orientation">
        <button
          type="button"
          className="btn ghost"
          disabled={!geometry || !store.stickers.length || orienting || exporting}
          onClick={doAutoOrient}
        >
          {orienting ? 'Orienting…' : 'Auto orient'}
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={!geometry}
          onClick={() => store.setPrintUp(store.printUp)}
        >
          Show on bed
        </button>
        {store.printUp && (
          <button type="button" className="btn ghost" onClick={() => store.setPrintUp(null)}>
            Use file orientation
          </button>
        )}
      </div>
      <div className="mode-row" role="group" aria-label="Choose the way up">
        <button
          type="button"
          className="btn ghost"
          disabled={!geometry}
          onClick={() => (store.facePick ? store.cancelFacePick() : store.beginFacePick())}
        >
          {store.facePick ? 'Cancel picking' : 'Place face on bed…'}
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={!geometry || !store.selectedSticker}
          onClick={() => store.selectedSticker && store.turnStickerUp(store.selectedSticker.id)}
          title="Turn the print so the selected sticker faces up"
        >
          Sticker up
        </button>
      </div>
      {store.facePick && (
        <p className="hint" role="status">
          Click the face of the model that goes on the bed. Esc cancels.
        </p>
      )}
      <p className="hint">
        {store.printUp
          ? `The 3MF is turned so ${describeUp(store.printUp)} faces up.`
          : 'The 3MF prints the way up the file is (its +Z up).'}{' '}
        Auto orient turns it so the stickers print best: mixed colors facing up, nothing facing
        down.
      </p>
      {store.printUp && (
        <p className="hint warn" role="note">
          Turned for the stickers only. It may not be the best way up for strength, supports or bed
          adhesion: check it in the slicer before printing.
        </p>
      )}
      {geometry && (
        <div className="change-estimate" data-testid="change-estimate">
          <p className="hint">Color changes</p>
          <p className="change-estimate-value" aria-live="polite">
            {!changes
              ? 'Estimating…'
              : changes.changes === 0
                ? 'None: every layer prints one filament.'
                : `About ${changes.changes} ${changes.changes === 1 ? 'change' : 'changes'} · ${formatDuration(changes.changes * store.changeSeconds)}`}
          </p>
          <label className="inline-label change-seconds">
            Seconds per change
            <NumInput
              label="Seconds per change"
              value={store.changeSeconds}
              min={MIN_CHANGE_SECONDS}
              max={MAX_CHANGE_SECONDS}
              step={5}
              onChange={(v) => store.setChangeSeconds(clampChangeSeconds(v))}
            />
            {store.changeSecondsCustom && (
              <button type="button" className="btn ghost" onClick={() => store.setChangeSeconds(null)}>
                Reset
              </button>
            )}
          </label>
          <p className="hint">
            {changes && changes.multiFilamentLayers > 0
              ? `${changes.multiFilamentLayers} of ${changes.layers} layers print more than one filament (at ${store.layerHeightMm} mm). `
              : ''}
            Only the time spent swapping filament: your slicer shows the full print time.
          </p>
        </div>
      )}
      <button
        type="button"
        className="btn primary wide"
        disabled={!store.modelUrl || exporting}
        onClick={doExport}
      >
        {exporting ? 'Exporting…' : `Download 3MF for ${SLICER_SHORT[store.slicerTarget]}`}
      </button>
      <p className="hint">
        {store.slicerTarget === 'prusa'
          ? 'PrusaSlicer project: each mix is a solid MMU/XL extruder slot (recipe color). Open as project; load parts as separate objects if prompted.'
          : store.slicerTarget === 'snapmaker'
            ? 'Snapmaker Orca project: your filaments, with each mix as one of its mixed filaments.'
            : '3MF with physical filaments plus mixed-filament slots (Orca/Bambu bbs format).'}{' '}
        Change the slicer under Printer.
      </p>
      <button
        type="button"
        className="btn ghost wide"
        disabled={!store.modelUrl || exporting}
        onClick={doExportGlb}
      >
        Download full-color GLB
      </button>
      <p className="hint">
        Textured GLB that keeps each image's own colors, not filament mixes — for full-color
        printers, print services and renders. Flush stickers aren't cut into the model.
      </p>
      <button
        type="button"
        className="btn ghost wide"
        disabled={'unavailable' in calibration || exporting}
        onClick={doExportCalibration}
      >
        Download calibration print
      </button>
      <p className="hint">
        {'unavailable' in calibration
          ? calibration.unavailable
          : `Numbered squares of your filaments and their mixes, ${calibration.plates.length} ${calibration.plates.length === 1 ? 'plate' : 'plates'}, with a chart of the colors to expect.`}
      </p>
    </Panel>
  )
}
