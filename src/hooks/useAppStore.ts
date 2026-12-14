import { useCallback, useMemo, useState } from 'react'
import { defaultFilaments, resizeFilaments } from '../lib/appSettings'
import { backfillLibraryTd, loadFilamentColorsCatalog, needsLibraryTd } from '../lib/filamentColors'
import {
  detectModelKind,
  isSupportedModelFile,
  legacyNormalizedFrame,
  loadModelGeometry,
  type ModelKind,
} from '../lib/loadModelGeometry'
import {
  convertLegacyStickers,
  dataUrlToObjectUrl,
  fileToDataUrl,
  parseProject,
  PROJECT_VERSION,
  type SpoolmarkProject,
} from '../lib/projectFile'
import { cloneStickers } from '../lib/stickerDefaults'
import { dropSingletonGroups } from '../lib/stickerGroups'
import { usePlacement } from './usePlacement'
import { usePrinterSettings } from './usePrinterSettings'
import { useStickerEdits } from './useStickerEdits'
import { useStickerHistory } from './useStickerHistory'

export type { StampGrouping } from '../lib/appSettings'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * All app state, in one object for the components. Built from:
 * - useStickerHistory: the stickers and undo / redo
 * - usePrinterSettings: slicer, printer, nozzle and filaments (saved between visits)
 * - usePlacement: placing, stamping and moving stickers
 * - useStickerEdits: changing stickers that are already placed
 * This file adds the model, the selection, the status line and projects.
 */
