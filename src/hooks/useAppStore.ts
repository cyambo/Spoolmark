import type { ModelPattern } from '../lib/modelPattern'
import { withColorHeight } from '../lib/colorHeights'
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { redrawnHeightScale } from '../lib/textLayout'
import { sameView, type SavedView } from '../lib/savedView'
import { bytesToDataUrl } from '../lib/projectArchive'
import { adoptProjectFont, fontBaseName, fontMimeType, loadProjectFont, withProjectFont } from '../lib/projectFonts'
import { clampLayerHeight } from '../lib/mixLayers'
import { readProjectBytes } from '../lib/projectArchive'
import { cleanProjectName } from '../lib/projectName'
import type { SettingsBackup } from '../lib/settingsBackup'
import { SLICER_NAMES, SLICER_TARGETS, type Filament, type ImageAdjust, type ProjectFont, type SlicerTarget, type Sticker, type StickerMode, type StickerText, type StickerQr, type StickerPattern, type ModelDab, type PaintDab } from '../types'
import type * as THREE from 'three'
import { convertToStl, isConvertibleModel } from '../lib/convertModel'
import {
  copyStickerName,
  nextStickerName,
  normalizeStickerMode,
  sizeForAspect,
  stickerThicknessMm,
  thicknessPatch,
} from '../lib/stickerFrame'
import {
  dataUrlToObjectUrl,
  fileToDataUrl,
  type Extensions,
  type SpoolmarkProject,
} from '../lib/projectFile'
import { rememberProject } from '../lib/recentProjects'
import {
  detectModelKind,
  isSupportedModelFile,
  loadModelGeometry,
  type ModelKind,
} from '../lib/loadModelGeometry'
import {
  dropLightBackground,
  editImageDataUrl,
  flattenImageColors,
  ensureTextStickerFont,
  fileToStickerDataUrl,
  flipImageDataUrl,
  renderTextSticker,
  drawTextSticker,
  textFontPx,
  type TextStickerOptions,
} from '../lib/stickerImageOps'
import { loadImage } from '../lib/color'
import type { DropColor } from '../lib/dropColor'
import { croppedStickerSize, type CropRect } from '../lib/imageCrop'
import { isSideways, type ImageOrient } from '../lib/imageOrient'
import { normalizeAdjust } from '../lib/imageAdjust'
import type { ColourPreviewSettings } from '../lib/colourPreview'
import {
  backfillLibraryTd,
  loadFilamentColorsCatalog,
  needsLibraryTd,
} from '../lib/filamentColors'
import {
  clampBrushSize,
  DEFAULT_BRUSH,
  moveScaleAfterWheel,
  movedSticker,
  scaledSize,
  stampPlacement,
  wrapSpinDeg,
  type StickerBrush,
} from '../lib/stickerBrush'
import { sameStickers } from '../lib/stickerHistory'
import {
  describeChange,
  hasDistinctEntry,
  joinsLastStep,
  popDistinctEntry,
  pushEntry,
  type HistoryEntry,
  type UndoSettings,
} from '../lib/undoHistory'
import { withColorPin } from '../lib/colorPins'
import {
  applyStickerPatch,
  dropSingletonGroups,
  groupMemberIds,
  lastInGroup,
  arrangeUnits,
  canGroup,
  clickSelection,
  copyIds,
  mergeIntoGroup,
  moveRows,
  samePicture,
  withGroups,
  revertStickers,
  ungroup,
} from '../lib/stickerGroups'
import { normalizeSpin, upFrom, type Vec3 } from '../lib/printOrientation'
import { areaBrushAfterWheel, extendStroke, scaleDabs, withDab, DEFAULT_AREA_BRUSH_MM } from '../lib/paintArea'
import type { LoopEdge } from '../lib/edgeLoop'
import { DEFAULT_FILL_ANGLE_DEG, fillAngleAfterWheel } from '../lib/surfaceFill'
import { loadTile, redrawPatterns, renderPattern } from '../lib/patternImage'
import { qrCellMm, qrMinModuleMm, qrSide, renderQr } from '../lib/qrSticker'
import { clampModelScale, scalePercent, scaleStickers } from '../lib/modelScale'
import * as surfaceMoves from '../lib/surfaceMoves'
import { defaultChangeSeconds } from '../lib/filamentChanges'
import { findPrinter, NO_PRINTER, printerForSlicer, printerSlicer, type PrinterProfile } from '../lib/printerProfiles'
import {
  CUSTOM_SETUP,
  defaultSetup,
  findSetup,
  MAX_FILAMENTS,
  MIN_FILAMENTS,
  setupCapacity,
  setupShortName,
  type FilamentSetup,
} from '../lib/printerSetups'
import {
  CUSTOM_PRINTERS_KEY,
  customPrinterProfile,
  loadCustomPrinters,
  upsertCustomPrinter,
  type CustomPrinter,
} from '../lib/customPrinters'
import {
  loadSavedPrinters,
  SAVED_PRINTERS_KEY,
  upsertSavedPrinter,
  type SavedPrinter,
} from '../lib/savedPrinters'
import {
  loadMyFilaments,
  MY_FILAMENTS_KEY,
  saveLoadedFilaments,
  mergeImport,
  type ClashChoice,
  filamentsToSave,
  type MyFilament,
} from '../lib/myFilaments'
import { planProjectSync, type ProjectSync } from '../lib/spoolLibrary'
import { DEFAULT_CELL_MM, defaultCellMm } from '../lib/stickerProjection'
import { isStarterFilamentSet, starterFilaments } from '../lib/starterFilaments'
import { resolveObjectFilament } from '../lib/objectFilament'
import {
  FILAMENT_KEY,
  SLICER_KEY,
  OBJECT_FILAMENT_KEY,
  NOZZLE_KEY,
  LAYER_HEIGHT_KEY,
  SUBLAYERS_KEY,
  FILAMENTS_CONFIRMED_KEY,
  PRINTER_KEY,
  CHANGE_SECONDS_KEY,
  loadChangeSeconds,
  SETUP_KEY,
  STAMP_GROUP_KEY,
  AUTO_ALIGN_KEY,
  loadAutoAlign,
  type StampGrouping,
  loadStampGrouping,
  type PrinterChoice,
  loadPrinterChoice,
  type SetupChoice,
  loadSetupChoice,
  resolveSetup,
  loadNozzle,
  loadLayerHeight,
  loadFilaments,
  loadSlicerTarget,
  resizeFilaments,
} from './appSettingsStorage'
import { statusReducer } from '../lib/statusLog'
import {
  splitCopyName,
  clampMaxColors,
  cloneStickers,
  placedStickerBase,
  sizeKeepingHeight,
  stampTemplate,
} from '../lib/stickerDefaults'

export type { StampGrouping }

const OPEN_MODEL_FIRST = 'Open a model first, then add the image'

/** The brush or fill in use: on the selected sticker's painted area, or on the model's color. */
export interface PaintTool {
  target: 'area' | 'model'
  /** The sticker whose area is painted. */
  id?: string
  mode: 'brush' | 'fill'
  radiusMm: number
  fillDeg: number
  erase: boolean
  /** Fill: show the model's edges over it. */
  wireframe: boolean
  /** Fill: the edge whose loop was picked; the next click fills one side of it. */
  loopEdge?: LoopEdge
  /** Model paint: the filament. */
  filamentId?: string
}

