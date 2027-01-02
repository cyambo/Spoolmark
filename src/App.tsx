import { bedTabLabel } from './lib/bedTab'
import { sanitizeCollapsedSidebars, SIDEBARS_SHOWN, type CollapsedSidebars } from './lib/sidebars'
import { brushSizeAfterWheel } from './lib/stickerBrush'
import { buildDirectionForStore } from './hooks/useStickerCheck'
import { useUnusedFilaments } from './hooks/useFilamentUsage'
import { resolveObjectFilament } from './lib/objectFilament'
import { defaultStickerSize } from './lib/loadModelGeometry'
import { Fragment, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { CSSProperties, DragEvent, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import * as THREE from 'three'
import { AlphaNotice, type WelcomeChoice } from './components/AlphaNotice'
import { DemoHint } from './components/DemoHint'
import type { HelpTopicId } from './components/HelpDialog'
import type { SetupNext } from './components/SetupDialog'
import {
  ExampleGallery,
  HelpDialog,
  IconPickerDialog,
  LazyPart,
  PreferencesDialog,
  PrintPhotoPanel,
  SetupDialog,
  Tour,
} from './components/lazyParts'
import { ExportDialog } from './components/ExportDialog'
import { ExportNotice } from './components/ExportNotice'
import { ReportDialog } from './components/ReportDialog'
import { useBugReportHref } from './components/useBugReportHref'
import { preloadLazyParts, useOpenedOnce } from './components/lazyLoaders'
import { AppMenu } from './components/AppMenu'
import { isTextEntry } from './components/keyTargets'
import { IS_MAC, matchMenuKey, shortcut } from './lib/shortcuts'
import { StickerBar } from './components/StickerBar'
import { extentAlong } from './lib/filamentChanges'
import { layerCount, measureClick } from './lib/measure'
import { effectivePrintUp, type Vec3 } from './lib/printOrientation'
import { NEW_STICKER_THICKNESS_MM } from './lib/stickerDefaults'
import { PrinterDialogs, type PrinterDialogId } from './components/sidebar/PrinterDialogs'
import { COLLAPSED_SIDEBARS_KEY, SIDEBAR_WIDTHS_KEY } from './lib/layoutKeys'
import { cannotOpenMessage, isStickerImage } from './lib/dropFiles'
import {
  openModelOrProject,
  addStickerImage,
  canSaveProject,
  saveProject,
  suggestedProjectName,
} from './components/appActions'
import { SaveProjectDialog } from './components/SaveProjectDialog'
import { useDesktopFiles } from './hooks/useDesktopFiles'
import { useExampleSession } from './hooks/useExampleSession'
import { useAutosave } from './hooks/useAutosave'
import { markTourSeen } from './lib/tourSeen'
import { markSetupSeen } from './lib/setupSeen'
import { DEMO_EXAMPLE_ID } from './lib/examples'
import { useTheme } from './hooks/useTheme'
import { Sidebar } from './components/Sidebar'
import type { StickerSettings } from './components/sidebar/StickerEditor'
import { FilamentManager } from './components/FilamentManager'
import { FilamentWindows } from './components/FilamentWindows'
import type { FilamentWindow } from './components/filamentWindow'
import { StickerWindows } from './components/StickerWindows'
import type { StickerWindow } from './components/stickerWindow'
import { ProjectSyncDialog } from './components/ProjectSyncDialog'
import { useTd1Scan } from './components/sidebar/filamentActions'
import { useTagScan } from './components/sidebar/tagScanActions'
import { ViewBar } from './components/ViewBar'
import { Viewer } from './components/Viewer'
import { useAppStore } from './hooks/useAppStore'
import { clampSize, wrapRotation } from './lib/stickerSize'
import { printerPreset } from './lib/printerProfiles'
import './App.css'

const SIDEBAR_MIN = 240
const SIDEBAR_MAX = 640
const VIEWER_MIN = 320
const SIDEBAR_DEFAULTS = { left: 320, right: 380 }
const SIDEBAR_STORAGE_KEY = SIDEBAR_WIDTHS_KEY

type Side = 'left' | 'right'

function clampSidebar(w: number): number {
  return Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w)))
}

function loadSidebarWidths(): Record<Side, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(SIDEBAR_STORAGE_KEY) ?? 'null')
    if (raw && Number.isFinite(raw.left) && Number.isFinite(raw.right)) {
      return { left: clampSidebar(raw.left), right: clampSidebar(raw.right) }
    }
  } catch {
    // Ignore unreadable storage; fall back to defaults.
  }
  return { ...SIDEBAR_DEFAULTS }
}

function loadCollapsedSidebars(): CollapsedSidebars {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(COLLAPSED_SIDEBARS_KEY) ?? 'null')
    return sanitizeCollapsedSidebars(raw) ?? SIDEBARS_SHOWN
  } catch {
    return SIDEBARS_SHOWN
  }
}

