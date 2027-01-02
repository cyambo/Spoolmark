import { useState } from 'react'
import * as THREE from 'three'
import type { AppStore } from '../../hooks/useAppStore'
import { buildDirectionForStore, stickersWithPrintIssues } from '../../hooks/useStickerCheck'
import { exportBaseName } from '../../lib/exportName'
import { modelBaseName } from '../../lib/loadModelGeometry'
import { printerPresetName } from '../../lib/printerProfiles'
import { mixPrintKey } from '../../lib/mixLayers'
import { modelUpAxis } from '../../lib/stickerFrame'
import { SLICER_NAMES, type Filament, type SlicerTarget } from '../../types'
import { useHiddenSlicers } from '../../hooks/usePreferences'
import { useFilamentChanges } from '../../hooks/useFilamentChanges'
import { clampChangeSeconds, formatDuration, MAX_CHANGE_SECONDS, MIN_CHANGE_SECONDS } from '../../lib/filamentChanges'
import { SLICERS, SLICER_NEEDS } from './slicers'
import { NumInput } from './ui'

const SLICER_SHORT = { orca: 'Orca', bambu: 'Bambu', snapmaker: 'Snapmaker Orca', prusa: 'Prusa' } as const

/** The color change estimate and the downloads, shown by File › Export…. */
export function ExportActions({
  store,
  geometry,
  objectFilament,
  fileName,
  setFileName,
  onExported,
  exporting,
  setExporting,
}: {
  store: AppStore
  geometry: THREE.BufferGeometry | null
  objectFilament: Filament | null
  /** The typed download name, or null for the one made from the model's. */
  fileName: string | null
  setFileName: (name: string) => void
  exporting: boolean
  onExported: (message: string) => void
  setExporting: (exporting: boolean) => void
}) {
  // GLB export turns the model to glTF's +Y up from the file's own up axis.
  const modelUp = modelUpAxis(store.modelKind)[2] === 1 ? 'z' : 'y'
  // The slicer to export for: the project's until another is picked here.
  // Picking one changes only this window's downloads, never the project.
  const [picked, setPicked] = useState<SlicerTarget | null>(null)
  const slicer = picked ?? store.slicerTarget
  const hidden = useHiddenSlicers()
  const printer = slicer === store.slicerTarget ? store.printer : store.printerFor(slicer)
  const build = buildDirectionForStore({ ...store, slicerTarget: slicer })
  // The preview follows the project's slicer, whose layer limit may differ.
  const colorsDiffer = mixPrintKey(build.print) !== mixPrintKey(buildDirectionForStore(store).print)
  const changes = useFilamentChanges({
    stickers: store.stickers,
    geometry,
    filaments: store.filaments,
    objectFilament,
    layerHeightMm: store.layerHeightMm,
    build,
    paint: store.paint,
  })

  const defaultName = `${modelBaseName(store.modelName, 'model')}-stickers`
  const downloadName = exportBaseName(fileName ?? '', defaultName)

  /** " · …" note naming stickers the print check flags, or "". */
  const printIssueNote = async (g: THREE.BufferGeometry) => {
    const names = await stickersWithPrintIssues({
      stickers: store.stickers,
      geometry: g,
      filaments: store.filaments,
      objectFilament,
      nozzleMm: store.nozzleMm,
      build,
    })
    if (!names.length) return ''
    const list =
      names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} +${names.length - 3}`
    return ` · print check: detail too small for a ${store.nozzleMm} mm nozzle in ${list}`
  }

  const doExport = async (meshes?: 'stl' | 'obj') => {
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
      const slicerLabel = SLICER_NAMES[slicer]
      store.setStatus(meshes ? `Building ${meshes.toUpperCase()} parts…` : `Building 3MF for ${slicerLabel}…`)
      // The exporters (and Manifold's loader) load on first use, not with the page.
      const { exportPrintable3mf } = await import('../../lib/export3mf')
      const result = await exportPrintable3mf({
        baseGeometry: geometry,
        baseName: `${baseName}_base`,
        stickers: store.stickers,
        filaments: store.filaments,
        objectFilamentId: store.baseFilamentId,
        paint: store.paint,
        slicer,
        printer,
        nozzleMm: store.nozzleMm,
        printUp: store.printUp,
        printSpin: store.printSpin,
        layerHeightMm: store.layerHeightMm,
        mixSublayers: store.mixSublayers,
        filename: `${downloadName}.3mf`,
        meshes,
      })
      if (meshes) {
        const done = `${meshes.toUpperCase()} parts downloaded — one solid per color${
          store.paint.length ? ' · paint on the model is only in the 3MF and GLB' : ''
        }${await printIssueNote(geometry)}`
        store.setStatus(done)
        onExported(done)
        return
      }
      const warn =
        slicer === 'prusa'
          ? result.slotCount > 5
            ? ` · note: ${result.slotCount} solid slots (MMU often has 5; XL has 5 tools)`
            : ' · open as project'
          : result.overSlotLimit
            ? ` · note: ${result.slotCount} slots (more than ${slicerLabel} takes)`
            : ''
      const objName = objectFilament?.name ?? `slot ${result.objectFilamentIndex + 1}`
      const mixLabel =
        slicer === 'prusa' ? `${result.mixCount} solid mix slots` : `${result.mixCount} mixes`
      const meshWarn = result.baseNotWatertight
        ? ` · model isn't watertight, exported as-is (${slicerLabel} will repair it on import)`
        : ''
      const printerNote = printer
        ? printer.custom || slicer === 'prusa'
          ? ` · centered on a ${printer.label} bed`
          : ` · printer ${printerPresetName(printer, store.nozzleMm)}`
        : ''
      const message = `3MF for ${slicerLabel}${printerNote} — object ${objName} · ${result.slotCount} slots (${mixLabel})${warn}${meshWarn}${await printIssueNote(geometry)}`
      store.setStatus(message)
      onExported(message)
    } catch (err) {
      store.setStatus(err instanceof Error ? err.message : 'Export failed')
    } finally {
      setExporting(false)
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
        paint: store.paint,
        filaments: store.filaments,
        filename: `${downloadName}.glb`,
      })
      const message =
        'Full-color GLB downloaded — textured stickers, model in the object filament color' +
        (glb.baseNotWatertight ? " · model isn't watertight, exported as-is" : '')
      store.setStatus(message)
      onExported(message)
    } catch (err) {
      store.setStatus(err instanceof Error ? err.message : 'GLB export failed')
    } finally {
      setExporting(false)
    }
  }

  return (
    <>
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
      <label className="save-name-field">
        File name
        <input
          type="text"
          value={fileName ?? defaultName}
          placeholder={defaultName}
          spellCheck={false}
          disabled={exporting}
          onChange={(e) => setFileName(e.target.value)}
        />
      </label>
      <p className="hint">
        Saved as <strong>{downloadName}.3mf</strong> or <strong>.glb</strong>
      </p>
      <p className="hint">Slicer for this export</p>
      <div className="mode-row" role="group" aria-label="Export slicer">
        {SLICERS.filter((s) => !hidden.includes(s.id) || s.id === store.slicerTarget).map((s) => (
          <button
            key={s.id}
            type="button"
            className={`chip ${slicer === s.id ? 'on' : ''}`}
            aria-pressed={slicer === s.id}
            disabled={exporting}
            onClick={() => setPicked(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="btn primary wide"
        disabled={!store.modelUrl || exporting}
        onClick={() => void doExport()}
      >
        {exporting ? 'Exporting…' : `Download 3MF for ${SLICER_SHORT[slicer]}`}
      </button>
      <p className="hint">
        {slicer === 'prusa'
          ? 'PrusaSlicer project: each mix is a solid MMU/XL extruder slot (recipe color). Open as project; load parts as separate objects if prompted.'
          : slicer === 'snapmaker'
            ? 'Snapmaker Orca project: your filaments, with each mix as one of its mixed filaments.'
            : '3MF with physical filaments plus mixed-filament slots (Orca/Bambu bbs format).'}{' '}
        Needs {SLICER_NEEDS[slicer]} or newer.{' '}
        Picking a slicer here doesn’t change the project.
        {colorsDiffer
          ? ` Its mixes can differ from the preview, which follows ${SLICER_NAMES[store.slicerTarget]}.`
          : ''}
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
      <div className="mode-row">
        {(['stl', 'obj'] as const).map((format) => (
          <button
            key={format}
            type="button"
            className="btn ghost"
            disabled={!store.modelUrl || exporting}
            onClick={() => void doExport(format)}
          >
            Download {format.toUpperCase()} parts
          </button>
        ))}
      </div>
      <p className="hint">
        A zip with one solid per color, for tools that don't read 3MF. Load them together as parts
        of one object. The STL files carry no color; the OBJ has them.
      </p>
    </>
  )
}