export function useAppStore() {
  const [slicerTarget, setSlicerTargetState] = useState<SlicerTarget>(() => loadSlicerTarget())
  /** Waiting for a click on the face that goes on the bed. */
  const [facePick, setFacePick] = useState(false)
  const [modelUrl, setModelUrl] = useState<string | null>(null)
  const [modelName, setModelName] = useState<string | null>(null)
  const [modelKind, setModelKind] = useState<ModelKind | null>(null)
  const [modelDataUrl, setModelDataUrl] = useState<string | null>(null)
  /** Direction (file coordinates) the 3MF prints facing up; null = the file's +Z. */
  const [printUp, setPrintUpState] = useState<Vec3 | null>(null)
  const [printSpin, setPrintSpinState] = useState(0)
  /** Model scale (1 = the file's size); stickers are stored at this scale. */
  const [modelScale, setModelScaleState] = useState(1)
  const modelScaleRef = useRef(1)
  /** Bumped to turn the view so the print's up is up on screen. */
  const [printViewToken, setPrintViewToken] = useState(0)
  /** A model chosen while stickers are placed, waiting on "Replace model?". */
  const [pendingModelFile, setPendingModelFile] = useState<File | null>(null)
  const [pendingProjectFile, setPendingProjectFile] = useState<File | null>(null)
  const [filaments, setFilaments] = useState<Filament[]>(() => loadFilaments())
  const [stickers, setStickers] = useState<Sticker[]>([])
  const [projectFonts, setProjectFonts] = useState<ProjectFont[]>([])
  const projectFontsRef = useRef(projectFonts)
  /** Selected stickers, the one the sidebar shows last. */
  const [selectedStickerIds, setSelection] = useState<string[]>([])
  const selectionRef = useRef<string[]>([])
  const setSelectedStickerIds = useCallback((ids: string[]) => {
    selectionRef.current = ids
    setSelection(ids)
  }, [])
  /** Select just this sticker, or nothing. */
  const setSelectedStickerId = useCallback(
    (id: string | null) => setSelectedStickerIds(id ? [id] : []),
    [setSelectedStickerIds],
  )
  /** Drop selected stickers that no longer exist. */
  const keepSelected = useCallback(
    (list: readonly Sticker[]) => {
      const kept = selectionRef.current.filter((id) => list.some((s) => s.id === id))
      if (kept.length !== selectionRef.current.length) setSelectedStickerIds(kept)
    },
    [setSelectedStickerIds],
  )
  const selectedStickerId = selectedStickerIds.at(-1) ?? null
  /**
   * The stickers an action on `id` reaches: the selection when it is part of
   * it, else its group.
   */
  const targetsOf = useCallback(
    (id: string) =>
      selectionRef.current.includes(id) ? selectionRef.current : groupMemberIds(stickersRef.current, id),
    [],
  )
  const [placeMode, setPlaceMode] = useState(false)
  /** The area brush, while painting where a sticker may go. */
  const [paintTool, setPaintTool] = useState<PaintTool | null>(null)
  /** Color painted on the model. */
  const [paint, setPaint] = useState<ModelDab[]>([])
  const [pendingImage, setPendingImage] = useState<string | null>(null)
  const [repositionId, setRepositionId] = useState<string | null>(null)
  const pendingImageRef = useRef<string | null>(null)
  /** What the sticker being placed starts with; state too, for the hover preview. */
  const pendingFieldsRef = useRef<Partial<Sticker>>({})
  const [pendingFields, setPendingFields] = useState<Partial<Sticker>>({})
  /** An added image waiting in the color pick (Choose colors), or null. */
  const [colourPickImage, setColourPickImage] = useState<string | null>(null)
  const repositionIdRef = useRef<string | null>(null)
  /** Moving a sticker: Alt+scroll resizes it by this factor. */
  const [moveScale, setMoveScaleState] = useState(1)
  const moveScaleRef = useRef(1)
  /**
   * Stamp mode: placing a new sticker keeps placement on, and each further
   * click stamps another copy. The copy follows the last stamp (by id, so
   * panel edits to it carry on to the next one); the snapshot covers that
   * stamp being deleted or undone mid-run.
   */
  const [stampSourceId, setStampSourceId] = useState<string | null>(null)
  const [stampSnapshot, setStampSnapshot] = useState<Sticker | null>(null)
  const stampSourceIdRef = useRef<string | null>(null)
  const stampSnapshotRef = useRef<Sticker | null>(null)
  const [stampCount, setStampCount] = useState(0)
  /** Sticker mode's Size / Rotate: applied to the preview and every stamp. */
  const [brush, setBrushState] = useState<StickerBrush>(DEFAULT_BRUSH)
  const brushRef = useRef<StickerBrush>(DEFAULT_BRUSH)
  const stampCountRef = useRef(0)
  /** Ids stamped in the current run, for the merge offer when it ends. */
  const stampRunIdsRef = useRef<string[]>([])
  /** A finished stamp run waiting on "Keep separate" / "Merge into one". */
  const [mergeOffer, setMergeOffer] = useState<string[] | null>(null)
  const [stampGrouping, setStampGroupingState] = useState<StampGrouping>(() =>
    loadStampGrouping(),
  )
  const [autoAlign, setAutoAlignState] = useState(() => loadAutoAlign())
  const [baseFilamentId, setBaseFilamentIdState] = useState<string | null>(
    () => localStorage.getItem(OBJECT_FILAMENT_KEY),
  )
  // A reducer, so setStatus is a dispatch that never changes, as a state setter is.
  const [{ status, log: statusLog }, setStatus] = useReducer(statusReducer, { status: null, log: [] })
  /** A status that must be seen: also shown over the 3D view for a while. */
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null)
  const noticeIdRef = useRef(0)
  /**
   * For something the person asked for that didn't happen, and why. The status
   * line alone sits in the Logs window, which is shut until asked for.
   */
  const notify = useCallback((text: string) => {
    setStatus(text)
    setNotice({ id: ++noticeIdRef.current, text })
  }, [])
  const dismissNotice = useCallback(() => setNotice(null), [])
  // "Open a model first" is answered once one is open, however it got there.
  if (modelUrl && notice?.text === OPEN_MODEL_FIRST) setNotice(null)
  /**
   * An example's filaments, slicer and layer settings are loaded: the stored
   * ones stay the user's own, so closing the tab on an example can't lose them.
   */
  const [setupHeld, setSetupHeld] = useState(false)
  const [filamentsConfirmed, setFilamentsConfirmed] = useState(() => {
    try {
      return localStorage.getItem(FILAMENTS_CONFIRMED_KEY) === '1'
    } catch {
      return false
    }
  })
  /**
   * The filaments are still the made-up starter set and the user hasn't said
   * they are theirs: stickers won't look like the print until they are set up.
   */
  const filamentsNeedSetup = !filamentsConfirmed && isStarterFilamentSet(filaments)
  /** "These are my filaments": keep the starter set and stop asking. */
  const confirmFilaments = useCallback(() => {
    setFilamentsConfirmed(true)
    try {
      localStorage.setItem(FILAMENTS_CONFIRMED_KEY, '1')
    } catch {
      // Storage may be unavailable (private mode); it asks again next visit.
    }
  }, [])
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const [viewResetToken, setViewResetToken] = useState(0)
  /** The view as last left, kept in the project; undefined = the default one. */
  const [view, setView] = useState<SavedView | undefined>(undefined)
  /** A project's own view, to turn to when it opens. */
  const [openView, setOpenView] = useState<{ view: SavedView; token: number } | null>(null)
  const noteView = useCallback((next: SavedView | undefined) => {
    setView((prev) => (sameView(prev, next) ? prev : next))
  }, [])
  /** Nozzle (line width) the print check measures against. */
  const [nozzleMm, setNozzleMmState] = useState(() => loadNozzle())
  /**
   * Slicer layer height, and whether it prints mixes in two passes per layer
   * (Orca's "Mixed color sublayer"): how many layers a thin shell has for a
   * mix's ratios (see mixLayers.ts). Orca and Bambu only.
   */
  const [layerHeightMm, setLayerHeightState] = useState(() => loadLayerHeight())
  const [mixSublayers, setMixSublayers] = useState(() => localStorage.getItem(SUBLAYERS_KEY) === '1')
  /** Other tools' project-level data from the opened file, written back on save. */
  const [projectExtensions, setProjectExtensions] = useState<Extensions | undefined>(undefined)
  /** The name Save project writes to; null until it is first saved or opened from a file. */
  const [projectName, setProjectName] = useState<string | null>(null)
  /**
   * Seconds per filament change for the Export window's estimate, or null for
   * the printer setup's typical time. Only the estimate reads it.
   */
  const [changeSecondsSetting, setChangeSecondsSetting] = useState<number | null>(() => loadChangeSeconds())
  /** recordSettings, for setters declared before it. */
  const recordSettingsRef = useRef<(key: string) => void>(() => {})
  const setLayerHeightMm = useCallback(
    (mm: number) => {
      recordSettingsRef.current('layerHeight')
      setLayerHeightState(clampLayerHeight(mm))
    },
    [],
  )
  const setMixSublayersSetting = useCallback((on: boolean) => {
    recordSettingsRef.current('sublayers')
    setMixSublayers(on)
  }, [])
  const [printerChoice, setPrinterChoice] = useState<PrinterChoice>(() => loadPrinterChoice())
  /** Printers the user made by hand (bed size and filament count). */
  const [customPrinters, setCustomPrinters] = useState<CustomPrinter[]>(() => loadCustomPrinters())
  const customProfiles = useMemo(() => customPrinters.map(customPrinterProfile), [customPrinters])
  const printer: PrinterProfile | null = findPrinter(
    printerChoice[slicerTarget],
    slicerTarget,
    customProfiles,
  )
  const [setupChoice, setSetupChoice] = useState<SetupChoice>(() => {
    // A printer chosen before setups existed starts on the smallest setup
    // that holds the filaments loaded now.
    const choice = loadSetupChoice()
    for (const slicer of SLICER_TARGETS) {
      const p = findPrinter(printerChoice[slicer], slicer, customProfiles)
      if (p && !choice[p.id]) choice[p.id] = defaultSetup(p, filaments.length).id
    }
    return choice
  })
  /** The printer the 3MF would name if the slicer were `target`. */
  const printerFor = (target: SlicerTarget) =>
    printerForSlicer(printer, printerChoice[target], target, customProfiles)
  /** The printer's setup; null for Custom or no printer. */
  const filamentSetup: FilamentSetup | null = printer
    ? resolveSetup(printer, setupChoice, filaments.length)
    : null
  const filamentSetupId = printer ? (filamentSetup?.id ?? CUSTOM_SETUP) : CUSTOM_SETUP
  /**
   * Filaments the printer setup holds; MAX_FILAMENTS without one. More can
   * be loaded (swapped by hand): the sidebar warns.
   */
  const filamentCapacity = setupCapacity(filamentSetup)
  const changeSeconds = changeSecondsSetting ?? defaultChangeSeconds(filamentSetupId, filamentSetup?.slots ?? 1, printer?.id)
  /**
   * The slicer, printer and setup before the last change to them, and the
   * filaments then: Cancel in the too-many-filaments pop-up puts them back,
   * while the filaments are still the same ones.
   */
  const [printerUndo, setPrinterUndo] = useState<{
    slicerTarget: SlicerTarget
    printerChoice: PrinterChoice
    setupChoice: SetupChoice
    filaments: Filament[]
  } | null>(null)
  const rememberPrinterUndo = () =>
    setPrinterUndo({ slicerTarget, printerChoice, setupChoice, filaments })
  const [savedPrinters, setSavedPrinters] = useState<SavedPrinter[]>(() => loadSavedPrinters())
  const [myFilaments, setMyFilaments] = useState<MyFilament[]>(() => loadMyFilaments())

  /**
   * Undo / redo: each entry is the stickers and the settings undo covers
   * (see undoHistory.ts).
   */
  const pastRef = useRef<HistoryEntry[]>([])
  const futureRef = useRef<HistoryEntry[]>([])
  const settings: UndoSettings = useMemo(
    () => ({
      filaments,
      baseFilamentId,
      slicerTarget,
      printerChoice,
      setupChoice,
      nozzleMm,
      layerHeightMm,
      mixSublayers,
      printUp,
      printSpin,
      paint,
    }),
    [filaments, baseFilamentId, slicerTarget, printerChoice, setupChoice, nozzleMm, layerHeightMm, mixSublayers, printUp, printSpin, paint],
  )
  /** The settings as of the last render, or as undo / redo just set them. */
  const settingsRef = useRef<UndoSettings>(settings)
  useLayoutEffect(() => {
    settingsRef.current = settings
  }, [settings])
  /** The setting edited last and when, so a run of edits to it is one undo step. */
  const lastSettingsStepRef = useRef<{ key: string; at: number } | null>(null)
  /**
   * The current stickers, updated in the same call as every change. Edits and
   * history read this rather than React's pending state, so the history is
   * never written from inside a state updater (React may run those twice).
   */
  const stickersRef = useRef<Sticker[]>(stickers)
  /** An example is open: its stickers aren't the user's work, so replacing its model needn't ask. */
  const exampleOpenRef = useRef(false)
  const setExampleOpen = useCallback((open: boolean) => {
    exampleOpenRef.current = open
  }, [])

  const filamentSlotCount = filaments.length

  const currentEntry = useCallback(
    (): HistoryEntry => ({ stickers: stickersRef.current, settings: settingsRef.current }),
    [],
  )
  /** The current state as an entry to keep: stickers copied so later edits can't reach it. */
  const snapshotEntry = useCallback(
    (stickers: Sticker[] = stickersRef.current): HistoryEntry => ({
      stickers: cloneStickers(stickers),
      settings: settingsRef.current,
    }),
    [],
  )

  const syncHistoryFlags = useCallback(() => {
    setCanUndo(hasDistinctEntry(pastRef.current, currentEntry()))
    setCanRedo(hasDistinctEntry(futureRef.current, currentEntry()))
  }, [currentEntry])

  /**
   * Save the state before a settings edit as an undo step. `key` names the
   * control: further edits to it within a second join the same step (color
   * pickers, typing, number fields), so they undo at once.
   */
  const recordSettings = useCallback(
    (key: string) => {
      const now = Date.now()
      const join = joinsLastStep(lastSettingsStepRef.current, key, now)
      lastSettingsStepRef.current = { key, at: now }
      if (!join) pastRef.current = pushEntry(pastRef.current, snapshotEntry())
      futureRef.current = []
    },
    [snapshotEntry],
  )

  useLayoutEffect(() => {
    recordSettingsRef.current = recordSettings
  }, [recordSettings])

  // A settings change shows in the undo buttons once it has rendered.
  useEffect(() => {
    syncHistoryFlags()
  }, [settings, syncHistoryFlags])

  const setStickersNow = useCallback((next: Sticker[]) => {
    stickersRef.current = next
    setStickers(next)
  }, [])

  /** Replace all stickers and forget the history (new model / project). */
  const resetStickers = useCallback(
    (next: Sticker[]) => {
      pastRef.current = []
      futureRef.current = []
      lastSettingsStepRef.current = null
      setStickersNow(next)
      syncHistoryFlags()
    },
    [setStickersNow, syncHistoryFlags],
  )

  /**
   * Change the stickers. `record` (default) saves the state before the change
   * as an undo step; live slider edits pass `record: false` after one
   * `checkpointHistory()`. Any real change clears redo.
   */
  const commitStickers = useCallback(
    (updater: (prev: Sticker[]) => Sticker[], opts?: { record?: boolean }) => {
      const prev = stickersRef.current
      const updated = updater(prev)
      if (updated === prev) return
      const next = redrawPatterns(prev, updated)
      if (sameStickers(prev, next)) return
      if (opts?.record !== false) {
        pastRef.current = pushEntry(pastRef.current, snapshotEntry(prev))
        lastSettingsStepRef.current = null
      }
      futureRef.current = []
      setStickersNow(next)
      syncHistoryFlags()
    },
    [setStickersNow, syncHistoryFlags, snapshotEntry],
  )

  const setStampSource = useCallback((sticker: Sticker | null, count = 0) => {
    if (!sticker) stampRunIdsRef.current = []
    stampSourceIdRef.current = sticker?.id ?? null
    stampSnapshotRef.current = sticker
    stampCountRef.current = count
    setStampSourceId(sticker?.id ?? null)
    setStampSnapshot(sticker)
    setStampCount(count)
  }, [])

  const setBrush = useCallback((patch: Partial<StickerBrush>) => {
    const cur = brushRef.current
    const next: StickerBrush = {
      size: patch.size === undefined ? cur.size : patch.size === null ? null : clampBrushSize(patch.size),
      spinDeg: patch.spinDeg === undefined ? cur.spinDeg : wrapSpinDeg(patch.spinDeg),
      wrapBack: patch.wrapBack ?? cur.wrapBack,
    }
    brushRef.current = next
    setBrushState(next)
  }, [])

  /** Alt+scroll while moving a sticker: resize it with the move. */
  const scaleMove = useCallback((deltaY: number) => {
    const id = repositionIdRef.current
    const sticker = id ? stickersRef.current.find((s) => s.id === id) : null
    if (!sticker) return
    const next = moveScaleAfterWheel(sticker, moveScaleRef.current, deltaY)
    moveScaleRef.current = next
    setMoveScaleState(next)
    const { width, height } = scaledSize(sticker, next)
    setStatus(`Click the model to move the sticker · ${Math.round(Math.max(width, height) * 10) / 10} mm`)
  }, [])

  /** Drop a move in progress whose sticker no longer exists. */
  const dropStalePlacement = useCallback((next: Sticker[]) => {
    const moving = repositionIdRef.current
    if (moving && !next.some((s) => s.id === moving)) {
      pendingImageRef.current = null
      repositionIdRef.current = null
      setPendingImage(null)
      setRepositionId(null)
      setPlaceMode(false)
      setStampSource(null)
    }
  }, [setStampSource])

  /** Put an undo / redo entry back: its stickers and its settings. */
  const applyEntry = useCallback(
    (entry: HistoryEntry) => {
      const restored = cloneStickers(entry.stickers)
      setStickersNow(restored)
      const next = entry.settings
      settingsRef.current = next
      lastSettingsStepRef.current = null
      setFilaments(next.filaments)
      setBaseFilamentIdState(next.baseFilamentId)
      setSlicerTargetState(next.slicerTarget)
      setPrinterChoice(next.printerChoice)
      setSetupChoice(next.setupChoice)
      setNozzleMmState(next.nozzleMm)
      setLayerHeightState(next.layerHeightMm)
      setMixSublayers(next.mixSublayers)
      setPrintUpState(next.printUp)
      setPrintSpinState(next.printSpin)
      setPaint(next.paint)
      keepSelected(restored)
      dropStalePlacement(restored)
    },
    [setStickersNow, dropStalePlacement, setSetupChoice, keepSelected],
  )

  const stepHistory = useCallback(
    (direction: 'undo' | 'redo') => {
      const from = direction === 'undo' ? pastRef : futureRef
      const to = direction === 'undo' ? futureRef : pastRef
      const current = currentEntry()
      const { entry, rest } = popDistinctEntry(from.current, current)
      from.current = rest
      if (!entry) {
        syncHistoryFlags()
        return
      }
      to.current = pushEntry(to.current, snapshotEntry())
      const what = describeChange(current, entry)
      applyEntry(entry)
      syncHistoryFlags()
      setStatus(`${direction === 'undo' ? 'Undo' : 'Redo'}${what ? ` · ${what}` : ''}`)
    },
    [currentEntry, snapshotEntry, applyEntry, syncHistoryFlags],
  )

  const undo = useCallback(() => stepHistory('undo'), [stepHistory])
  const redo = useCallback(() => stepHistory('redo'), [stepHistory])

  useEffect(() => {
    if (!setupHeld) localStorage.setItem(FILAMENT_KEY, JSON.stringify(filaments))
  }, [filaments, setupHeld])

  useEffect(() => {
    if (!setupHeld) localStorage.setItem(SLICER_KEY, slicerTarget)
  }, [slicerTarget, setupHeld])

  useEffect(() => {
    localStorage.setItem(NOZZLE_KEY, String(nozzleMm))
  }, [nozzleMm])

  useEffect(() => {
    if (!setupHeld) localStorage.setItem(LAYER_HEIGHT_KEY, String(layerHeightMm))
  }, [layerHeightMm, setupHeld])

  useEffect(() => {
    if (!setupHeld) localStorage.setItem(SUBLAYERS_KEY, mixSublayers ? '1' : '0')
  }, [mixSublayers, setupHeld])

  useEffect(() => {
    if (changeSecondsSetting == null) localStorage.removeItem(CHANGE_SECONDS_KEY)
    else localStorage.setItem(CHANGE_SECONDS_KEY, String(changeSecondsSetting))
  }, [changeSecondsSetting])

  useEffect(() => {
    localStorage.setItem(PRINTER_KEY, JSON.stringify(printerChoice))
  }, [printerChoice])

  useEffect(() => {
    localStorage.setItem(SETUP_KEY, JSON.stringify(setupChoice))
  }, [setupChoice])

  /**
   * Pick the printer, and switch to its maker's slicer (Bambu Studio for a
   * Bambu Lab printer, Orca for one whose maker has no slicer Spoolmark
   * writes for; see printerSlicer). NO_PRINTER and custom printers keep the
   * slicer. A printer keeps the setup last chosen for it, or starts on the
   * smallest that holds the filaments loaded now. `slicer` overrides that
   * choice: the user kept a shown slicer rather than turn on the maker's
   * hidden one (Preferences).
   */
  const setPrinterId = (id: string, slicerOverride?: SlicerTarget) => {
    recordSettings('printer')
    rememberPrinterUndo()
    const slicer = slicerOverride ?? printerSlicer(id, slicerTarget, customProfiles)
    setSlicerTargetState(slicer)
    setPrinterChoice((prev) => ({ ...prev, [slicer]: id }))
    const p = findPrinter(id, slicer, customProfiles)
    if (!p) {
      setStatus("Printer: keep the slicer's printer")
      return
    }
    const setup = resolveSetup(p, setupChoice, filaments.length)
    setSetupChoice((prev) => ({ ...prev, [p.id]: setup?.id ?? CUSTOM_SETUP }))
    setStatus(
      `Printer: ${p.label}${slicer !== slicerTarget ? ` · ${SLICER_NAMES[slicer]}` : ''} · ${
        setup ? setup.label : 'custom filament count'
      }`,
    )
  }

  /** Pick the filament setup (AMS, MMU3, …) of the chosen printer. */
  const setFilamentSetupId = (setupId: string) => {
    if (!printer) return
    recordSettings('setup')
    rememberPrinterUndo()
    setSetupChoice((prev) => ({ ...prev, [printer.id]: setupId }))
    const setup = findSetup(printer, setupId)
    setStatus(
      `${printer.label}: ${setup ? setup.label : `custom filament count (up to ${MAX_FILAMENTS})`}`,
    )
  }

  /** Whether Cancel can put back the printer change that left too many filaments. */
  const canUndoPrinterChange = printerUndo != null && printerUndo.filaments === filaments
  const undoPrinterChange = () => {
    if (!printerUndo || !canUndoPrinterChange) return
    recordSettings('printerUndo')
    setSlicerTargetState(printerUndo.slicerTarget)
    setPrinterChoice(printerUndo.printerChoice)
    setSetupChoice(printerUndo.setupChoice)
    setPrinterUndo(null)
    const p = findPrinter(
      printerUndo.printerChoice[printerUndo.slicerTarget],
      printerUndo.slicerTarget,
      customProfiles,
    )
    const setup = p ? resolveSetup(p, printerUndo.setupChoice, filaments.length) : null
    setStatus(
      p
        ? `Printer: back to the ${p.label}${setup ? ` with ${setupShortName(setup)}` : ''}`
        : "Printer: back to keeping the slicer's printer",
    )
  }

  useEffect(() => {
    localStorage.setItem(SAVED_PRINTERS_KEY, JSON.stringify(savedPrinters))
  }, [savedPrinters])

  useEffect(() => {
    localStorage.setItem(MY_FILAMENTS_KEY, JSON.stringify(myFilaments))
  }, [myFilaments])

  useEffect(() => {
    localStorage.setItem(CUSTOM_PRINTERS_KEY, JSON.stringify(customPrinters))
  }, [customPrinters])

  /**
   * Add a custom printer, or update the one with its id. A new one is
   * selected for the current slicer.
   */
  const saveCustomPrinter = (entry: CustomPrinter) => {
    const existed = customPrinters.some((p) => p.id === entry.id)
    setCustomPrinters((prev) => upsertCustomPrinter(prev, entry))
    if (existed) {
      setStatus(`Updated custom printer: ${entry.name}`)
      return
    }
    recordSettings('printer')
    rememberPrinterUndo()
    setPrinterChoice((prev) => ({ ...prev, [slicerTarget]: entry.id }))
    setSetupChoice((prev) => ({ ...prev, [entry.id]: 'own' }))
    setStatus(`Printer: ${entry.name} (custom)`)
  }

  /** Delete a custom printer; slicers that had it selected keep the slicer's printer. */
  const deleteCustomPrinter = (id: string) => {
    const gone = customPrinters.find((p) => p.id === id)
    setCustomPrinters((prev) => prev.filter((p) => p.id !== id))
    setPrinterChoice((prev) => {
      const next = { ...prev }
      for (const slicer of SLICER_TARGETS) {
        if (next[slicer] === id) next[slicer] = NO_PRINTER
      }
      return next
    })
    setSetupChoice((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
    if (gone) setStatus(`Deleted custom printer: ${gone.name}`)
  }

  /**
   * Change the nozzle without recording an undo step, and say how many
   * stickers' Detail followed it. Detail follows the nozzle: stickers still at
   * the old nozzle's default (half a line, or a whole line in older projects)
   * move to the new one's. Ones set by hand stay.
   */
  const applyNozzle = useCallback(
    (mm: number): number => {
      const old = nozzleMm
      setNozzleMmState(mm)
      let followed = 0
      commitStickers(
        (prev) =>
          prev.map((s) => {
            if (old === mm) return s
            const cell = s.cellMm ?? DEFAULT_CELL_MM
            const at = (v: number) => Math.abs(cell - v) <= 1e-6
            if (!at(defaultCellMm(old)) && !at(old)) return s
            followed++
            return { ...s, cellMm: at(old) ? mm : defaultCellMm(mm) }
          }),
        { record: false },
      )
      return followed
    },
    [nozzleMm, commitStickers],
  )

  const setNozzleMm = useCallback(
    (mm: number) => {
      recordSettings('nozzle')
      const followed = applyNozzle(mm)
      setStatus(
        `Nozzle ${mm} mm${followed ? ` · Detail follows it on ${followed} sticker${followed === 1 ? '' : 's'}` : ''}`,
      )
    },
    [applyNozzle, recordSettings],
  )

  const resolvedBaseFilamentId = resolveObjectFilament(filaments, baseFilamentId)?.id ?? null

  useEffect(() => {
    if (resolvedBaseFilamentId && !setupHeld) {
      localStorage.setItem(OBJECT_FILAMENT_KEY, resolvedBaseFilamentId)
    }
  }, [resolvedBaseFilamentId, setupHeld])

  const setBaseFilamentId = useCallback((id: string | null) => {
    recordSettings('objectFilament')
    setBaseFilamentIdState(id)
    if (id) {
      const f = filaments.find((x) => x.id === id)
      setStatus(
        f
          ? `Object filament: ${f.name}${f.td != null ? ` · TD ${f.td}` : ''}`
          : 'Object filament updated',
      )
    }
  }, [filaments, recordSettings])

  /** The merge offer, minus stamps since deleted or undone; null below two. */
  const liveMergeOffer = useMemo(() => {
    if (!mergeOffer) return null
    const live = mergeOffer.filter((id) => stickers.some((s) => s.id === id))
    return live.length >= 2 ? live : null
  }, [mergeOffer, stickers])

  const selectedSticker = useMemo(
    () => stickers.find((s) => s.id === selectedStickerId) ?? null,
    [stickers, selectedStickerId],
  )

  /**
   * Switch the 3MF's slicer. The printer comes along when the new slicer has
   * a preset for it (an X1 Carbon moves from Bambu Studio to Orca); else the
   * slicer gets the printer last picked for it.
   */
  const setSlicerTarget = (target: SlicerTarget) => {
    recordSettings('slicer')
    if (target !== slicerTarget) rememberPrinterUndo()
    setSlicerTargetState(target)
    if (printer && findPrinter(printer.id, target, customProfiles)) {
      setPrinterChoice((prev) => ({ ...prev, [target]: printer.id }))
    }
    setStatus(
      `3MF target: ${SLICER_NAMES[target]}${target === 'prusa' ? ' (solid mix slots)' : ''}`,
    )
  }

  /**
   * Keep only these filaments (in their current order) and remove the rest:
   * for a printer setup that holds fewer than are loaded.
   */
  const keepFilaments = (ids: string[]) => {
    const keep = new Set(ids)
    const kept = filaments.filter((f) => keep.has(f.id))
    if (kept.length < MIN_FILAMENTS || kept.length === filaments.length) return
    const removed = filaments.length - kept.length
    recordSettings('keepFilaments')
    setFilaments(kept)
    commitStickers(
      (prev) => prev.map((s) => ({ ...s, maxColors: clampMaxColors(s.maxColors, kept.length) })),
      { record: false },
    )
    setBaseFilamentIdState((cur) => (cur && keep.has(cur) ? cur : null))
    setPrinterUndo(null)
    setStatus(`Removed ${removed} ${removed === 1 ? 'filament' : 'filaments'} · ${kept.length} left`)
  }

  /**
   * Load a suggested set in place of the current filaments. Ones already
   * loaded keep their ids, so pins and sticker colors still name them; new
   * ones (entries of My filaments) get their own.
   */
  const loadFilamentSet = (set: readonly Filament[], done?: string) => {
    const loaded = new Set(filaments.map((f) => f.id))
    const next = set.map((f) => (loaded.has(f.id) ? f : { ...f, id: crypto.randomUUID() }))
    if (next.length < MIN_FILAMENTS || next.length > MAX_FILAMENTS) return
    const kept = new Set(next.map((f) => f.id))
    const dropped = filaments.filter((f) => !kept.has(f.id))
    const objectId = resolvedBaseFilamentId
    guardFilaments(dropped, 'Using the suggested filaments replaces some of yours.', () => {
      recordSettings('suggestedFilaments')
      setFilaments(next)
      commitStickers(
        (prev) => prev.map((s) => ({ ...s, maxColors: clampMaxColors(s.maxColors, next.length) })),
        { record: false },
      )
      setBaseFilamentIdState(objectId && kept.has(objectId) ? objectId : null)
      setPrinterUndo(null)
      setStatus(done ?? `Loaded ${next.length} suggested filaments`)
    })
  }

  /**
   * Save the current slicer, printer, filament setup, nozzle and layer settings under a name.
   * A printer already saved under that name is updated. Filaments are not
   * saved with it: they belong in My filaments.
   */
  const saveCurrentPrinter = useCallback(
    (name: string) => {
      const trimmed = name.trim()
      if (!trimmed) return
      const entry: SavedPrinter = {
        id: crypto.randomUUID(),
        name: trimmed,
        slicerTarget,
        printerId: printerChoice[slicerTarget] ?? NO_PRINTER,
        ...(printer ? { filamentSetupId } : {}),
        nozzleMm,
        layerHeightMm,
        mixSublayers,
      }
      const existed = savedPrinters.some((p) => p.name.trim().toLowerCase() === trimmed.toLowerCase())
      setSavedPrinters((prev) => upsertSavedPrinter(prev, entry))
      setStatus(existed ? `Updated saved printer: ${trimmed}` : `Saved printer: ${trimmed}`)
    },
    [slicerTarget, printerChoice, printer, filamentSetupId, nozzleMm, layerHeightMm, mixSublayers, savedPrinters],
  )

  /**
   * Load a saved printer: slicer, printer preset, filament setup, nozzle and layer settings.
   * The loaded filaments stay; like picking the printer by hand, a setup too
   * small for them opens the too-many-filaments pop-up, whose Cancel undoes this.
   */
  const applySavedPrinter = (id: string) => {
    const saved = savedPrinters.find((p) => p.id === id)
    if (!saved) return
    recordSettings(`savedPrinter:${id}`)
    rememberPrinterUndo()
    setSlicerTargetState(saved.slicerTarget)
    setPrinterChoice((prev) => ({ ...prev, [saved.slicerTarget]: saved.printerId }))
    if (saved.filamentSetupId) {
      const setupId = saved.filamentSetupId
      setSetupChoice((prev) => ({ ...prev, [saved.printerId]: setupId }))
    }
    setNozzleMm(saved.nozzleMm)
    if (saved.layerHeightMm !== undefined) setLayerHeightState(saved.layerHeightMm)
    if (saved.mixSublayers !== undefined) setMixSublayers(saved.mixSublayers)
    setStatus(`Printer: ${saved.name}`)
  }

  const deleteSavedPrinter = useCallback((id: string) => {
    setSavedPrinters((prev) => prev.filter((p) => p.id !== id))
  }, [])

  /**
   * "Save your filaments first?": filaments an action is about to drop that
   * aren't in My filaments, and the action to run once the user has answered.
   */
  const [filamentSaveAsk, setFilamentSaveAsk] = useState<{
    filaments: Filament[]
    reason: string
    run: () => void
  } | null>(null)

  /**
   * Run an action that drops these filaments, asking first to save the ones
   * that would be lost to My filaments. `reason` finishes "… replaces your
   * filaments" style text in the dialog, e.g. "Opening a project replaces them".
   */
  const guardFilaments = (dropping: readonly Filament[], reason: string, run: () => void) => {
    const toSave = filamentsToSave(myFilaments, dropping)
    if (!toSave.length) run()
    else setFilamentSaveAsk({ filaments: toSave, reason, run })
  }

  /** Answer "Save your filaments first?": save them and go on, go on, or cancel. */
  const answerFilamentSave = (answer: 'save' | 'skip' | 'cancel') => {
    const ask = filamentSaveAsk
    setFilamentSaveAsk(null)
    if (!ask || answer === 'cancel') return
    if (answer === 'save') {
      setMyFilaments((prev) => saveLoadedFilaments(prev, filaments, ask.filaments))
      const n = ask.filaments.length
      // The action's own status (e.g. "Loaded project") replaces this one.
      setStatus(`Saved ${n} ${n === 1 ? 'filament' : 'filaments'} to My filaments`)
    }
    ask.run()
  }

  /** Save filaments to My filaments, updating the ones already there (see saveLoadedFilaments). */
  const saveToMyFilaments = useCallback(
    (list: readonly Filament[]) => {
      setMyFilaments((prev) => saveLoadedFilaments(prev, filaments, list))
    },
    [filaments],
  )

  const removeMyFilament = useCallback((id: string) => {
    setMyFilaments((prev) => prev.filter((m) => m.id !== id))
  }, [])

  /**
   * For a window's Cancel: remember everything a window can change, and return
   * a function that puts it back. The undo history goes back too, as though
   * the window had never been opened.
   */
  const beginEdit = () => {
    const entry = snapshotEntry()
    const past = pastRef.current
    const future = futureRef.current
    const saved = { myFilaments, savedPrinters, customPrinters, changeSecondsSetting }
    return () => {
      applyEntry(entry)
      pastRef.current = past
      futureRef.current = future
      setMyFilaments(saved.myFilaments)
      setSavedPrinters(saved.savedPrinters)
      setCustomPrinters(saved.customPrinters)
      setChangeSecondsSetting(saved.changeSecondsSetting)
      setPrinterUndo(null)
      syncHistoryFlags()
      setStatus('Canceled')
    }
  }

  /**
   * For Cancel in a sticker's Color and Edit views. The sidebars stay usable
   * beside them, so only the selected stickers go back, as one undo step.
   */
  const beginStickerEdit = (id: string) => {
    const before = cloneStickers(stickersRef.current)
    const scale = modelScale
    return (scaleNow: number) => {
      commitStickers((prev) =>
        revertStickers(prev, scaleStickers(before, scaleNow / scale), targetsOf(id)),
      )
    }
  }

  /** Saved spools changed that are also in the project: ask before changing those. */
  const [projectSync, setProjectSync] = useState<ProjectSync[] | null>(null)

  /** Replace My filaments after an edit, noting the project filaments it reaches. */
  const changeMyFilaments = useCallback(
    (next: MyFilament[]) => {
      const sync = planProjectSync(myFilaments, next, filaments)
      setMyFilaments(next)
      if (sync.length) setProjectSync(sync)
    },
    [myFilaments, filaments],
  )

  /**
   * Merge filaments read from a filament library or OpenPrintTag file
   * (filamentLibrary.ts), following the choices made for names already saved
   * with other details. Returns how many were imported, skipped, and left out
   * by a full list (MAX_MY_FILAMENTS).
   */
  const importMyFilaments = useCallback(
    (read: readonly Filament[], choices?: Record<string, ClashChoice>) => {
      const { list, ...counts } = mergeImport(myFilaments, read, choices)
      changeMyFilaments(list)
      return counts
    },
    [myFilaments, changeMyFilaments],
  )

  /** The loaded model's mesh, as the view built it, for edits that walk its surface. */
  const geometryRef = useRef<THREE.BufferGeometry | null>(null)
  const setModelGeometry = useCallback((geometry: THREE.BufferGeometry | null) => {
    geometryRef.current = geometry
    if (!geometry) setFacePick(false)
  }, [])

  const clearPlacement = useCallback(() => {
    pendingImageRef.current = null
    repositionIdRef.current = null
    moveScaleRef.current = 1
    setMoveScaleState(1)
    setPendingImage(null)
    setRepositionId(null)
    setPlaceMode(false)
    setStampSource(null)
  }, [setStampSource])

  /**
   * Resize the model (1 = its file size). Stickers, and every undo step,
   * move and resize with it so each stays where it was on the model;
   * thicknesses, cell size and the nozzle stay as they are.
   */
  const setModelScale = useCallback(
    (next: number) => {
      const scale = clampModelScale(next)
      const factor = scale / modelScaleRef.current
      if (!Number.isFinite(factor) || Math.abs(factor - 1) < 1e-9) return
      modelScaleRef.current = scale
      setModelScaleState(scale)
      const scaled = (e: HistoryEntry): HistoryEntry => ({
        stickers: redrawPatterns(e.stickers, scaleStickers(e.stickers, factor)),
        settings: { ...e.settings, paint: scaleDabs(e.settings.paint, factor) },
      })
      pastRef.current = pastRef.current.map(scaled)
      futureRef.current = futureRef.current.map(scaled)
      setStickersNow(redrawPatterns(stickersRef.current, scaleStickers(stickersRef.current, factor)))
      settingsRef.current = { ...settingsRef.current, paint: scaleDabs(settingsRef.current.paint, factor) }
      setPaint(settingsRef.current.paint)
      // A sticker held for a move or a stamp run would land at the old size.
      clearPlacement()
      syncHistoryFlags()
      setStatus(`Model scale: ${scalePercent(scale)} %`)
    },
    [setStickersNow, syncHistoryFlags, clearPlacement],
  )

  const replaceModel = useCallback(
    async (file: File) => {
      const kind = detectModelKind(file.name)!
      const url = URL.createObjectURL(file)
      // A file that can't be read is turned away before anything changes: it
      // would replace the open model (and delete its stickers for good), and
      // autosave would keep it in place of the last session.
      try {
        ;(await loadModelGeometry(url, kind)).dispose()
      } catch (err) {
        URL.revokeObjectURL(url)
        const why = err instanceof Error ? err.message : String(err)
        notify(`Could not read ${file.name}: ${why}.${modelUrl ? ' Kept the current model.' : ''}`)
        return
      }
      if (modelUrl) URL.revokeObjectURL(modelUrl)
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
      const keepWork = !modelUrl && (kept.length > 0 || settingsRef.current.paint.length > 0)
      setModelUrl(url)
      setModelName(file.name)
      setModelKind(kind)
      setModelDataUrl(dataUrl)
      if (keepWork) {
        syncHistoryFlags()
      } else {
        // A new model starts in its own orientation and size; a project's model keeps the project's.
        setPrintUpState(null)
        setPrintSpinState(0)
        setPaint([])
        setProjectName(null)
        modelScaleRef.current = 1
        setModelScaleState(1)
        resetStickers([])
        setSelectedStickerId(null)
      }
      clearPlacement()
      setMergeOffer(null)
      setViewResetToken((t) => t + 1)
      setStatus(
        kept.length
          ? `Loaded ${file.name} · kept ${kept.length} sticker${kept.length === 1 ? '' : 's'} from the project`
          : `Loaded ${file.name}`,
      )
    },
    [modelUrl, clearPlacement, syncHistoryFlags, resetStickers, notify, setSelectedStickerId],
  )

  /**
   * Load a model. Swapping a loaded model for another deletes its stickers
   * (they can't be undone: they belong to the old model), so when there are
   * any it waits on "Replace model?" (confirmModelReplace / cancelModelReplace).
   */
  const loadModel = useCallback(
    async (chosen: File) => {
      if (!isSupportedModelFile(chosen)) {
        notify('Please choose an .stl, .obj, .3mf, .glb or .ply file')
        return
      }
      let file = chosen
      if (isConvertibleModel(chosen.name)) {
        try {
          file = await convertToStl(chosen)
        } catch (err) {
          const why = err instanceof Error ? err.message : String(err)
          notify(`Could not read ${chosen.name}: ${why}.${modelUrl ? ' Kept the current model.' : ''}`)
          return
        }
      }
      const work = stickersRef.current.length || settingsRef.current.paint.length
      if (modelUrl && work && !exampleOpenRef.current) {
        setPendingProjectFile(null)
        setPendingModelFile(file)
        return
      }
      await replaceModel(file)
    },
    [modelUrl, replaceModel, notify],
  )

  const confirmModelReplace = useCallback(() => {
    const file = pendingModelFile
    setPendingModelFile(null)
    if (file) void replaceModel(file)
  }, [pendingModelFile, replaceModel])

  const cancelModelReplace = useCallback(() => {
    if (pendingModelFile) setStatus(`Kept ${modelName ?? 'the current model'} and its stickers`)
    setPendingModelFile(null)
  }, [pendingModelFile, modelName])

  /** Ask before New project when there is a model or stickers to lose. */
  const [newProjectAsked, setNewProjectAsked] = useState(false)

  /** Start over: no model and no stickers. Filaments and printer setup stay. */
  const newProject = useCallback(() => {
    if (modelUrl) URL.revokeObjectURL(modelUrl)
    setModelUrl(null)
    setModelName(null)
    setModelKind(null)
    setModelDataUrl(null)
    setPendingModelFile(null)
    setPendingProjectFile(null)
    setNewProjectAsked(false)
    setPrintUpState(null)
    setPrintSpinState(0)
    setPaint([])
    setPaintTool(null)
    setProjectExtensions(undefined)
    setProjectName(null)
    projectFontsRef.current = []
    setProjectFonts([])
    modelScaleRef.current = 1
    setModelScaleState(1)
    resetStickers([])
    setSelectedStickerId(null)
    clearPlacement()
    setMergeOffer(null)
    setViewResetToken((t) => t + 1)
    setStatus('New project · filaments and printer kept')
  }, [modelUrl, resetStickers, clearPlacement, setSelectedStickerId])

  /** New project, asking first ("Start a new project?") when there is work to lose. */
  const requestNewProject = useCallback(() => {
    if (modelUrl || stickersRef.current.length || projectFontsRef.current.length) setNewProjectAsked(true)
    else newProject()
  }, [modelUrl, newProject])

  const cancelNewProject = useCallback(() => setNewProjectAsked(false), [])

  /** Add filaments, as many as there is room for, in one undo step. */
  const addFilaments = useCallback((list: readonly Omit<Filament, 'id'>[]) => {
    const added: Filament[] = list.map((filament) => ({ ...filament, id: crypto.randomUUID() }))
    if (!added.length) return added
    recordSettings(`addFilament:${added[0]!.id}`)
    setFilaments((prev) => [...prev, ...added].slice(0, Math.max(prev.length, MAX_FILAMENTS)))
    commitStickers(
      (prev) =>
        prev.map((s) => ({
          ...s,
          maxColors: clampMaxColors(s.maxColors, Math.min(MAX_FILAMENTS, filamentSlotCount + added.length)),
        })),
      { record: false },
    )
    return added
  }, [filamentSlotCount, commitStickers, recordSettings])

  const addFilament = useCallback(
    (filament: Omit<Filament, 'id'>) => addFilaments([filament])[0]!,
    [addFilaments],
  )

  const updateFilament = useCallback(
    (id: string, patch: Partial<Filament>) => {
      // Typing a name or dragging a color is one undo step per field.
      recordSettings(`filament:${id}:${Object.keys(patch).sort().join(',')}`)
      setFilaments((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)))
    },
    [recordSettings],
  )

  /** Answer "update the project too?" after a saved spool changed. */
  const answerProjectSync = useCallback(
    (update: boolean) => {
      const sync = projectSync
      setProjectSync(null)
      if (!sync || !update) return
      recordSettings(`syncFilaments:${crypto.randomUUID()}`)
      setFilaments((prev) =>
        prev.map((f) => ({ ...f, ...sync.find((s) => s.filamentId === f.id)?.patch })),
      )
    },
    [projectSync, recordSettings],
  )

  const removeFilament = useCallback((id: string) => {
    if (filamentSlotCount <= 2) return
    recordSettings(`removeFilament:${id}`)
    setFilaments((prev) => {
      if (prev.length <= 2) return prev
      return prev.filter((f) => f.id !== id)
    })
    commitStickers(
      (prev) =>
        prev.map((s) => ({
          ...s,
          maxColors: clampMaxColors(s.maxColors, Math.max(2, filamentSlotCount - 1)),
        })),
      { record: false },
    )
    setBaseFilamentIdState((cur) => (cur === id ? null : cur))
  }, [filamentSlotCount, commitStickers, recordSettings])

  /** `fields`: what the sticker starts with besides the defaults (text, Choose colors settings…). */
  const beginPlaceSticker = useCallback((imageDataUrl: string, fields: Partial<Sticker> = {}) => {
    setFacePick(false)
    pendingImageRef.current = imageDataUrl
    pendingFieldsRef.current = fields
    setPendingFields(fields)
    repositionIdRef.current = null
    setPendingImage(imageDataUrl)
    setRepositionId(null)
    setPlaceMode(true)
    setStampSource(null)
    setMergeOffer(null)
    brushRef.current = DEFAULT_BRUSH
    setBrushState(DEFAULT_BRUSH)
    setSelectedStickerId(null)
    setStatus('Click the model to place the sticker — keep clicking to stamp more, Esc when done')
  }, [setStampSource, setSelectedStickerId])

  const beginRepositionSticker = useCallback((id: string) => {
    const sticker = stickersRef.current.find((s) => s.id === id)
    if (!sticker) return
    if (sticker.locked) {
      setStatus(`${sticker.name} is locked — unlock it to move it`)
      return
    }
    setFacePick(false)
    pendingImageRef.current = sticker.imageDataUrl
    repositionIdRef.current = id
    moveScaleRef.current = 1
    setMoveScaleState(1)
    setPendingImage(sticker.imageDataUrl)
    setRepositionId(id)
    setPlaceMode(true)
    setStampSource(null)
    setSelectedStickerIds([...targetsOf(id).filter((x) => x !== id), id])
    setStatus('Click the model to move the sticker')
  }, [setStampSource, targetsOf, setSelectedStickerIds])

  /**
   * Place sticker `id` at `next`, carrying the other selected (or grouped)
   * stickers along so they keep their layout around it. `resize` scales them
   * all, as Alt+scroll does mid-Move.
   */
  const moveWithSelection = useCallback(
    (
      list: Sticker[],
      id: string,
      next: Pick<Sticker, 'position' | 'normal' | 'rotation'> & Partial<Sticker>,
      resize = 1,
    ): { list: Sticker[]; left: number } => {
      const from = list.find((s) => s.id === id)
      if (!from) return { list, left: 0 }
      const others = new Set(targetsOf(id).filter((x) => x !== id))
      const geometry = geometryRef.current
      let left = 0
      const moved = list.map((s) => {
        if (s.id === id) return { ...s, ...next }
        if (!others.has(s.id) || s.locked) return s
        const to = { position: next.position, normal: next.normal, rotation: next.rotation }
        const spot = geometry ? surfaceMoves.followMove(geometry, s, { from, to }) : null
        if (!spot) {
          left++
          return s
        }
        return { ...s, ...spot, ...scaledSize(s, resize) }
      })
      return { list: moved, left }
    },
    [targetsOf],
  )

  const leftBehind = (n: number) =>
    n ? ` · ${n} stayed put: no surface there for ${n === 1 ? 'it' : 'them'}` : ''

  /** Drop a sticker dragged across the view onto a new spot: one undo step. */
  const dropSticker = useCallback(
    (id: string, hit: { position: [number, number, number]; normal: [number, number, number]; up?: [number, number, number] }) => {
      const sticker = stickersRef.current.find((s) => s.id === id)
      if (!sticker || sticker.locked) return
      const moved = moveWithSelection(stickersRef.current, id, movedSticker(sticker, hit, hit.up, 1, autoAlign))
      commitStickers(() => moved.list)
      // The dragged one leads, with the rest still selected.
      const rest = targetsOf(id).filter((x) => x !== id)
      setSelectedStickerIds([...rest, id])
      setStatus(`Sticker moved${leftBehind(moved.left)}`)
    },
    [commitStickers, autoAlign, moveWithSelection, targetsOf, setSelectedStickerIds],
  )

  const placeStickerAt = useCallback(
    (hit: {
      position: [number, number, number]
      normal: [number, number, number]
      /** Model up axis: new stickers stand upright on it, moves keep their spin. */
      up?: [number, number, number]
      /** Default edge (mm) for new stickers on this model. */
      size?: number
      /** Image width / height for new stickers. */
      aspect?: number
    }) => {
      const movingId = repositionIdRef.current
      if (movingId) {
        const moving = stickersRef.current.find((s) => s.id === movingId)
        if (!moving) return
        const scale = moveScaleRef.current
        const moved = moveWithSelection(
          stickersRef.current,
          movingId,
          movedSticker(moving, hit, hit.up, scale, autoAlign),
          scale,
        )
        commitStickers(() => moved.list)
        clearPlacement()
        setStatus(`Sticker moved${leftBehind(moved.left)}`)
        return
      }
      const image = pendingImageRef.current
      if (!image) return
      const names = stickersRef.current.map((s) => s.name)
      // Later stamps copy the last one's settings (mode, mapping, colors,
      // flips…); size and spin come from the brush.
      const template = stampTemplate(
        stickersRef.current,
        stampSourceIdRef.current,
        stampSnapshotRef.current,
      )
      const base = placedStickerBase(template, image, pendingFieldsRef.current, filaments.length, nozzleMm)
      const sticker: Sticker = {
        ...base,
        id: crypto.randomUUID(),
        name: nextStickerName(names),
        position: hit.position,
        normal: hit.normal,
        ...stampPlacement(
          brushRef.current,
          hit,
          template ? template.width / template.height : hit.aspect,
        ),
      }
      commitStickers((prev) => [...prev, sticker])
      setSelectedStickerId(sticker.id)
      const count = stampCountRef.current + 1
      const runIds = [...stampRunIdsRef.current, sticker.id]
      setStampSource(sticker, count)
      stampRunIdsRef.current = runIds
      setStatus(
        count === 1
          ? 'Sticker placed — click again to stamp another, Esc or Done to finish'
          : `Stamped ${count} — click to stamp another, Esc or Done to finish`,
      )
    },
    [filaments.length, nozzleMm, commitStickers, clearPlacement, setStampSource, autoAlign, moveWithSelection, setSelectedStickerId],
  )

  /**
   * Live sticker edits. Pass `{ record: true }` for discrete actions
   * (mode change, wrap, etc.). Sliders should call `checkpointHistory`
   * once on pointer-down, then update with the default (no record) so
   * undo restores the pre-drag state in one step.
   */
  const updateSticker = useCallback(
    (id: string, patch: Partial<Sticker>, opts?: { record?: boolean }) => {
      const targets = targetsOf(id)
      commitStickers(
        (prev) => applyStickerPatch(prev, id, patch, targets),
        { record: opts?.record === true },
      )
    },
    [commitStickers, targetsOf],
  )

  /**
   * Save the current state as an undo step before a live edit (slider drag,
   * typing). Repeats of the newest step are skipped, and undo skips steps
   * that match the current state, so a checkpoint with no edit after it
   * costs nothing. Redo is kept until something actually changes.
   */
  const checkpointHistory = useCallback(() => {
    pastRef.current = pushEntry(pastRef.current, snapshotEntry())
    lastSettingsStepRef.current = null
    syncHistoryFlags()
  }, [syncHistoryFlags, snapshotEntry])

  /** Delete these stickers. Locked ones stay. */
  const removeStickers = useCallback(
    (ids: readonly string[]) => {
      const list = stickersRef.current
      const gone = new Set(list.filter((s) => ids.includes(s.id) && !s.locked).map((s) => s.id))
      if (!gone.size) {
        const locked = list.find((s) => ids.includes(s.id))
        if (locked) setStatus(`${locked.name} is locked — unlock it to delete it`)
        return
      }
      commitStickers((prev) => dropSingletonGroups(prev.filter((s) => !gone.has(s.id))))
      keepSelected(stickersRef.current)
      if (repositionIdRef.current && gone.has(repositionIdRef.current)) clearPlacement()
      setStatus(gone.size === 1 ? 'Sticker deleted' : `Deleted ${gone.size} stickers`)
    },
    [commitStickers, clearPlacement, keepSelected],
  )

  const clearStickers = useCallback(() => {
    if (!stickersRef.current.length) return
    // Locked stickers stay: that's what the lock is for.
    const kept = stickersRef.current.filter((s) => s.locked)
    commitStickers(() => dropSingletonGroups(kept))
    keepSelected(kept)
    clearPlacement()
    setStatus(
      kept.length
        ? `Cleared unlocked stickers · kept ${kept.length} locked`
        : 'Cleared all stickers',
    )
  }, [commitStickers, clearPlacement, keepSelected])

  /** Show or hide a sticker, and the rest of the selection or group, in the 3D view (still exported). */
  const setStickerHidden = useCallback(
    (id: string, hidden: boolean) => {
      const sticker = stickersRef.current.find((s) => s.id === id)
      if (!sticker) return
      const n = targetsOf(id).length
      updateSticker(id, { hidden: hidden || undefined }, { record: true })
      if (hidden && repositionIdRef.current === id) clearPlacement()
      const what = n > 1 ? `${n} stickers` : sticker.name
      setStatus(hidden ? `${what} hidden in the view — still exported` : `${what} shown`)
    },
    [updateSticker, clearPlacement, targetsOf],
  )

  /** Lock a sticker, and the rest of the selection or group: no clicks in the view, moves, edits or deletes. */
  const setStickerLocked = useCallback(
    (id: string, locked: boolean) => {
      const sticker = stickersRef.current.find((s) => s.id === id)
      if (!sticker) return
      const n = targetsOf(id).length
      updateSticker(id, { locked: locked || undefined }, { record: true })
      if (locked && repositionIdRef.current === id) clearPlacement()
      const what = n > 1 ? `${n} stickers` : sticker.name
      setStatus(locked ? `${what} locked` : `${what} unlocked`)
    },
    [updateSticker, clearPlacement, targetsOf],
  )

  /**
   * Print the cells the match gave color `from` in color `to`
   * instead (recipe keys); `to` null goes back to the automatic match.
   */
  const setColorPin = useCallback(
    (id: string, from: string, to: string | null) => {
      const sticker = stickersRef.current.find((s) => s.id === id)
      if (!sticker) return
      updateSticker(id, { colorPins: withColorPin(sticker.colorPins, from, to) }, { record: true })
      setStatus(to && to !== from ? 'Color pinned' : 'Color back to automatic')
    },
    [updateSticker],
  )

  /** Give one color of a sticker its own height: mm, 0 to skip it, null for the Thickness. */
  const setColorHeight = useCallback(
    (id: string, key: string, mm: number | null, otherKeys: readonly string[]) => {
      const sticker = stickersRef.current.find((s) => s.id === id)
      if (!sticker) return
      updateSticker(id, withColorHeight(sticker, key, mm, otherKeys), { record: true })
      setStatus(mm === 0 ? 'Color skipped' : 'Color height set')
    },
    [updateSticker],
  )

  const clearColorPins = useCallback(
    (id: string) => {
      updateSticker(id, { colorPins: undefined }, { record: true })
      setStatus('All colors back to automatic')
    },
    [updateSticker],
  )

  /**
   * Print a whole single-color sticker in one filament (null: back to the
   * automatic match). Its color pins are cleared: they no longer apply.
   */
  const setStickerSolidFilament = useCallback(
    (id: string, filamentId: string | null) => {
      const sticker = stickersRef.current.find((s) => s.id === id)
      if (!sticker) return
      if (sticker.locked) {
        setStatus(`${sticker.name} is locked — unlock it to change its color`)
        return
      }
      updateSticker(
        id,
        {
          solidFilamentId: filamentId ?? undefined,
          colorPins: filamentId ? undefined : sticker.colorPins,
          colorHeights: filamentId ? undefined : sticker.colorHeights,
        },
        { record: true },
      )
    },
    [updateSticker],
  )

  /**
   * Duplicate a sticker, or the whole selection it is in, beside the original
   * with the same layout. Copies of a group form a new group; a copy of one
   * member alone joins its group.
   */
  const duplicateSticker = useCallback(
    (id: string) => {
      const list = stickersRef.current
      const src = list.find((s) => s.id === id)
      if (!src) return
      const picked = new Set(targetsOf(id))
      const sources = list.filter((s) => picked.has(s.id))
      const geometry = geometryRef.current
      // Room for the whole selection, measured about the lead.
      const reach = (axis: 'width' | 'height') =>
        Math.max(
          src[axis],
          ...sources.map((s) => Math.hypot(...src.position.map((v, i) => v - s.position[i]!)) + src[axis]),
        )
      const spot = geometry
        ? surfaceMoves.duplicateSpot(geometry, { ...src, width: reach('width'), height: reach('height') })
        : null
      const perGroup = new Map<string, number>()
      for (const s of sources) if (s.groupId) perGroup.set(s.groupId, (perGroup.get(s.groupId) ?? 0) + 1)
      const newGroups = new Map<string, string>()
      const names = list.map((s) => s.name)
      const ids = new Map<string, string>()
      const copies = sources.map((s): Sticker => {
        const whole = s.groupId && perGroup.get(s.groupId)! > 1
        if (whole && !newGroups.has(s.groupId!)) newGroups.set(s.groupId!, crypto.randomUUID())
        const joins = !!s.groupId && !whole
        const name = joins ? s.name : copyStickerName(s.name, names)
        names.push(name)
        const place =
          spot && geometry
            ? s.id === id
              ? spot
              : surfaceMoves.followMove(geometry, s, { from: src, to: spot })
            : null
        const copy: Sticker = {
          ...s,
          id: crypto.randomUUID(),
          name,
          groupId: whole ? newGroups.get(s.groupId!) : s.groupId,
          position: [...s.position] as [number, number, number],
          normal: [...s.normal] as [number, number, number],
          // A copy is for editing: it starts unlocked and visible.
          locked: undefined,
          hidden: undefined,
          // The painted area is a spot on the model; the copy is somewhere else.
          area: undefined,
          ...place,
        }
        ids.set(s.id, copy.id)
        return copy
      })
      commitStickers((prev) => {
        // After the last original, or after its group when a copy joins one.
        const ends = sources.map((s) => prev.findIndex((x) => x.id === lastInGroup(prev, s.id)))
        const next = [...prev]
        next.splice(Math.max(...ends) + 1, 0, ...copies)
        return next
      })
      const lead = ids.get(id)!
      setSelectedStickerIds([...copies.map((c) => c.id).filter((c) => c !== lead), lead])
      const done =
        copies.length > 1
          ? `Duplicated ${copies.length} stickers`
          : src.groupId
            ? 'Copy added to the group'
            : 'Sticker duplicated'
      if (spot || !geometry) {
        setStatus(done)
        return
      }
      // No room beside it: let the person say where it goes.
      beginRepositionSticker(lead)
      setStatus(`${done}. On top of the original: click the model where it should go`)
    },
    [commitStickers, beginRepositionSticker, targetsOf, setSelectedStickerIds],
  )

  /** The sticker to move by nudge, center or typed position, and the mesh to move it on. */
  const movable = useCallback((id: string) => {
    const sticker = stickersRef.current.find((s) => s.id === id)
    const geometry = geometryRef.current
    if (!sticker || !geometry) return null
    if (sticker.locked) {
      notify(`${sticker.name} is locked — unlock it to move it`)
      return null
    }
    return { sticker, geometry }
  }, [notify])

  const placeOn = useCallback(
    (
      id: string,
      patch: Pick<Sticker, 'position' | 'normal' | 'rotation'> & Partial<Sticker>,
      message: string,
      opts?: { record?: boolean },
      resize = 1,
    ) => {
      const moved = moveWithSelection(stickersRef.current, id, patch, resize)
      commitStickers(() => moved.list, opts)
      setStatus(`${message}${leftBehind(moved.left)}`)
    },
    [commitStickers, moveWithSelection],
  )

  /** Move `dx` mm to the image's right and `dy` mm toward its top. */
  const nudgeSticker = useCallback(
    (id: string, dx: number, dy: number) => {
      const m = movable(id)
      if (!m) return
      const to = surfaceMoves.slideSticker(m.geometry, m.sticker, dx, dy)
      // Mid-Move, a size set with Alt+scroll goes with the first nudge.
      const scale = repositionIdRef.current === id ? moveScaleRef.current : 1
      if (to) {
        placeOn(id, { ...to, ...scaledSize(m.sticker, scale) }, `Moved ${Math.hypot(dx, dy)} mm`, undefined, scale)
        if (scale !== 1) {
          moveScaleRef.current = 1
          setMoveScaleState(1)
        }
      }
      else notify('No surface that way')
    },
    [movable, placeOn, notify],
  )

  /**
   * Send a sticker to typed coordinates, or the surface nearest them. False when
   * it stays where it is, so the caller knows no undo step was recorded.
   */
  const positionSticker = useCallback(
    (id: string, point: [number, number, number], opts?: { record?: boolean }) => {
      const m = movable(id)
      if (!m) return false
      const to = surfaceMoves.moveStickerTo(m.geometry, m.sticker, point)
      if (!to) {
        notify('No surface there')
        return false
      }
      const before = stickersRef.current
      placeOn(id, to, 'Sticker moved', opts)
      return stickersRef.current !== before
    },
    [movable, placeOn, notify],
  )

  /** Use a separate grayscale image as the sticker's Relief height map. */
  const setStickerReliefMap = useCallback(
    async (id: string, file: File) => {
      const dataUrl = await fileToStickerDataUrl(file)
      const sticker = stickersRef.current.find((s) => s.id === id)
      if (!sticker) return
      // The map is lined up with this picture: other pictures keep theirs.
      updateSticker(
        id,
        { relief: { ...(sticker.relief ?? {}), source: 'image', imageDataUrl: dataUrl } },
        { record: true },
      )
      setStatus('Relief map set')
    },
    [updateSticker],
  )

  const replaceStickerImage = useCallback(
    async (id: string, file: File) => {
      const dataUrl = await fileToStickerDataUrl(file)
      const img = await loadImage(dataUrl)
      const w = img.naturalWidth || img.width
      const h = img.naturalHeight || img.height
      // Keep the sticker's longer edge but take the new image's proportions.
      const targets = targetsOf(id)
      commitStickers((prev) => {
        const ids = samePicture(prev, id, targets)
        return prev.map((s) =>
          ids.has(s.id)
            ? {
                ...s,
                imageDataUrl: dataUrl,
                // A new image: it is no longer drawn from text, a code or a pattern.
                text: undefined,
                qr: undefined,
                pattern: undefined,
                ...(w > 0 && h > 0 ? sizeForAspect(Math.max(s.width, s.height), w / h) : {}),
              }
            : s,
        )
      })
      setStatus('Sticker image replaced')
    },
    [commitStickers, targetsOf],
  )

  /** Save a font file in the project; resolves with its name there. */
  const addProjectFont = useCallback(
    async (file: File): Promise<string> => {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const dataUrl = bytesToDataUrl(bytes, fontMimeType(file.name))
      // Refuses a file that isn't a font before it gets into the project.
      await loadProjectFont({ name: fontBaseName(file.name), dataUrl })
      const added = withProjectFont(projectFontsRef.current, file.name, dataUrl)
      projectFontsRef.current = added.fonts
      setProjectFonts(added.fonts)
      commitStickers((prev) => adoptProjectFont(prev, file.name, added.name), { record: false })
      setStatus(`Saved “${added.name}” to the project`)
      return added.name
    },
    [commitStickers],
  )

  /** Stickers drawn with it keep their picture; only redrawing needs the file. */
  const removeProjectFont = useCallback((name: string) => {
    projectFontsRef.current = projectFontsRef.current.filter((f) => f.name !== name)
    setProjectFonts(projectFontsRef.current)
    setStatus(`Removed “${name}” from the project`)
  }, [])

  /** Redraw a text sticker (and the selected ones showing the same) from new text, font or color. */
  const updateStickerText = useCallback(
    async (id: string, text: StickerText, fontFamily: string, filamentId: string | null) => {
      const options = { ...text, fontFamily }
      await ensureTextStickerFont(options)
      const next = drawTextSticker(options)
      const img = await loadImage(next.dataUrl)
      const w = img.naturalWidth || img.width
      const h = img.naturalHeight || img.height
      // Keep the letters the same size: the sticker grows with its image.
      const sticker = stickersRef.current.find((s) => s.id === id)
      if (!sticker) return
      const old = await loadImage(sticker.imageDataUrl)
      const oldH = old.naturalHeight || old.height
      const oldOptions = { ...(sticker.text ?? text), fontFamily }
      const fontPx = textFontPx(oldOptions, old.naturalWidth || old.width, oldH)
      const grow = redrawnHeightScale({ height: oldH, fontPx }, next)
      const targets = targetsOf(id)
      commitStickers((prev) => {
        const ids = samePicture(prev, id, targets)
        return prev.map((s) =>
          ids.has(s.id)
            ? {
                ...s,
                imageDataUrl: next.dataUrl,
                text,
                solidFilamentId: filamentId ?? undefined,
                colorPins: filamentId ? undefined : s.colorPins,
                colorHeights: filamentId ? undefined : s.colorHeights,
                ...(w > 0 && h > 0 ? sizeKeepingHeight(s.height * grow, w / h) : {}),
              }
            : s,
        )
      })
      setStatus('Text sticker redrawn')
    },
    [commitStickers, targetsOf],
  )

  const flipSelectedSticker = useCallback(
    async (axes: { horizontal?: boolean; vertical?: boolean }) => {
      const id = selectedStickerId
      const sticker = stickersRef.current.find((s) => s.id === id)
      if (!sticker) return
      const next = await flipImageDataUrl(sticker.imageDataUrl, axes)
      // A separate relief map flips with the picture, so it stays lined up.
      const map = sticker.relief?.imageDataUrl
      const relief =
        sticker.relief && map ? { ...sticker.relief, imageDataUrl: await flipImageDataUrl(map, axes) } : undefined
      const targets = targetsOf(sticker.id)
      commitStickers((prev) =>
        applyStickerPatch(prev, sticker.id, { imageDataUrl: next, pattern: undefined, ...(relief ? { relief } : {}) }, targets),
      )
      setStatus(
        axes.horizontal && axes.vertical
          ? 'Flipped both axes'
          : axes.horizontal
            ? 'Flipped horizontal'
            : 'Flipped vertical',
      )
    },
    [selectedStickerId, commitStickers, targetsOf],
  )

  /**
   * Done in the Edit image dialog: the sliders and the crop as one undo step,
   * for the sticker and the selected ones showing the same picture. The crop cuts the image itself (as Flip
   * does) and shrinks each copy's W and H by the same fractions, so what
   * stays of the image keeps its size on the model.
   */
  const editStickerImage = useCallback(
    async (
      id: string,
      edit: { adjust: ImageAdjust | undefined; crop: CropRect; orient: ImageOrient; drop: DropColor | null },
    ) => {
      const sticker = stickersRef.current.find((s) => s.id === id)
      if (!sticker) return
      const adjust = normalizeAdjust(edit.adjust)
      // Turn, drop and crop change the image itself, in one pass (see editImageDataUrl).
      const image = await editImageDataUrl(sticker.imageDataUrl, {
        orient: edit.orient,
        drop: edit.drop,
        crop: edit.crop,
      })
      // A separate relief map turns and crops with the picture (the dropped
      // color is the picture's alone), so it stays lined up.
      const map = sticker.relief?.imageDataUrl
      const mapEdit =
        image && map
          ? await editImageDataUrl(map, { orient: edit.orient, drop: null, crop: edit.crop }, { mayBeBlank: true })
          : null
      const sideways = isSideways(edit.orient)
      // Done with nothing changed isn't an edit: no undo step, no status.
      if (!image && JSON.stringify(adjust ?? null) === JSON.stringify(normalizeAdjust(sticker.adjust) ?? null)) return
      const targets = targetsOf(id)
      commitStickers((prev) => {
        const ids = samePicture(prev, id, targets)
        return prev.map((s) => {
          if (!ids.has(s.id)) return s
          if (!image) return { ...s, adjust }
          // A quarter turn swaps W and H, so the turned picture keeps its size on the model.
          const turned = sideways ? { width: s.height, height: s.width } : { width: s.width, height: s.height }
          return {
            ...s,
            adjust,
            imageDataUrl: image.dataUrl,
            pattern: undefined,
            ...(mapEdit && s.relief?.imageDataUrl ? { relief: { ...s.relief, imageDataUrl: mapEdit.dataUrl } } : {}),
            ...(image.fw < 1 || image.fh < 1 ? croppedStickerSize(turned, image.fw, image.fh) : turned),
          }
        })
      })
      const did: string[] = []
      if (edit.orient.turns || edit.orient.flipped) did.push(edit.orient.turns ? 'turned' : 'flipped')
      if (image && image.cleared > 0) did.push('color dropped')
      if (image && (image.fw < 1 || image.fh < 1)) did.push('cropped')
      if (adjust) did.push('adjusted')
      setStatus(did.length ? `Image ${did.join(', ').replace(/, ([^,]*)$/, ' and $1')}` : 'Image edits cleared')
    },
    [commitStickers, targetsOf],
  )

  /** `edges`: the light background touching the image's edges; `all`: every near-white pixel. */
  const dropBackgroundOnSelected = useCallback(async (mode: 'edges' | 'all' = 'edges') => {
    const id = selectedStickerId
    const sticker = stickersRef.current.find((s) => s.id === id)
    if (!sticker) return
    const { dataUrl, cleared } = await dropLightBackground(sticker.imageDataUrl, { mode })
    if (cleared === 0) {
      setStatus(
        mode === 'all'
          ? 'No near-white pixels to drop'
          : 'No light background touching the image edges to drop',
      )
      return
    }
    const targets = targetsOf(sticker.id)
    commitStickers((prev) => applyStickerPatch(prev, sticker.id, { imageDataUrl: dataUrl, pattern: undefined }, targets))
    setStatus(mode === 'all' ? 'Dropped all near-white pixels' : 'Dropped light background')
  }, [selectedStickerId, commitStickers, targetsOf])

  const flattenColorsOnSelected = useCallback(async () => {
    const id = selectedStickerId
    const sticker = stickersRef.current.find((s) => s.id === id)
    if (!sticker) return
    const next = await flattenImageColors(sticker.imageDataUrl)
    const targets = targetsOf(sticker.id)
    commitStickers((prev) => applyStickerPatch(prev, sticker.id, { imageDataUrl: next, pattern: undefined }, targets))
    setStatus('Flattened to solid colors with hard edges')
  }, [selectedStickerId, commitStickers, targetsOf])

  const beginPlaceTextSticker = useCallback(
    async (text: StickerText, fontFamily: string, filamentId: string | null) => {
      const options: TextStickerOptions = { ...text, fontFamily }
      await ensureTextStickerFont(options)
      const dataUrl = renderTextSticker(options)
      beginPlaceSticker(dataUrl, { text, ...(filamentId ? { solidFilamentId: filamentId } : {}) })
      setStatus('Click the model to place the text sticker')
    },
    [beginPlaceSticker],
  )

  const beginPlaceQrSticker = useCallback(
    (qr: StickerQr) => {
      // Big enough that the squares print, to start with.
      const side = qrSide(qr)
      const size = clampBrushSize(Math.ceil(side * qrMinModuleMm(nozzleMm)))
      beginPlaceSticker(renderQr(qr), {
        qr,
        // Hard squares: nothing merged or smoothed, and several cells to each.
        speckMm2: 0,
        cellMm: qrCellMm(size / side, nozzleMm),
      })
      brushRef.current = { ...brushRef.current, size }
      setBrushState(brushRef.current)
      setStatus('Click the model to place the QR code')
    },
    [beginPlaceSticker, nozzleMm],
  )

  const updateStickerQr = useCallback(
    (id: string, qr: StickerQr) => {
      const imageDataUrl = renderQr(qr)
      const targets = targetsOf(id)
      commitStickers((prev) => applyStickerPatch(prev, id, { qr, imageDataUrl }, targets))
      setStatus('QR code redrawn')
    },
    [commitStickers, targetsOf],
  )

  const beginPlacePatternSticker = useCallback(
    async (pattern: StickerPattern) => {
      if (pattern.tileDataUrl) await loadTile(pattern.tileDataUrl)
      // Drawn again at its real size as it is placed.
      const dataUrl = renderPattern(pattern, 20, 20)
      if (!dataUrl) throw new Error('Choose a picture to repeat')
      beginPlaceSticker(dataUrl, { pattern })
      // Big enough to read as a pattern: four repeats, not the model's usual sticker size.
      brushRef.current = { ...brushRef.current, size: clampBrushSize(pattern.tileMm * 4) }
      setBrushState(brushRef.current)
      setStatus('Click the model to place the pattern')
    },
    [beginPlaceSticker],
  )

  const updateStickerPattern = useCallback(
    async (id: string, pattern: StickerPattern) => {
      if (pattern.tileDataUrl) await loadTile(pattern.tileDataUrl)
      const targets = targetsOf(id)
      commitStickers((prev) => applyStickerPatch(prev, id, { pattern }, targets))
      setStatus('Pattern redrawn')
    },
    [commitStickers, targetsOf],
  )

  // Pictures that repeat are read as soon as a sticker uses one, so resizing it can redraw at once.
  useEffect(() => {
    for (const s of stickers) {
      if (s.pattern?.tileDataUrl) void loadTile(s.pattern.tileDataUrl).catch(() => undefined)
    }
  }, [stickers])

  /** Brush and fill settings stay as they were between uses. */
  const toolDefaults = (cur: PaintTool | null) => ({
    mode: cur?.mode ?? ('brush' as const),
    radiusMm: cur?.radiusMm ?? DEFAULT_AREA_BRUSH_MM,
    fillDeg: cur?.fillDeg ?? DEFAULT_FILL_ANGLE_DEG,
    wireframe: cur?.wireframe ?? true,
    erase: false,
    filamentId: cur?.filamentId,
  })

  const startAreaPaint = useCallback((id: string) => {
    setPaintTool((cur) => ({ ...toolDefaults(cur), target: 'area', id }))
    setStatus('Paint on the model where this sticker may go, Esc when done')
  }, [])

  const startModelPaint = useCallback(() => {
    clearPlacement()
    setPaintTool((cur) => ({ ...toolDefaults(cur), target: 'model' }))
    setStatus('Pick a filament and paint on the model, Esc when done')
  }, [clearPlacement])

  const stopPaint = useCallback(() => setPaintTool(null), [])

  const updatePaintTool = useCallback(
    (patch: Partial<Pick<PaintTool, 'mode' | 'radiusMm' | 'fillDeg' | 'erase' | 'filamentId' | 'wireframe' | 'loopEdge'>>) => {
      // A picked loop belongs to Fill.
      setPaintTool((cur) => (cur ? { ...cur, ...patch, ...(patch.mode === 'brush' ? { loopEdge: undefined } : {}) } : cur))
    },
    [],
  )

  /** A double-clicked edge: its loop, or null when it closes nothing off. */
  const pickLoop = useCallback((edge: LoopEdge | null) => {
    setPaintTool((cur) => (cur ? { ...cur, loopEdge: edge ?? undefined } : cur))
    setStatus(
      edge
        ? 'Loop picked: move to a side of it and click to fill, Esc to cancel'
        : 'That edge doesn’t close off an area',
    )
  }, [])

  /** Alt+scroll while painting: the fill's edge angle, or the brush's size. */
  const wheelPaint = useCallback((deltaY: number) => {
    setPaintTool((cur) => {
      if (!cur) return cur
      return cur.mode === 'fill'
        ? { ...cur, fillDeg: fillAngleAfterWheel(cur.fillDeg, deltaY) }
        : { ...cur, radiusMm: areaBrushAfterWheel(cur.radiusMm, deltaY) }
    })
  }, [])

  /** The tool as shown and painted with: scrolling leaves fractions behind. */
  const toolInUse = useMemo(
    () => paintTool && { ...paintTool, radiusMm: Math.round(paintTool.radiusMm * 10) / 10, fillDeg: Math.round(paintTool.fillDeg) },
    [paintTool],
  )

  /** Replace the model's paint, as part of the current undo step. */
  const setPaintNow = useCallback((next: ModelDab[]) => {
    settingsRef.current = { ...settingsRef.current, paint: next }
    futureRef.current = []
    setPaint(next)
  }, [])

  /** The filament the model brush paints with: the one picked, else one that shows. */
  const paintFilamentId =
    filaments.find((f) => f.id === paintTool?.filamentId)?.id ??
    (filaments.find((f) => f.id !== resolvedBaseFilamentId) ?? filaments[0])?.id

  /** One dab of the brush, or one fill; a whole stroke is one undo step. */
  const paintAt = useCallback(
    (center: [number, number, number], strokeStart: boolean) => {
      if (!paintTool) return
      // A picked loop is filled once.
      if (paintTool.loopEdge) setPaintTool((cur) => (cur ? { ...cur, loopEdge: undefined } : cur))
      const stroke = <D extends PaintDab & { filamentId?: string }>(dabs: D[], dab: D, start: boolean) =>
        start ? withDab(dabs, dab) : extendStroke(dabs, dab)
      const step = {
        center,
        ...(paintTool.mode === 'brush'
          ? { radiusMm: Math.round(paintTool.radiusMm * 10) / 10 }
          : paintTool.loopEdge
            ? { loopEdge: paintTool.loopEdge }
            : { fillDeg: Math.round(paintTool.fillDeg) }),
        ...(paintTool.erase ? { erase: true } : {}),
      }
      if (paintTool.target === 'model') {
        const cur = settingsRef.current.paint
        // There is nothing to take away from until something is painted.
        if (paintTool.erase && !cur.length) return
        const next = stroke(cur, paintTool.erase ? step : { ...step, filamentId: paintFilamentId }, strokeStart)
        if (strokeStart) checkpointHistory()
        if (next) setPaintNow(next)
        return
      }
      const sticker = stickersRef.current.find((s) => s.id === paintTool.id)
      if (!sticker || sticker.locked) return
      if (paintTool.erase && !sticker.area?.length) return
      const area = stroke<PaintDab>(sticker.area ?? [], step, strokeStart)
      if (strokeStart) checkpointHistory()
      if (area) updateSticker(sticker.id, { area })
    },
    [paintTool, paintFilamentId, checkpointHistory, setPaintNow, updateSticker],
  )

  const clearPaintedArea = useCallback(
    (id: string) => {
      updateSticker(id, { area: undefined }, { record: true })
      setStatus('Painted area cleared: the whole sticker prints')
    },
    [updateSticker],
  )

  /** A pattern over the whole model in the brush's filament, in place of any before it. */
  const coverWithPattern = useCallback(
    (pattern: ModelPattern) => {
      if (!paintFilamentId) return
      checkpointHistory()
      const kept = settingsRef.current.paint.filter((d) => !d.pattern)
      setPaintNow([...kept, { center: [0, 0, 0], pattern, filamentId: paintFilamentId }])
      setStatus('Pattern painted over the model')
    },
    [paintFilamentId, checkpointHistory, setPaintNow],
  )

  const clearModelPaint = useCallback(() => {
    if (!settingsRef.current.paint.length) return
    checkpointHistory()
    setPaintNow([])
    setStatus('Model paint cleared')
  }, [checkpointHistory, setPaintNow])

  /** An added image opens the color pick first (Choose colors). */
  const beginPlaceImageFile = useCallback(async (file: File) => {
    // The buttons are disabled with no model; drop and paste come here too.
    if (!modelUrl) {
      notify(OPEN_MODEL_FIRST)
      return
    }
    const dataUrl = await fileToStickerDataUrl(file)
    setColourPickImage(dataUrl)
    setStatus('Choose how the sticker’s colors print, then place it')
  }, [modelUrl, notify])

  /** Color pick: place the image with these settings, or (null) close it without placing. */
  const finishColourPick = useCallback(
    (settings: ColourPreviewSettings | null) => {
      const image = colourPickImage
      setColourPickImage(null)
      if (!image) return
      if (!settings) {
        setStatus(null)
        return
      }
      beginPlaceSticker(image, settings ?? {})
    },
    [colourPickImage, beginPlaceSticker],
  )

  /** Reorder stack: later list index = on top. delta −1 = send toward bottom. */
  const moveSticker = useCallback(
    (id: string, delta: number) => {
      const targets = targetsOf(id)
      commitStickers((prev) => moveRows(prev, targets, delta))
      setStatus(delta > 0 ? 'Moved sticker toward top of stack' : 'Moved sticker toward bottom of stack')
    },
    [commitStickers, targetsOf],
  )

  const setStickerMode = useCallback(
    (id: string, mode: StickerMode) => {
      // Raise and the TD match share one thickness: keep both fields equal.
      const sticker = stickersRef.current.find((s) => s.id === id)
      updateSticker(
        id,
        {
          mode: normalizeStickerMode(mode),
          ...(sticker ? thicknessPatch(stickerThicknessMm(sticker)) : {}),
        },
        { record: true },
      )
    },
    [updateSticker],
  )

  /** Merge these stickers into one group; false when there is nothing to merge. */
  const mergeStickers = useCallback(
    (ids: string[]) => {
      const live = ids.filter((id) => stickersRef.current.some((s) => s.id === id))
      setMergeOffer(null)
      if (live.length < 2) return false
      commitStickers((prev) => mergeIntoGroup(prev, live, crypto.randomUUID()))
      setSelectedStickerIds(live.toReversed())
      return true
    },
    [commitStickers, setSelectedStickerIds],
  )

  /** Click a sticker in the view or the list: its group, and with `toggle` add or remove it. */
  const selectSticker = useCallback(
    (id: string, toggle = false) => {
      setSelectedStickerIds(clickSelection(stickersRef.current, selectionRef.current, id, toggle))
    },
    [setSelectedStickerIds],
  )

  /** Select one sticker alone, even in a group; `toggle` adds or removes just it. */
  const selectMember = useCallback(
    (id: string, toggle = false) => {
      const rest = selectionRef.current.filter((x) => x !== id)
      const had = rest.length !== selectionRef.current.length
      setSelectedStickerIds(!toggle ? [id] : had ? rest : [...rest, id])
    },
    [setSelectedStickerIds],
  )

  const selectAllStickers = useCallback(() => {
    setSelectedStickerIds(stickersRef.current.filter((s) => !s.locked).map((s) => s.id))
  }, [setSelectedStickerIds])

  /** Select every sticker showing the selected one's picture. */
  const selectCopies = useCallback(() => {
    const lead = selectionRef.current.at(-1)
    if (!lead) return
    const list = stickersRef.current
    const ids = copyIds(list, lead).filter((id) => !list.find((s) => s.id === id)!.locked)
    setSelectedStickerIds(ids)
    setStatus(`Selected ${ids.length} sticker${ids.length === 1 ? '' : 's'} with this image`)
  }, [setSelectedStickerIds])

  /** Group the selected stickers. They keep their own settings. */
  const groupSelected = useCallback(() => {
    const list = stickersRef.current
    const ids = withGroups(list, selectionRef.current)
    if (!canGroup(list, ids) || list.some((s) => ids.includes(s.id) && s.locked)) return
    const lead = selectionRef.current.at(-1)!
    commitStickers((prev) => mergeIntoGroup(prev, ids, crypto.randomUUID()))
    setSelectedStickerIds([...ids.filter((id) => id !== lead), lead])
    setStatus(`Grouped ${ids.length} stickers`)
  }, [commitStickers, setSelectedStickerIds])

  /** Align or evenly space the selected stickers, on the face of the one clicked last. */
  const arrangeSelected = useCallback(
    (how: surfaceMoves.Arrange) => {
      const list = stickersRef.current
      const geometry = geometryRef.current
      const lead = list.find((s) => s.id === selectionRef.current.at(-1))
      if (!geometry || !lead) return
      const picked = list.filter((s) => selectionRef.current.includes(s.id))
      const units = arrangeUnits(picked)
      const anchor = units.findIndex((u) => u.some((s) => s.id === lead.id))
      // A locked sticker holds still, but is still something to align to.
      const { places, skipped } = surfaceMoves.arrangeStickers(geometry, units, anchor, lead, how)
      for (const s of picked) if (s.locked) places.delete(s.id)
      const note = skipped ? ` · ${skipped} left: on another side of the model` : ''
      if (!places.size) {
        setStatus(`Nothing to move${note}`)
        return
      }
      commitStickers((prev) => prev.map((s) => ({ ...s, ...places.get(s.id) })))
      const done = how.startsWith('spread') ? 'Spaced evenly' : 'Aligned'
      setStatus(`${done}${note}`)
    },
    [commitStickers],
  )

  /** Answer the merge offer from the last stamp run. */
  const resolveMergeOffer = useCallback(
    (merge: boolean, remember = false) => {
      const ids = (mergeOffer ?? []).filter((id) => stickersRef.current.some((s) => s.id === id))
      if (remember) {
        const pref: StampGrouping = merge ? 'merge' : 'separate'
        localStorage.setItem(STAMP_GROUP_KEY, pref)
        setStampGroupingState(pref)
      }
      if (merge && mergeStickers(ids)) {
        setStatus(`Merged ${ids.length} stickers into one group`)
        return
      }
      setMergeOffer(null)
      if (!merge) setStatus(`Kept ${ids.length} separate stickers`)
    },
    [mergeOffer, mergeStickers],
  )

  const setStampGrouping = useCallback((pref: StampGrouping) => {
    localStorage.setItem(STAMP_GROUP_KEY, pref)
    setStampGroupingState(pref)
  }, [])

  const setAutoAlign = useCallback((on: boolean) => {
    localStorage.setItem(AUTO_ALIGN_KEY, on ? '1' : '0')
    setAutoAlignState(on)
  }, [])

  /** Split the selected stickers' groups back into separate stickers. */
  const ungroupSelected = useCallback(() => {
    const picked = stickersRef.current.filter((s) => selectionRef.current.includes(s.id))
    const groups = new Set(picked.flatMap((s) => (s.groupId && !s.locked ? [s.groupId] : [])))
    if (!groups.size) return
    const n = stickersRef.current.filter((s) => s.groupId && groups.has(s.groupId)).length
    commitStickers((prev) => ungroup(prev, groups, splitCopyName))
    setStatus(`Ungrouped into ${n} separate stickers`)
  }, [commitStickers])

  const cancelPlaceMode = useCallback(() => {
    const stamped = stampCountRef.current
    const runIds = stampRunIdsRef.current.filter((id) =>
      stickersRef.current.some((s) => s.id === id),
    )
    clearPlacement()
    if (runIds.length >= 2) {
      if (stampGrouping === 'merge') {
        mergeStickers(runIds)
        setStatus(`Done placing — merged ${runIds.length} stickers into one group`)
        return
      }
      if (stampGrouping === 'ask') {
        setMergeOffer(runIds)
        setStatus(`Done placing — ${runIds.length} stickers placed`)
        return
      }
    }
    setStatus(
      stamped
        ? `Done placing — ${stamped} sticker${stamped === 1 ? '' : 's'} placed`
        : 'Placement canceled',
    )
  }, [clearPlacement, stampGrouping, mergeStickers])

  /** Set (or clear, with null) the print orientation, and show it in the view. */
  const setPrintUp = useCallback((up: Vec3 | null) => {
    recordSettings('printUp')
    setPrintUpState(up)
    setPrintViewToken((t) => t + 1)
  }, [recordSettings])

  /** Turn the model on the bed, about the print's up (degrees). */
  const setPrintSpin = useCallback((deg: number) => {
    recordSettings('printSpin')
    setPrintSpinState(normalizeSpin(deg))
  }, [recordSettings])

  const beginFacePick = useCallback(() => {
    if (!geometryRef.current) return
    clearPlacement()
    setFacePick(true)
    setStatus('Click the face that goes on the bed (Esc to cancel)')
  }, [clearPlacement])

  const cancelFacePick = useCallback(() => {
    setFacePick(false)
    setStatus(null)
  }, [])

  /** The clicked face goes on the bed: the print's up is straight out of the other side. */
  const pickBedFace = useCallback(
    (normal: Vec3) => {
      setFacePick(false)
      setPrintUp(upFrom([-normal[0], -normal[1], -normal[2]]))
      setStatus('That face is on the bed')
    },
    [setPrintUp],
  )

  const resetView = useCallback(() => {
    setViewResetToken((t) => t + 1)
    setStatus('View reset')
  }, [])

  const buildProject = useCallback((): SpoolmarkProject => {
    return {
      slicerTarget,
      baseFilamentId: resolvedBaseFilamentId,
      filaments,
      stickers: cloneStickers(stickers),
      ...(projectFonts.length ? { fonts: projectFonts } : {}),
      modelName,
      modelDataUrl,
      printUp,
      ...(printSpin ? { printSpin } : {}),
      ...(paint.length ? { paint } : {}),
      ...(view ? { view } : {}),
      ...(modelScale !== 1 ? { modelScale } : {}),
      layerHeightMm,
      mixSublayers,
      ...(projectExtensions ? { extensions: projectExtensions } : {}),
    }
  }, [
    projectExtensions,
    layerHeightMm,
    mixSublayers,
    modelScale,
    slicerTarget,
    resolvedBaseFilamentId,
    filaments,
    stickers,
    projectFonts,
    modelName,
    modelDataUrl,
    printUp,
    printSpin,
    paint,
    view,
  ])

  /**
   * Opens a parsed project (a `.spoolmark` file, or the autosave, which is
   * kept as plain JSON); resolves with the object URL of its model (null
   * when it has none).
   */
  const openProject = useCallback(
    async (project: SpoolmarkProject): Promise<string | null> => {

      let nextUrl: string | null = null
      let nextKind: ModelKind | null = null
      const stickers = project.stickers
      // Read the model before the current one is touched: a project that won't
      // open leaves the open one as it was.
      if (project.modelDataUrl) {
        nextUrl = dataUrlToObjectUrl(project.modelDataUrl)
        nextKind = detectModelKind(project.modelName) ?? 'stl'
      }

      // Library filaments saved before FilamentColors TD was imported: fill it
      // in from the bundled catalog. Never block opening the project on this.
      let loadedFilaments = project.filaments
      let tdFilled = 0
      if (loadedFilaments.some(needsLibraryTd)) {
        try {
          const result = backfillLibraryTd(loadedFilaments, await loadFilamentColorsCatalog())
          loadedFilaments = result.filaments
          tdFilled = result.filled
        } catch {
          // Catalog unavailable (offline build without public/data) — keep estimates.
        }
      }

      if (modelUrl) URL.revokeObjectURL(modelUrl)
      setSlicerTargetState(project.slicerTarget)
      setFilaments(
        resizeFilaments(
          loadedFilaments.length ? loadedFilaments : starterFilaments(),
          Math.min(MAX_FILAMENTS, Math.max(MIN_FILAMENTS, loadedFilaments.length || 3)),
        ),
      )
      setBaseFilamentIdState(project.baseFilamentId)
      setModelName(project.modelName)
      setModelDataUrl(project.modelDataUrl)
      setModelUrl(nextUrl)
      setModelKind(nextKind)
      setPrintUpState(project.printUp ?? null)
      setPrintSpinState(project.printSpin ?? 0)
      setPaint(project.paint ?? [])
      setPaintTool(null)
      // Older projects have no layer settings: keep the ones in use.
      if (project.layerHeightMm != null) setLayerHeightState(clampLayerHeight(project.layerHeightMm))
      if (project.mixSublayers != null) setMixSublayers(project.mixSublayers)
      setProjectExtensions(project.extensions)
      // Whoever opened it says what it is called (examples stay unnamed).
      setProjectName(null)
      projectFontsRef.current = project.fonts ?? []
      setProjectFonts(projectFontsRef.current)
      modelScaleRef.current = project.modelScale ?? 1
      setModelScaleState(project.modelScale ?? 1)
      resetStickers(dropSingletonGroups(cloneStickers(stickers)))
      setMergeOffer(null)
      setSelectedStickerId(stickers[stickers.length - 1]?.id ?? null)
      clearPlacement()
      setView(project.view)
      // Its own view where it has one, the default one otherwise.
      const saved = project.view
      if (saved) setOpenView((v) => ({ view: saved, token: (v?.token ?? 0) + 1 }))
      else setViewResetToken((t) => t + 1)
      const tdNote = tdFilled
        ? ` · library TD added to ${tdFilled} filament${tdFilled === 1 ? '' : 's'}`
        : ''
      setStatus(
        (nextUrl
          ? `Loaded project · ${project.stickers.length} sticker${project.stickers.length === 1 ? '' : 's'}`
          : `Loaded project (re-upload model) · ${project.stickers.length} sticker${project.stickers.length === 1 ? '' : 's'}`) + tdNote,
      )
      return nextUrl
    },
    [modelUrl, clearPlacement, resetStickers, setSelectedStickerId],
  )

  /** Opens a `.spoolmark` file; resolves with the object URL of its model (null when it has none). */
  const loadProject = useCallback(
    async (file: File): Promise<string | null> =>
      openProject(readProjectBytes(new Uint8Array(await file.arrayBuffer()))),
    [openProject],
  )

  /** The project replaces the loaded filaments: offer to save them first. */
  const replaceProject = (file: File) => {
    guardFilaments(filaments, 'Opening a project replaces your filaments with its own.', () => {
      void loadProject(file).then(
        () => {
          setProjectName(cleanProjectName(file.name) || null)
          return rememberProject(file.name, file)
        },
        (err) => notify(err instanceof Error ? err.message : 'Could not load project'),
      )
    })
  }

  /**
   * Open a project file the user chose, dropped or double-clicked. It replaces
   * the model and stickers, which undo can't bring back, so when there are
   * stickers it waits on "Replace project?" (confirmProjectReplace /
   * cancelProjectReplace).
   */
  const openProjectFile = (file: File) => {
    if (stickersRef.current.length && !exampleOpenRef.current) {
      setPendingModelFile(null)
      setPendingProjectFile(file)
      return
    }
    replaceProject(file)
  }

  const confirmProjectReplace = () => {
    const file = pendingProjectFile
    setPendingProjectFile(null)
    if (file) replaceProject(file)
  }

  const cancelProjectReplace = () => {
    if (pendingProjectFile) setStatus('Kept the current project')
    setPendingProjectFile(null)
  }

  /** The user's own setup from before an example replaced it, while one is open. */
  const heldSetupRef = useRef<{
    filaments: Filament[]
    baseFilamentId: string | null
    slicerTarget: SlicerTarget
    layerHeightMm: number
    mixSublayers: boolean
  } | null>(null)

  /**
   * Call before loading an example. Its setup is shown but not stored until
   * releaseSetup, so opening an example can't cost the user their spools.
   * Switching between examples keeps the setup from before the first one.
   */
  const holdSetup = () => {
    heldSetupRef.current ??= { filaments, baseFilamentId, slicerTarget, layerHeightMm, mixSublayers }
    setSetupHeld(true)
  }

  /** Store the setup again, first putting the user's own back when `restore`. */
  const releaseSetup = useCallback((restore: boolean) => {
    const saved = heldSetupRef.current
    heldSetupRef.current = null
    setSetupHeld(false)
    if (!restore || !saved) return
    setFilaments(saved.filaments)
    setBaseFilamentIdState(saved.baseFilamentId)
    setSlicerTargetState(saved.slicerTarget)
    setLayerHeightState(saved.layerHeightMm)
    setMixSublayers(saved.mixSublayers)
  }, [])

  /**
   * Put back the printer, filament and My filaments parts of a settings
   * backup (File › Restore settings…), as one undo step for what undo covers
   * (filaments, slicer, printer, setup, nozzle, layer settings). Groups and
   * fields the backup doesn't hold stay as they are. The open project keeps
   * its model and stickers.
   */
  const restoreSettings = (backup: SettingsBackup) => {
    recordSettings('restoreSettings')
    // Over the user's own setup, not an open example's, and stored for good.
    releaseSetup(true)
    const p = backup.printer
    if (p) {
      if (p.customPrinters) setCustomPrinters(p.customPrinters)
      if (p.slicer) setSlicerTargetState(p.slicer)
      if (p.printers) setPrinterChoice(p.printers)
      if (p.filamentSetups) setSetupChoice(p.filamentSetups)
      if (p.nozzleMm != null) applyNozzle(p.nozzleMm)
      if (p.layerHeightMm != null) setLayerHeightState(clampLayerHeight(p.layerHeightMm))
      if (p.mixSublayers != null) setMixSublayers(p.mixSublayers)
      if (p.changeSeconds !== undefined) setChangeSecondsSetting(p.changeSeconds)
      if (p.savedPrinters) setSavedPrinters(p.savedPrinters)
      setPrinterUndo(null)
    }
    const f = backup.filaments
    if (f?.loaded) setFilaments(f.loaded)
    if (f?.confirmed) confirmFilaments()
    if (f && f.objectFilamentId !== undefined) setBaseFilamentIdState(f.objectFilamentId)
    if (backup.myFilaments) setMyFilaments(backup.myFilaments)
    if (backup.preferences?.stampGrouping) setStampGrouping(backup.preferences.stampGrouping)
    if (backup.preferences?.autoAlign !== undefined) setAutoAlign(backup.preferences.autoAlign)
  }

  return {
    slicerTarget,
    setSlicerTarget,
    printerFor,
    modelUrl,
    modelName,
    modelKind,
    printUp,
    setPrintUp,
    printSpin,
    setPrintSpin,
    modelScale,
    setModelScale,
    printViewToken,
    filamentSlotCount,
    filaments,
    stickers,
    selectedStickerId,
    selectedSticker,
    placeMode,
    // Painting ends by itself when its sticker stops being the selected one.
    paintTool:
      paintTool && !placeMode && (paintTool.target === 'model' ? !!modelUrl : paintTool.id === selectedStickerId)
        ? { ...toolInUse!, filamentId: paintFilamentId }
        : null,
    paint,
    startAreaPaint,
    startModelPaint,
    stopPaint,
    updatePaintTool,
    pickLoop,
    wheelPaint,
    paintAt,
    clearPaintedArea,
    clearModelPaint,
    coverWithPattern,
    beginPlaceQrSticker,
    updateStickerQr,
    beginPlacePatternSticker,
    updateStickerPattern,
    pendingImage,
    repositionId,
    moveScale,
    scaleMove,
    /** Stamp mode: what the next click will place, or null for a fresh sticker. */
    stampTemplate: placeMode ? stampTemplate(stickers, stampSourceId, stampSnapshot) : null,
    placeBase:
      placeMode && pendingImage && !repositionId
        ? // Width 0 for a new sticker: the preview takes the image's own proportions.
          (() => {
            const template = stampTemplate(stickers, stampSourceId, stampSnapshot)
            const base = placedStickerBase(template, pendingImage, pendingFields, filaments.length, nozzleMm)
            return template ? base : { ...base, width: 0 }
          })()
        : null,
    stampCount,
    /** Ids of a finished stamp run the user is being asked to merge, else null. */
    mergeOffer: liveMergeOffer,
    resolveMergeOffer,
    stampGrouping,
    setStampGrouping,
    autoAlign,
    setAutoAlign,
    restoreSettings,
    mergeStickers,
    ungroupSelected,
    groupSelected,
    brush,
    setBrush,
    baseFilamentId: resolvedBaseFilamentId,
    status,
    setStatus,
    statusLog,
    setSelectedStickerId,
    selectedStickerIds,
    selectSticker,
    selectMember,
    selectAllStickers,
    selectCopies,
    arrangeSelected,
    setBaseFilamentId,
    setPlaceMode,
    cancelPlaceMode,
    loadModel,
    setExampleOpen,
    /** Name of a model waiting on "Replace model?", else null. */
    pendingModelName: pendingModelFile?.name ?? null,
    confirmModelReplace,
    cancelModelReplace,
    addFilament,
    updateFilament,
    removeFilament,
    beginPlaceSticker,
    beginPlaceImageFile,
    notice,
    notify,
    dismissNotice,
    setModelGeometry,
    nudgeSticker,
    positionSticker,
    facePick,
    beginFacePick,
    cancelFacePick,
    pickBedFace,
    colourPickImage,
    finishColourPick,
    beginPlaceTextSticker,
    beginRepositionSticker,
    dropSticker,
    placeStickerAt,
    updateSticker,
    checkpointHistory,
    removeStickers,
    clearStickers,
    duplicateSticker,
    replaceStickerImage,
    setStickerReliefMap,
    updateStickerText,
    projectFonts,
    addProjectFont,
    removeProjectFont,
    flipSelectedSticker,
    editStickerImage,
    dropBackgroundOnSelected,
    flattenColorsOnSelected,
    moveSticker,
    setStickerMode,
    setStickerHidden,
    setStickerLocked,
    setColorPin,
    setColorHeight,
    clearColorPins,
    setStickerSolidFilament,
    nozzleMm,
    setNozzleMm,
    layerHeightMm,
    setLayerHeightMm,
    mixSublayers,
    setMixSublayers: setMixSublayersSetting,
    /** Seconds per filament change: the user's, or the printer setup's typical time. */
    changeSeconds,
    changeSecondsCustom: changeSecondsSetting != null,
    setChangeSeconds: setChangeSecondsSetting,
    printer,
    printerId: printer?.id ?? NO_PRINTER,
    setPrinterId,
    filamentSetup,
    filamentSetupId,
    setFilamentSetupId,
    filamentCapacity,
    keepFilaments,
    loadFilamentSet,
    canUndoPrinterChange,
    undoPrinterChange,
    savedPrinters,
    customPrinters,
    customProfiles,
    saveCustomPrinter,
    deleteCustomPrinter,
    saveCurrentPrinter,
    applySavedPrinter,
    deleteSavedPrinter,
    myFilaments,
    saveToMyFilaments,
    removeMyFilament,
    beginEdit,
    beginStickerEdit,
    importMyFilaments,
    changeMyFilaments,
    projectSync,
    answerProjectSync,
    addFilaments,
    undo,
    redo,
    canUndo,
    canRedo,
    resetView,
    viewResetToken,
    openView,
    noteView,
    buildProject,
    projectName,
    setProjectName,
    openProject,
    loadProject,
    openProjectFile,
    pendingProjectName: pendingProjectFile?.name ?? null,
    confirmProjectReplace,
    cancelProjectReplace,
    guardFilaments,
    filamentSaveAsk,
    answerFilamentSave,
    filamentsNeedSetup,
    confirmFilaments,
    newProjectAsked,
    newProject,
    requestNewProject,
    cancelNewProject,
    holdSetup,
    releaseSetup,
  }
}

export type AppStore = ReturnType<typeof useAppStore>