/**
 * Sidebar widths, resizable by dragging (or arrow keys on) the handles, and
 * which sidebars are hidden. A hidden one keeps its width for when it returns.
 */
function useSidebarWidths() {
  const [widths, setWidths] = useState(loadSidebarWidths)
  const [collapsed, setCollapsed] = useState(loadCollapsedSidebars)
  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSED_SIDEBARS_KEY, JSON.stringify(collapsed))
    } catch {
      // Storage may be unavailable (private mode); it just won't be remembered.
    }
  }, [collapsed])
  const toggle = useCallback((side: Side) => setCollapsed((c) => ({ ...c, [side]: !c[side] })), [])
  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(widths))
    } catch {
      // Storage may be unavailable (private mode); widths just won't persist.
    }
  }, [widths])

  const setWidth = useCallback((side: Side, w: number) => {
    setWidths((cur) => {
      const otherSide = side === 'left' ? 'right' : 'left'
      const other = collapsed[otherSide] ? 0 : cur[otherSide]
      // Leave the 3D view some room.
      const room = window.innerWidth - other - VIEWER_MIN
      const next = clampSidebar(Math.min(w, Math.max(SIDEBAR_MIN, room)))
      return next === cur[side] ? cur : { ...cur, [side]: next }
    })
  }, [collapsed])

  const startDrag = useCallback(
    (side: Side) => (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return
      e.preventDefault()
      const handle = e.currentTarget
      handle.setPointerCapture(e.pointerId)
      const startX = e.clientX
      const startW = widths[side]
      document.body.classList.add('resizing-sidebar')
      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX
        setWidth(side, startW + (side === 'left' ? dx : -dx))
      }
      const onUp = () => {
        document.body.classList.remove('resizing-sidebar')
        handle.removeEventListener('pointermove', onMove)
        handle.removeEventListener('pointerup', onUp)
        handle.removeEventListener('pointercancel', onUp)
      }
      handle.addEventListener('pointermove', onMove)
      handle.addEventListener('pointerup', onUp)
      handle.addEventListener('pointercancel', onUp)
    },
    [widths, setWidth],
  )

  const onHandleKey = useCallback(
    (side: Side) => (e: ReactKeyboardEvent<HTMLDivElement>) => {
      const step = e.shiftKey ? 48 : 16
      // Arrows move the handle: on the right sidebar, left widens it.
      const grow = side === 'left' ? 'ArrowRight' : 'ArrowLeft'
      const shrink = side === 'left' ? 'ArrowLeft' : 'ArrowRight'
      if (e.key === grow) setWidth(side, widths[side] + step)
      else if (e.key === shrink) setWidth(side, widths[side] - step)
      else if (e.key === 'Home') setWidth(side, SIDEBAR_MIN)
      else if (e.key === 'End') setWidth(side, SIDEBAR_MAX)
      else return
      e.preventDefault()
      e.stopPropagation()
    },
    [widths, setWidth],
  )

  const reset = useCallback((side: Side) => setWidth(side, SIDEBAR_DEFAULTS[side]), [setWidth])

  return { widths, startDrag, onHandleKey, reset, collapsed, toggle }
}

/** Arrow key → direction across the sticker: [right, up]. */
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
}

/** True when nothing under the key press (or open over the page) uses arrows. */
function ownsNoArrows(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || document.querySelector('.tour, [aria-modal="true"]')) return false
  return !(
    e.target instanceof Element &&
    e.target.closest('[role="menubar"], [role="listbox"], [role="radiogroup"], [role="separator"]')
  )
}