export function useAppStore() {
  const [modelUrl, setModelUrl] = useState<string | null>(null)
  const [modelName, setModelName] = useState<string | null>(null)
  const [modelKind, setModelKind] = useState<ModelKind | null>(null)
  const [modelDataUrl, setModelDataUrl] = useState<string | null>(null)
  const [selectedStickerId, setSelectedStickerId] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [viewResetToken, setViewResetToken] = useState(0)

  const history = useStickerHistory()
  const { stickers, stickersRef, commitStickers, resetStickers, syncHistoryFlags, step } = history
  const settings = usePrinterSettings(commitStickers, setStatus)
  const placement = usePlacement({
    stickers,
    stickersRef,
    commitStickers,
    setSelectedStickerId,
    setStatus,
    filamentCount: settings.filaments.length,
    nozzleMm: settings.nozzleMm,
  })
  const { clearPlacement, dropStalePlacement, resetPlacement } = placement
  const edits = useStickerEdits({
    stickersRef,
    commitStickers,
    selectedStickerId,
    setSelectedStickerId,
    setStatus,
    stopMoving: placement.stopMoving,
    clearPlacement,
  })

  const selectedSticker = useMemo(
    () => stickers.find((s) => s.id === selectedStickerId) ?? null,
    [stickers, selectedStickerId],
  )

  const stepHistory = useCallback(
    (direction: 'undo' | 'redo') => {
      const restored = step(direction)
      if (!restored) return
      setSelectedStickerId((cur) => (cur && restored.some((s) => s.id === cur) ? cur : null))
      dropStalePlacement(restored)
      setStatus(direction === 'undo' ? 'Undo' : 'Redo')
    },
    [step, dropStalePlacement],
  )
  const undo = useCallback(() => stepHistory('undo'), [stepHistory])
  const redo = useCallback(() => stepHistory('redo'), [stepHistory])

  const loadModel = useCallback(
    async (file: File) => {
      if (!isSupportedModelFile(file)) {
        setStatus('Please choose an .stl, .obj or .3mf file')
        return
      }
      const kind = detectModelKind(file.name)!
      if (modelUrl) URL.revokeObjectURL(modelUrl)
      const url = URL.createObjectURL(file)
      let dataUrl: string | null = null
      try {
        dataUrl = await fileToDataUrl(file)
      } catch {
        dataUrl = null
      }
      // A project opened without its model keeps its stickers until the model
      // is uploaded ("re-upload model"): keep them for that first upload.
      // Swapping one loaded model for another starts over.
      const kept = modelUrl ? [] : stickersRef.current
      setModelUrl(url)
      setModelName(file.name)
      setModelKind(kind)
      setModelDataUrl(dataUrl)
      if (kept.length) {
        syncHistoryFlags()
      } else {
        resetStickers([])
        setSelectedStickerId(null)
      }
      resetPlacement()
      setViewResetToken((t) => t + 1)
      setStatus(
        kept.length
          ? `Loaded ${file.name} · kept ${plural(kept.length, 'sticker')} from the project`
          : `Loaded ${file.name}`,
      )
    },
    [modelUrl, stickersRef, resetPlacement, syncHistoryFlags, resetStickers],
  )

  /** @deprecated use loadModel — kept for existing call sites */
  const loadStl = useCallback((file: File) => void loadModel(file), [loadModel])

  const resetView = useCallback(() => {
    setViewResetToken((t) => t + 1)
    setStatus('View reset')
  }, [])

  const buildProject = useCallback(
    (): SpoolmarkProject => ({
      version: PROJECT_VERSION,
      slicerTarget: settings.slicerTarget,
      baseFilamentId: settings.baseFilamentId,
      filaments: settings.filaments,
      stickers: cloneStickers(stickers),
      modelName,
      modelDataUrl,
    }),
    [settings.slicerTarget, settings.baseFilamentId, settings.filaments, stickers, modelName, modelDataUrl],
  )

  const { restoreSettings } = settings
  const loadProject = useCallback(
    async (file: File) => {
      const project = parseProject(await file.text())

      let nextUrl: string | null = null
      let nextKind: ModelKind | null = null
      let loaded = project.stickers
      // Everything that can fail happens before the current model is touched:
      // a project that won't open leaves the open one as it was.
      try {
        if (project.modelDataUrl) {
          nextUrl = dataUrlToObjectUrl(project.modelDataUrl)
          nextKind = detectModelKind(project.modelName) ?? 'stl'
        }
        if (project.legacyNormalized && loaded.length > 0) {
          if (!nextUrl || !nextKind) {
            throw new Error('This older project has no embedded model, so its stickers cannot be placed')
          }
          const geometry = await loadModelGeometry(nextUrl, nextKind)
          loaded = convertLegacyStickers(loaded, legacyNormalizedFrame(geometry))
          geometry.dispose()
        }
      } catch (err) {
        if (nextUrl) URL.revokeObjectURL(nextUrl)
        throw err
      }

      // Library filaments saved before FilamentColors TD was imported: fill it
      // in from the bundled catalog. Never block opening the project on this.
      let filaments = project.filaments
      let tdFilled = 0
      if (filaments.some(needsLibraryTd)) {
        try {
          const result = backfillLibraryTd(filaments, await loadFilamentColorsCatalog())
          filaments = result.filaments
          tdFilled = result.filled
        } catch {
          // Catalog unavailable (offline build without public/data) — keep estimates.
        }
      }

      if (modelUrl) URL.revokeObjectURL(modelUrl)
      restoreSettings({
        slicerTarget: project.slicerTarget,
        filaments: resizeFilaments(filaments.length ? filaments : defaultFilaments(), filaments.length || 3),
        baseFilamentId: project.baseFilamentId,
      })
      setModelName(project.modelName)
      setModelDataUrl(project.modelDataUrl)
      setModelUrl(nextUrl)
      setModelKind(nextKind)
      resetStickers(dropSingletonGroups(cloneStickers(loaded)))
      setSelectedStickerId(loaded[loaded.length - 1]?.id ?? null)
      resetPlacement()
      setViewResetToken((t) => t + 1)
      const count = plural(project.stickers.length, 'sticker')
      const tdNote = tdFilled ? ` · library TD added to ${plural(tdFilled, 'filament')}` : ''
      setStatus((nextUrl ? `Loaded project · ${count}` : `Loaded project (re-upload model) · ${count}`) + tdNote)
    },
    [modelUrl, restoreSettings, resetPlacement, resetStickers],
  )

  return {
    // Printer and filaments
    slicerTarget: settings.slicerTarget,
    setSlicerTarget: settings.setSlicerTarget,
    filamentSlotCount: settings.filamentSlotCount,
    setFilamentSlotCount: settings.setFilamentSlotCount,
    filaments: settings.filaments,
    baseFilamentId: settings.baseFilamentId,
    setBaseFilamentId: settings.setBaseFilamentId,
    addFilament: settings.addFilament,
    updateFilament: settings.updateFilament,
    removeFilament: settings.removeFilament,
    nozzleMm: settings.nozzleMm,
    setNozzleMm: settings.setNozzleMm,
    printer: settings.printer,
    printerId: settings.printerId,
    setPrinterId: settings.setPrinterId,
    // Model and project
    modelUrl,
    modelName,
    modelKind,
    loadStl,
    loadModel,
    buildProject,
    loadProject,
    resetView,
    viewResetToken,
    // Stickers, selection and history
    stickers,
    selectedStickerId,
    selectedSticker,
    setSelectedStickerId,
    checkpointHistory: history.checkpointHistory,
    undo,
    redo,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    status,
    setStatus,
    // Placing
    placeMode: placement.placeMode,
    setPlaceMode: placement.setPlaceMode,
    pendingImage: placement.pendingImage,
    repositionId: placement.repositionId,
    moveScale: placement.moveScale,
    scaleMove: placement.scaleMove,
    stampTemplate: placement.stampTemplate,
    stampCount: placement.stampCount,
    mergeOffer: placement.mergeOffer,
    resolveMergeOffer: placement.resolveMergeOffer,
    stampGrouping: placement.stampGrouping,
    setStampGrouping: placement.setStampGrouping,
    mergeStickers: placement.mergeStickers,
    brush: placement.brush,
    setBrush: placement.setBrush,
    cancelPlaceMode: placement.cancelPlaceMode,
    beginPlaceSticker: placement.beginPlaceSticker,
    beginPlaceImageFile: placement.beginPlaceImageFile,
    beginPlaceTextSticker: placement.beginPlaceTextSticker,
    beginRepositionSticker: placement.beginRepositionSticker,
    placeStickerAt: placement.placeStickerAt,
    // Editing placed stickers
    ...edits,
  }
}

export type AppStore = ReturnType<typeof useAppStore>