export default function App() {
  const store = useAppStore()
  const geometryRef = useRef<THREE.BufferGeometry | null>(null)
  // State (not only a ref) so the sidebar re-renders once the model's
  // geometry is ready: its previews and exports work on it.
  const [geometry, setGeometry] = useState<THREE.BufferGeometry | null>(null)
  const { setModelGeometry } = store
  const onGeometry = useCallback(
    (g: THREE.BufferGeometry | null) => {
      geometryRef.current = g
      setGeometry(g)
      setModelGeometry(g)
    },
    [setModelGeometry],
  )
  const dropRef = useRef<HTMLDivElement>(null)
  const sidebars = useSidebarWidths()
  const theme = useTheme()
  // 3D view: stickers in their own image colors instead of the filament preview.
  const [fullColor, setFullColor] = useState(false)
  // 3D view: the stickers as the nozzle and layer height print them. Not
  // kept between visits, like Full color, and the two views exclude each other.
  const [printPreview, setPrintPreview] = useState(false)
  // 3D view: the model as its edges. The view modes exclude each other.
  const [wireframe, setWireframe] = useState(false)
  /** Measured points while the Measure tool is on; null = off. */
  const [measure, setMeasure] = useState<Vec3[] | null>(null)
  /** The layer the layer preview shows, from 1; null = off. */
  const [layer, setLayer] = useState<number | null>(null)
  const showFullColor = useCallback((on: boolean) => {
    setFullColor(on)
    if (on) {
      setPrintPreview(false)
      setWireframe(false)
    }
  }, [])
  const showPrintPreview = useCallback((on: boolean) => {
    setPrintPreview(on)
    if (on) {
      setFullColor(false)
      setWireframe(false)
    }
  }, [])
  const showWireframe = useCallback((on: boolean) => {
    setWireframe(on)
    if (on) {
      setFullColor(false)
      setPrintPreview(false)
    }
  }, [])
  const [helpOpen, setHelpOpen] = useState(false)
  const [helpTopic, setHelpTopic] = useState<HelpTopicId | undefined>(undefined)
  const openHelp = useCallback((topic?: HelpTopicId) => {
    setHelpTopic(topic)
    setHelpOpen(true)
  }, [])
  const closeHelp = useCallback(() => setHelpOpen(false), [])
  const [logsOpen, setLogsOpen] = useState(false)
  const openLogs = useCallback(() => setLogsOpen(true), [])
  const closeLogs = useCallback(() => setLogsOpen(false), [])
  const td1 = useTd1Scan(store)
  const tags = useTagScan(store)
  // The My filaments window, over the 3D view (which stays loaded under it).
  const [libraryOpen, setLibraryOpen] = useState(false)
  // Opening a sticker's Color or Settings panel closes it, and the other way round.
  const [stickerSettings, setStickerSettings] = useState<StickerSettings | null>(null)
  const openLibrary = useCallback(() => {
    setStickerSettings(null)
    setLibraryOpen(true)
  }, [])
  const showStickerSettings = useCallback((kind: StickerSettings | null) => {
    if (kind) setLibraryOpen(false)
    setStickerSettings(kind)
  }, [])
  const closeLibrary = useCallback(() => setLibraryOpen(false), [])
  // The window a Filaments menu item opened, if any.
  const [filamentWindow, setFilamentWindow] = useState<FilamentWindow | null>(null)
  const openAddFilament = useCallback(() => setFilamentWindow('add'), [])
  // The window a Stickers menu item opened, if any.
  const [stickerWindow, setStickerWindow] = useState<StickerWindow | null>(null)
  // Anything that needs the model closes it: placing or moving a sticker,
  // picking a face, or another model.
  const needsView = !!(store.placeMode || store.repositionId || store.facePick)
  const [libraryModel, setLibraryModel] = useState(store.modelUrl)
  if (libraryModel !== store.modelUrl) {
    setLibraryModel(store.modelUrl)
    setLibraryOpen(false)
    setStickerSettings(null)
  }
  if (libraryOpen && needsView) setLibraryOpen(false)
  if (stickerSettings && needsView) setStickerSettings(null)
  const [tourOpen, setTourOpen] = useState(false)
  const startTour = useCallback(() => {
    setHelpOpen(false)
    setLibraryOpen(false)
    setStickerSettings(null)
    setTourOpen(true)
  }, [])
  const closeTour = useCallback(() => setTourOpen(false), [])
  const [preferencesOpen, setPreferencesOpen] = useState(false)
  const openPreferences = useCallback(() => setPreferencesOpen(true), [])
  const [exportOpen, setExportOpen] = useState(false)
  const [exportNotice, setExportNotice] = useState<string | null>(null)
  const [reportOpen, setReportOpen] = useState(false)
  // A new export replaces the note about the last one.
  if (exportOpen && exportNotice !== null) setExportNotice(null)
  const closePreferences = useCallback(() => setPreferencesOpen(false), [])
  const [galleryOpen, setGalleryOpen] = useState(false)
  const openGallery = useCallback(() => setGalleryOpen(true), [])
  const closeGallery = useCallback(() => setGalleryOpen(false), [])
  const exampleSession = useExampleSession(store)
  // An open example is not the user's work: keep the last session as it was.
  const exampleOpen = exampleSession.example !== null
  const { setExampleOpen } = store
  useEffect(() => setExampleOpen(exampleOpen), [setExampleOpen, exampleOpen])
  const autosave = useAutosave(store, exampleSession.example !== null)
  /** The warning that this tab doesn't autosave, once answered. */
  const [autosaveOffSeen, setAutosaveOffSeen] = useState(false)
  /** The name offered by the warning's Save project, while it asks for one. */
  const [bannerSaveName, setBannerSaveName] = useState<string | null>(null)
  useDesktopFiles(store, autosave.state !== 'restoring', autosave.dismissRestored)
  const [iconsOpen, setIconsOpen] = useState(false)
  const openIcons = useCallback(() => setIconsOpen(true), [])
  const closeIcons = useCallback(() => setIconsOpen(false), [])
  const [printerDialog, setPrinterDialog] = useState<PrinterDialogId | null>(null)
  const closePrinterDialog = useCallback(() => setPrinterDialog(null), [])
  const [setupOpen, setSetupOpen] = useState(false)
  // The dialogs load the first time they open (see lazyLoaders.ts).
  const helpLoaded = useOpenedOnce(helpOpen)
  const tourLoaded = useOpenedOnce(tourOpen)
  const setupLoaded = useOpenedOnce(setupOpen)
  const preferencesLoaded = useOpenedOnce(preferencesOpen)
  const galleryLoaded = useOpenedOnce(galleryOpen)
  const iconsLoaded = useOpenedOnce(iconsOpen)
  useEffect(() => preloadLazyParts(), [])
  // First visit: one short welcome card. It leads to a demo (a finished sticker,
  // one click) or the visitor's own model. The setup (printer, filaments, fonts)
  // and the tour wait until they ask: Help has both, the panels say when the
  // filaments still need setting, and the demo offers the tour once it is up.
  const openOwnModel = useCallback(() => {
    document.querySelector<HTMLInputElement>('[data-panel="model"] input[type=file][accept^=".stl"]')?.click()
  }, [])
  const [demoHintClosed, setDemoHintClosed] = useState(false)
  const startDemo = useCallback(() => {
    // The demo carries the tour offer, so a tour that opens by itself later would repeat it.
    markTourSeen()
    setDemoHintClosed(false)
    exampleSession.openDemo().catch((err) =>
      store.notify(err instanceof Error ? err.message : 'Could not open the demo'),
    )
  }, [exampleSession, store])
  const onNoticeDone = useCallback(
    (choice?: WelcomeChoice) => {
      if (choice === 'demo') startDemo()
      else if (choice === 'model') openOwnModel()
    },
    [startDemo, openOwnModel],
  )
  const startSetup = useCallback(() => {
    setHelpOpen(false)
    setSetupOpen(true)
  }, [])
  const closeSetup = useCallback((next: SetupNext) => {
    setSetupOpen(false)
    markSetupSeen()
    if (next === 'tour') {
      setTourOpen(true)
      return
    }
    // They chose where to start instead: the tour stays in Help.
    markTourSeen()
    if (next === 'example') setGalleryOpen(true)
    else openOwnModel()
  }, [openOwnModel])

  // Dev-only helpers for automated placement tests.
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const api = {
      beginPlaceSticker: store.beginPlaceSticker,
      placeStickerAt: store.placeStickerAt,
      updateSticker: store.updateSticker,
      getStickers: () => store.stickers,
      getGeometry: () => geometryRef.current,
      undo: store.undo,
      redo: store.redo,
    }
    ;(window as unknown as { __spoolmark?: typeof api }).__spoolmark = api
    return () => {
      delete (window as unknown as { __spoolmark?: typeof api }).__spoolmark
    }
  }, [store])

  // Reads the latest store on each key press; the listener is added once.
  // (useAppStore returns a new object every render, so with `store` as an
  // effect dependency the listener was removed and re-added on every render.)
  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (isTextEntry(e.target)) return
    // An open menu owns its keys: Delete or H there must not edit the sticker.
    if (e.target instanceof Element && e.target.closest('[role="menu"]')) return
    // A modal (help, imported filament) owns the keyboard while it is open.
    if (document.querySelector('dialog[open]')) return
    // Numpad keys move the 3D view (ModelRotator), like Blender; Numpad Enter still merges.
    if (e.code.startsWith('Numpad') && e.code !== 'NumpadEnter') return
    // Menu keys (Alt+H opens Help) are the menus', not sticker keys. That is so
    // in the desktop app too, where the operating system's menu bar takes them.
    if (matchMenuKey(e, IS_MAC, false)) return
    const mod = e.metaKey || e.ctrlKey
    if (e.key === '?' && !mod) {
      e.preventDefault()
      openHelp()
      return
    }
    const key = e.key.toLowerCase()

    if (mod && key === 'z' && !e.shiftKey) {
      e.preventDefault()
      store.undo()
      return
    }
    if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) {
      e.preventDefault()
      store.redo()
      return
    }
    // The model is out of sight behind My filaments: no sticker shortcuts there.
    if (libraryOpen) return
    // Sticker mode: [ ] resize the brush, , . turn it 15°.
    if (store.placeMode && !store.repositionId && !mod) {
      if (e.key === '[' || e.key === ']') {
        e.preventDefault()
        const cur = store.brush.size ?? defaultStickerSize(geometryRef.current)
        store.setBrush({ size: cur * (e.key === ']' ? 1.1 : 1 / 1.1) })
        return
      }
      if (e.key === ',' || e.key === '.') {
        e.preventDefault()
        store.setBrush({ spinDeg: store.brush.spinDeg + (e.key === '.' ? 15 : -15) })
        return
      }
    }
    // The selected sticker: [ ] resize it, , . turn it 15° (one undo step each).
    const sel = store.selectedSticker
    if (!store.placeMode && sel && !sel.locked && !mod) {
      if (e.key === '[' || e.key === ']') {
        e.preventDefault()
        const f = e.key === ']' ? 1.1 : 1 / 1.1
        const width = clampSize(sel.width * f)
        // Keep the proportions, within the size limits.
        const height = clampSize((sel.height * width) / sel.width)
        store.updateSticker(sel.id, { width, height }, { record: true })
        return
      }
      if (e.key === ',' || e.key === '.') {
        e.preventDefault()
        const step = (Math.PI / 12) * (e.key === '.' ? 1 : -1)
        store.updateSticker(sel.id, { rotation: wrapRotation(sel.rotation + step) }, { record: true })
        return
      }
    }
    if (e.key === 'Escape' && store.paintTool && !e.defaultPrevented) {
      e.preventDefault()
      // The picked loop goes first, then the tool.
      if (store.paintTool.loopEdge) store.updatePaintTool({ loopEdge: undefined })
      else store.stopPaint()
      return
    }
    if (e.key === 'Escape' && measure && !e.defaultPrevented) {
      e.preventDefault()
      setMeasure(null)
      return
    }
    if (e.key === 'Escape' && store.facePick) {
      e.preventDefault()
      store.cancelFacePick()
      return
    }
    // Arrows nudge the selected sticker (Move mode's too), and with ⌘/Ctrl ← →
    // turn it, unless something else owns them. Sticker mode has nothing placed
    // under the cursor to move.
    const nudge = ARROWS[e.key]
    if (nudge && !e.altKey && sel && !sel.locked && (!store.placeMode || store.repositionId) && ownsNoArrows(e)) {
      if (mod) {
        const [right] = nudge
        if (!right) return
        // Also stops a Mac browser taking ⌘← / ⌘→ as Back / Forward.
        e.preventDefault()
        // ← turns counterclockwise, which is a positive rotation.
        const step = ((e.shiftKey ? 5 : 1) * Math.PI) / 180
        store.updateSticker(sel.id, { rotation: wrapRotation(sel.rotation - right * step) }, { record: true })
        return
      }
      e.preventDefault()
      const step = e.shiftKey ? 0.5 : 0.1
      store.nudgeSticker(sel.id, nudge[0] * step, nudge[1] * step)
      return
    }
    if (e.key === 'Escape' && store.placeMode) {
      e.preventDefault()
      store.cancelPlaceMode()
      return
    }
    // The merge offer after a stamp run: Enter merges, Esc keeps them separate.
    if (store.mergeOffer && !store.placeMode && !mod && (e.key === 'Enter' || e.key === 'Escape')) {
      if (e.key === 'Enter' && e.target instanceof HTMLButtonElement) return
      e.preventDefault()
      store.resolveMergeOffer(e.key === 'Enter')
      return
    }
    // Nothing else to leave: Esc deselects (not while a menu or the tour has it).
    // Under an open Color or Settings panel, Esc closes that first.
    if (e.key === 'Escape' && sel && !stickerSettings && !e.defaultPrevented && !document.querySelector('.tour, [role="menu"]')) {
      e.preventDefault()
      store.setSelectedStickerId(null)
      return
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && store.selectedStickerId) {
      e.preventDefault()
      store.removeStickers(store.selectedStickerIds)
      return
    }
    if (mod && key === 'a' && !isTextEntry(e.target) && store.stickers.length && !store.placeMode) {
      e.preventDefault()
      store.selectAllStickers()
      return
    }
    if (mod && key === 'd' && store.selectedStickerId) {
      e.preventDefault()
      store.duplicateSticker(store.selectedStickerId)
      return
    }
    if (key === 'h' && !mod && store.selectedSticker) {
      e.preventDefault()
      store.setStickerHidden(store.selectedSticker.id, !store.selectedSticker.hidden)
      return
    }
    if (key === 'l' && !mod && store.selectedSticker) {
      e.preventDefault()
      store.setStickerLocked(store.selectedSticker.id, !store.selectedSticker.locked)
      return
    }
    if (key === 'r' && !mod && store.selectedStickerId && store.modelUrl && !store.placeMode) {
      e.preventDefault()
      store.beginRepositionSticker(store.selectedStickerId)
    }
  })
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKeyDown(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  const objectFilament =
    store.filaments.find((f) => f.id === store.baseFilamentId) ?? store.filaments[0] ?? null

  const baseColor = objectFilament?.color ?? '#D8D2C8'
  // Layer limit on mixes, as the export uses it (see mixLayers.ts).
  const build = buildDirectionForStore(store)
  const mixPrint = build.print
  const unusedByStickers = useUnusedFilaments({
    stickers: store.stickers,
    geometry,
    filaments: store.filaments,
    objectFilament: resolveObjectFilament(store.filaments, store.baseFilamentId),
    print: mixPrint,
  })
  // Paint on the model uses a filament as much as a sticker does.
  const unusedFilaments = unusedByStickers.filter((id) => !store.paint.some((d) => !d.erase && d.filamentId === id))
  const bugReportHref = useBugReportHref(store, unusedFilaments.length, sidebars.collapsed)
  const asPrinted = useMemo(
    () => (printPreview ? { nozzleMm: store.nozzleMm, layerHeightMm: build.layerHeightMm } : null),
    [printPreview, store.nozzleMm, build.layerHeightMm],
  )

  const placeImage = useCallback(
    (file: File) => {
      void store.beginPlaceImageFile(file).catch((err) =>
        store.notify(err instanceof Error ? err.message : 'Could not read image'),
      )
    },
    [store],
  )

  // A pasted image (a screenshot, "Copy image") is added like a dropped one.
  const onPaste = useEffectEvent((e: ClipboardEvent) => {
    if (isTextEntry(e.target) || document.querySelector('dialog[open]')) return
    const file = [...(e.clipboardData?.files ?? [])].find(isStickerImage)
    if (!file) return
    e.preventDefault()
    placeImage(file)
  })
  useEffect(() => {
    const listener = (e: ClipboardEvent) => onPaste(e)
    window.addEventListener('paste', listener)
    return () => window.removeEventListener('paste', listener)
  }, [])

  const onDrop = useCallback(
    (e: DragEvent) => {
      e.preventDefault()
      dropRef.current?.classList.remove('dragover')
      const file = e.dataTransfer.files?.[0]
      if (!file) return
      if (openModelOrProject(store, file)) return
      if (isStickerImage(file)) placeImage(file)
      else store.notify(cannotOpenMessage(file.name))
    },
    [store, placeImage],
  )

  // The tour points into both sidebars, so they show while it runs. The brush
  // and placing controls are in the right one, so it shows while they're needed.
  const needsRight = !!store.paintTool || store.placeMode
  const collapsed = tourOpen
    ? SIDEBARS_SHOWN
    : { left: sidebars.collapsed.left, right: sidebars.collapsed.right && !needsRight }

  let layerPreview = null
  if (layer !== null && geometry) {
    const up = effectivePrintUp(store.printUp)
    const [lowest, highest] = extentAlong(geometry, up)
    // Stickers On top stand a little proud of the model.
    const layers = layerCount(highest - lowest + NEW_STICKER_THICKNESS_MM, store.layerHeightMm)
    const shown = Math.min(layer, layers)
    const heightMm = shown * store.layerHeightMm
    layerPreview = { up, height: lowest + heightMm, layer: shown, layers, heightMm, onLayer: setLayer }
  }

  return (
    <div
      className={`app${collapsed.left ? ' collapsed-left' : ''}${collapsed.right ? ' collapsed-right' : ''}`}
      ref={dropRef}
      style={
        {
          '--sidebar-left-w': `${collapsed.left ? 0 : sidebars.widths.left}px`,
          '--sidebar-right-w': `${collapsed.right ? 0 : sidebars.widths.right}px`,
        } as CSSProperties
      }
      onDragOver={(e) => {
        e.preventDefault()
        dropRef.current?.classList.add('dragover')
      }}
      onDragLeave={() => dropRef.current?.classList.remove('dragover')}
      onDrop={onDrop}
    >
      <Viewer
        modelUrl={store.modelUrl}
        modelKind={store.modelKind}
        baseColor={baseColor}
        stickers={store.stickers}
        selectedStickerIds={store.selectedStickerIds}
        placeMode={store.placeMode}
        pendingImage={store.pendingImage}
        repositioning={!!store.repositionId}
        onDropSticker={store.dropSticker}
        handleEdits={{ onStart: store.checkpointHistory, onChange: store.updateSticker }}
        onMoveSticker={store.beginRepositionSticker}
        paintTool={store.paintTool}
        modelPaint={store.paint}
        onPaint={store.paintAt}
        onPickLoop={store.pickLoop}
        onPaintWheel={store.wheelPaint}
        moveScale={store.moveScale}
        autoAlign={store.autoAlign}
        measure={measure}
        onMeasure={(at) => setMeasure((points) => measureClick(points ?? [], at))}
        layerPreview={layerPreview}
        onMoveWheel={store.scaleMove}
        placeBase={store.placeBase}
        stampCount={store.stampCount}
        restoredSession={
          autosave.restored && autosave.restored.modelName === store.modelName
            ? {
                ...autosave.restored,
                onDismiss: autosave.dismissRestored,
                onStartFresh: () => {
                  autosave.dismissRestored()
                  store.requestNewProject()
                },
              }
            : null
        }
        autosaveOff={
          autosave.state === 'elsewhere' && !autosaveOffSeen
            ? {
                onSave: canSaveProject(store)
                  ? () => {
                      if (store.projectName) saveProject(store, store.projectName)
                      else setBannerSaveName(suggestedProjectName(store))
                    }
                  : null,
                onDismiss: () => {
                  setAutosaveOffSeen(true)
                  // The welcome-back banner behind this one has nothing to add.
                  autosave.dismissRestored()
                },
              }
            : null
        }
        mergeOffer={
          store.mergeOffer
            ? { count: store.mergeOffer.length, onAnswer: store.resolveMergeOffer }
            : null
        }
        brush={store.brush}
        onBrushWheel={(deltaY) =>
          store.setBrush({
            size: brushSizeAfterWheel(store.brush.size ?? defaultStickerSize(geometry), deltaY),
          })
        }
        filaments={store.filaments}
        objectFilament={objectFilament}
        mixPrint={mixPrint}
        fullColor={fullColor}
        asPrinted={asPrinted}
        wireframe={wireframe}
        viewResetToken={store.viewResetToken}
        openView={store.openView}
        onViewChange={store.noteView}
        printView={{ up: store.printUp ?? [0, 0, 1], token: store.printViewToken }}
        printSpin={store.printSpin}
        onPlace={store.placeStickerAt}
        notice={store.notice}
        onDismissNotice={store.dismissNotice}
        onPickFace={store.facePick ? store.pickBedFace : undefined}
        onSelectSticker={store.selectSticker}
        onDeselect={() => store.setSelectedStickerId(null)}
        onGeometry={onGeometry}
        onDemo={startDemo}
        onModelNotice={store.notify}
        theme={theme.theme}
        modelScale={store.modelScale}
        bed={
          store.printer
            ? {
                bed: store.printer.bed,
                height: printerPreset(store.printer, store.nozzleMm).height,
                printUp: store.printUp,
                printSpin: store.printSpin,
                tab: bedTabLabel(store.printer, store.nozzleMm),
              }
            : {
                bed: [256, 256],
                height: 1,
                generic: true,
                printUp: store.printUp,
                printSpin: store.printSpin,
              }
        }
        viewBar={
          <ViewBar
            fullColor={fullColor}
            onFullColorChange={showFullColor}
            printPreview={printPreview}
            onPrintPreviewChange={showPrintPreview}
            wireframe={wireframe}
            onWireframeChange={showWireframe}
            onResetView={store.resetView}
          />
        }
        onReportBug={() => setReportOpen(true)}
        menu={
          <>
            <AppMenu
              store={store}
              fullColor={fullColor}
              onFullColorChange={showFullColor}
              printPreview={printPreview}
              onPrintPreviewChange={showPrintPreview}
              wireframe={wireframe}
              onWireframeChange={showWireframe}
              measuring={!!measure}
              onMeasuringChange={(on) => setMeasure(on ? [] : null)}
              layerPreview={layer !== null}
              // Opens at the top layer: the whole model, until the slider moves down.
              onLayerPreviewChange={(on) => setLayer(on ? Number.MAX_SAFE_INTEGER : null)}
              themePreference={theme.preference}
              onThemePreference={theme.setPreference}
              onOpenHelp={openHelp}
              onStartTour={startTour}
              onStartSetup={startSetup}
              onOpenExamples={openGallery}
              onOpenPreferences={openPreferences}
              onOpenExport={() => setExportOpen(true)}
              onOpenLibrary={openLibrary}
              onOpenFilaments={setFilamentWindow}
              onOpenLogs={openLogs}
              onOpenPrinter={setPrinterDialog}
              onOpenStickers={setStickerWindow}
              onOpenIcons={openIcons}
              onStickerSettings={showStickerSettings}
              onReportBug={() => setReportOpen(true)}
              collapsedSidebars={sidebars.collapsed}
              onToggleSidebar={sidebars.toggle}
            />
            {store.selectedSticker && !store.placeMode && !store.repositionId && (
              <StickerBar store={store} sticker={store.selectedSticker} geometry={geometry} />
            )}
          </>
        }
      />
      {libraryOpen && (
        <FilamentManager
          store={store}
          td1={td1}
          tags={tags}
          onClose={closeLibrary}
          onHelp={openHelp}
        />
      )}
      <FilamentWindows
        open={filamentWindow}
        onOpen={setFilamentWindow}
        store={store}
        td1={td1}
        tags={tags}
        onHelp={openHelp}
      />
      <StickerWindows
        open={stickerWindow}
        store={store}
        onClose={() => setStickerWindow(null)}
        onHelp={openHelp}
      />
      <ProjectSyncDialog store={store} />
      <SaveProjectDialog
        suggested={bannerSaveName}
        onSave={(name) => {
          setBannerSaveName(null)
          saveProject(store, name)
        }}
        onClose={() => setBannerSaveName(null)}
      />
      <ExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        onExported={setExportNotice}
        store={store}
        geometry={geometry}
        objectFilament={objectFilament}
      />
      <ReportDialog
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        store={store}
        href={bugReportHref}
      />
      <PrinterDialogs
        open={printerDialog}
        store={store}
        geometry={geometry}
        onClose={closePrinterDialog}
      />
      <Sidebar
        store={store}
        td1={td1}
        tags={tags}
        onAddFilament={openAddFilament}
        onOpenPrinter={setPrinterDialog}
        unusedFilaments={unusedFilaments}
        stickerSettings={stickerSettings}
        onStickerSettings={showStickerSettings}
        onOpenStickers={setStickerWindow}
        onOpenIcons={openIcons}
        autosave={autosave.state}
        geometry={geometry}
        onOpenHelp={openHelp}
        logsOpen={logsOpen}
        onCloseLogs={closeLogs}
      />
      {exportNotice !== null ? (
        <ExportNotice message={exportNotice} onClose={() => setExportNotice(null)} />
      ) : exampleSession.example?.id === DEMO_EXAMPLE_ID && !demoHintClosed ? (
        <DemoHint
          onTour={startTour}
          onOpenModel={openOwnModel}
          onClose={() => setDemoHintClosed(true)}
        />
      ) : null}
      {exampleSession.example && exampleSession.example.photos.length > 0 ? (
        <LazyPart>
          <PrintPhotoPanel
            key={exampleSession.example.id}
            example={exampleSession.example}
            onClose={exampleSession.close} />
        </LazyPart>
      ) : null}
      {galleryLoaded && (
        <LazyPart>
          <ExampleGallery
            open={galleryOpen}
            onClose={closeGallery}
            onOpenExample={exampleSession.open}
            replacing={
              !exampleOpen && (store.modelUrl || store.stickers.length)
                ? { modelName: store.modelName, stickers: store.stickers.length }
                : null
            }
          />
        </LazyPart>
      )}
      {iconsLoaded && (
        <LazyPart>
          <IconPickerDialog
            open={iconsOpen}
            onClose={closeIcons}
            onPick={(file) => addStickerImage(store, file)}
            filaments={store.filaments}
            objectColor={objectFilament?.color}
          />
        </LazyPart>
      )}
      {preferencesLoaded && (
        <LazyPart>
          <PreferencesDialog open={preferencesOpen} onClose={closePreferences} />
        </LazyPart>
      )}
      {helpLoaded && (
        <LazyPart>
          <HelpDialog
            open={helpOpen}
            topic={helpTopic}
            onClose={closeHelp}
            onStartTour={startTour}
            onStartSetup={startSetup}
          />
        </LazyPart>
      )}
      <AlphaNotice onDone={onNoticeDone} />
      {setupLoaded && (
        <LazyPart>
          <SetupDialog
            open={setupOpen}
            store={store}
            geometry={geometry}
            onAddFilament={openAddFilament}
            onClose={closeSetup}
          />
        </LazyPart>
      )}
      {tourLoaded && (
        <LazyPart>
          <Tour open={tourOpen} onClose={closeTour} />
        </LazyPart>
      )}
      {(['left', 'right'] as const).map((side) => {
        const hidden = collapsed[side]
        const label = `${hidden ? 'Show' : 'Hide'} ${side} sidebar`
        // The arrow points the way the sidebar's edge will move.
        const arrow = (side === 'left') === hidden ? '›' : '‹'
        return (
          <Fragment key={side}>
            {!hidden && (
              <div
                className={`sidebar-resizer sidebar-resizer-${side}`}
                role="separator"
                aria-orientation="vertical"
                aria-label={`Resize ${side} sidebar`}
                aria-valuemin={SIDEBAR_MIN}
                aria-valuemax={SIDEBAR_MAX}
                aria-valuenow={sidebars.widths[side]}
                tabIndex={0}
                title="Drag to resize · double-click to reset"
                onPointerDown={sidebars.startDrag(side)}
                onKeyDown={sidebars.onHandleKey(side)}
                onDoubleClick={() => sidebars.reset(side)}
              />
            )}
            <button
              type="button"
              className={`sidebar-toggle sidebar-toggle-${side}`}
              aria-label={label}
              aria-expanded={!hidden}
              title={`${label} (${shortcut(side === 'left' ? 'leftSidebar' : 'rightSidebar')})`}
              onClick={() => sidebars.toggle(side)}
            >
              {arrow}
            </button>
          </Fragment>
        )
      })}
    </div>
  )
}
