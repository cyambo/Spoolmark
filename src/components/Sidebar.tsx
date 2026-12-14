import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppStore } from '../hooks/useAppStore'
import { acquireTd1sPort, isWebSerialSupported, readTd1sOnce } from '../lib/td1s'
import { exportPrintableGlb } from '../lib/exportGlb'
import { exportPrintable3mf } from '../lib/export3mf'
import { buildFilamentMixPalette } from '../lib/color'
import { usePosterizedImage } from '../hooks/usePosterizedImage'
import {
  MAX_THICKNESS_MM,
  MIN_THICKNESS_MM,
  modelUpAxis,
  stickerInsetMm,
  stickerMatchThicknessMm,
  stickerThicknessMm,
  thicknessPatch,
} from '../lib/stickerFrame'
import { FilamentLibraryPicker } from './FilamentLibraryPicker'
import { downloadProjectJson } from '../lib/projectFile'
import {
  defaultStickerSize,
  isSupportedModelFile,
  modelBaseName,
} from '../lib/loadModelGeometry'
import { BRUSH_MAX_MM, BRUSH_MIN_MM } from '../lib/stickerBrush'
import { stickerRows } from '../lib/stickerGroups'
import { bugReportUrl } from '../lib/bugReport'
import {
  DEFAULT_CELL_MM,
  MAX_CHAMFER_MM,
  MAX_GRID,
  projectStickerFieldCached,
  stickerChamferMm,
  stickerProjectionRes,
  wrapSideAngles,
} from '../lib/stickerProjection'
import {
  clampSize,
  linkedSize,
  parseSizeInput,
  SIZE_MAX,
  SIZE_MIN,
  wrapRotation,
} from '../lib/stickerSize'
import type { Filament, FilamentMix, StickerMode } from '../types'
import {
  stickersWithPrintIssues,
  useStickerCheck,
  type StickerCheck,
} from '../hooks/useStickerCheck'
import { mixKey } from '../lib/colorPins'
import {
  CUSTOM_SETUP,
  findPrinter,
  MAX_FILAMENTS,
  MIN_FILAMENTS,
  NO_PRINTER,
  presetNozzle,
  printerOverflow,
  printerPresetName,
  printersFor,
  type PrinterProfile,
} from '../lib/printerProfiles'
import {
  BUILTIN_TEXT_FONTS,
  COMMON_SYSTEM_FONTS,
  FONT_FILE_ACCEPT,
  POPULAR_GOOGLE_FONTS,
  canListSystemFonts,
  cleanFontFamily,
  familyToCss,
  isFontAvailable,
  listSystemFonts,
  loadFontFile,
  loadGoogleFont,
  type TextFontSource,
} from '../lib/textFonts'
import {
  describePrintCheck,
  FLAG_COLORS,
  FLAG_GAP,
  FLAG_SPECK,
  FLAG_THIN,
  FLAG_THIN_COLOR,
  FLAG_THIN_WALL,
  FLAG_FOLD,
  hasPrintIssues,
  NOZZLE_OPTIONS_MM,
  printCheckPixels,
} from '../lib/printCheck'
import * as THREE from 'three'
import type { ThemePreference } from '../hooks/useTheme'

const MODES: { id: StickerMode; label: string }[] = [
  { id: 'color', label: 'Color' },
  { id: 'raise', label: 'Raise' },
  { id: 'inset', label: 'Flush' },
]

const SNAP_RAD = Math.PI / 12 // 15°

/** Keys that change a focused range slider. */
const SLIDER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'])

/**
 * Size field that edits a text draft: partial input ("1" on the way to "15",
 * or an empty field) isn't clamped mid-typing. In-range values apply as you
 * type; anything else is clamped when the field loses focus.
 */
function SizeInput({
  value,
  onFocus,
  onChange,
}: {
  value: number
  onFocus: () => void
  onChange: (size: number) => void
}) {
  const draft = useNumericDraft(value)
  return (
    <input
      className="num-input"
      type="number"
      min={SIZE_MIN}
      max={SIZE_MAX}
      step={0.5}
      value={draft.text(String(value))}
      onFocus={onFocus}
      onChange={(e) => {
        const v = parseSizeInput(e.target.value)
        if (v != null && v !== value) {
          // The store may adjust it (aspect lock limits); if so the field
          // shows what was applied.
          onChange(v)
          draft.set(e.target.value, v)
        } else {
          draft.set(e.target.value, value)
        }
      }}
      onBlur={() => {
        const text = draft.pending
        if (text != null && text.trim() !== '') {
          const v = clampSize(Number(text.replace(',', '.')))
          if (v !== value) onChange(v)
        }
        draft.clear()
      }}
    />
  )
}

/** TD in mm from user text: positive finite number, else unset (estimated). */
function parseTd(text: string): number | undefined {
  const v = Number(text.trim().replace(',', '.'))
  return text.trim() !== '' && Number.isFinite(v) && v > 0 ? v : undefined
}

/**
 * Text being typed into a numeric field, tied to the value it produced. If
 * the value changes from elsewhere while the field has focus (undo, a project
 * filling in TD), the draft no longer matches and the field shows the value.
 */
function useNumericDraft<T>(value: T) {
  const [draft, setDraft] = useState<{ text: string; value: T } | null>(null)
  return {
    text: (current: string) => (draft && Object.is(draft.value, value) ? draft.text : current),
    set: (text: string, producedValue: T) => setDraft({ text, value: producedValue }),
    clear: () => setDraft(null),
    pending: draft && Object.is(draft.value, value) ? draft.text : null,
  }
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

/** Cell size the projection really uses: larger than asked once the grid hits MAX_GRID. */
function effectiveCellMm(sticker: { width: number; height: number; cellMm?: number }): number {
  const { gridW, gridH } = stickerProjectionRes(sticker)
  return Math.max(sticker.width / gridW, sticker.height / gridH)
}

function snapRotation(rad: number): number {
  return wrapRotation(Math.round(rad / SNAP_RAD) * SNAP_RAD)
}

const THEME_OPTIONS: [ThemePreference, string, string][] = [
  ['system', 'Auto', 'Follow your browser / system light or dark setting'],
  ['light', 'Light', 'Always use the light theme'],
  ['dark', 'Dark', 'Always use the dark theme'],
]

export function Sidebar({
  store,
  geometry,
  onOpenHelp,
  themePreference,
  onThemePreference,
}: {
  store: AppStore
  /** The loaded model's prepared geometry, or null. */
  geometry: THREE.BufferGeometry | null
  /** Opens the help screen. */
  onOpenHelp: () => void
  /** Appearance: follow the system, or force light / dark. */
  themePreference: ThemePreference
  onThemePreference: (next: ThemePreference) => void
}) {
  const modelInput = useRef<HTMLInputElement>(null)
  const imgInput = useRef<HTMLInputElement>(null)
  const replaceImgInput = useRef<HTMLInputElement>(null)
  const projectInput = useRef<HTMLInputElement>(null)
  const [manualName, setManualName] = useState('')
  const [manualColor, setManualColor] = useState('#C45C26')
  const [manualTd, setManualTd] = useState('')
  const [scanning, setScanning] = useState(false)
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
  /**
   * Undoes the last printer, setup or slicer change, for Cancel when that
   * change left more filaments than the setup holds. Only offered while the
   * filaments are the ones it was made with: going over by adding filaments
   * has nothing to cancel.
   */
  const [revertPrinter, setRevertPrinter] = useState<{
    undo: () => void
    filaments: AppStore['filaments']
  } | null>(null)
  const rememberRevert = (undo: () => void) =>
    setRevertPrinter({ undo, filaments: store.filaments })
  const rememberPrinter = () => {
    const { printerId, filamentSetupId, setPrinterId } = store
    rememberRevert(() => setPrinterId(printerId, filamentSetupId))
  }
  const canRevert = revertPrinter != null && revertPrinter.filaments === store.filaments
  /**
   * Filaments ticked to keep when the printer setup holds fewer than are
   * loaded; null until one is ticked or unticked.
   */
  const [trimChoice, setTrimChoice] = useState<string[] | null>(null)
  const trimDialog = useRef<HTMLDialogElement>(null)
  const overCapacity = store.filaments.length > store.filamentCapacity
  /**
   * Printer + setup whose capacity the user chose to go over ("Keep all"):
   * no more pop-ups for it until another printer or setup is picked.
   */
  const [overAccepted, setOverAccepted] = useState<string | null>(null)
  const setupKey = `${store.printerId}|${store.filamentSetupId}`
  const showTrim = overCapacity && overAccepted !== setupKey
  // Starts with the object filament, then the list in order, up to the limit.
  const trimKeep = showTrim
    ? (trimChoice?.filter((id) => store.filaments.some((f) => f.id === id)) ??
      [...store.filaments]
        .sort(
          (a, b) =>
            Number(b.id === store.baseFilamentId) - Number(a.id === store.baseFilamentId),
        )
        .slice(0, store.filamentCapacity)
        .map((f) => f.id))
    : null
  const setTrimKeep = (update: (cur: string[]) => string[]) => {
    if (trimKeep) setTrimChoice(update(trimKeep))
  }
  useEffect(() => {
    const d = trimDialog.current
    if (!d) return
    if (showTrim && !d.open) d.showModal()
    else if (!showTrim && d.open) d.close()
  }, [showTrim])
  const keepAllFilaments = () => {
    setRevertPrinter(null)
    setTrimChoice(null)
    setOverAccepted(setupKey)
    store.setStatus(
      `Keeping all ${store.filaments.length} filaments · more than the ${store.filamentCapacity} the setup holds`,
    )
  }
  /** Cancel (or Esc): undo the printer change if one caused this, else keep all. */
  const cancelTrim = () => {
    if (!canRevert) {
      keepAllFilaments()
      return
    }
    revertPrinter.undo()
    setRevertPrinter(null)
    setTrimChoice(null)
  }
  const confirmTrim = () => {
    if (!trimKeep) return
    setRevertPrinter(null)
    setTrimChoice(null)
    store.keepFilaments(trimKeep)
  }
  /** Why no more filaments can be added, for buttons and status. */
  const filamentsFullMessage = `Maximum ${MAX_FILAMENTS} filaments`
  const filamentsFull = store.filaments.length >= MAX_FILAMENTS
  /** "Bambu A1 mini with AMS lite", for the capacity messages. */
  const setupName =
    store.printer && store.filamentSetup
      ? `${store.printer.label} with ${store.filamentSetup.label.replace(/ \(.*\)$/, '').replace(/^No /, 'no ')}`
      : null
  const chooseSlicer = (target: typeof store.slicerTarget) => {
    const prev = store.slicerTarget
    if (prev === target) return
    rememberRevert(() => store.setSlicerTarget(prev))
    store.setSlicerTarget(target)
  }
  const chooseSetup = (setupId: string) => {
    const { filamentSetupId, setFilamentSetupId } = store
    rememberRevert(() => setFilamentSetupId(filamentSetupId))
    setFilamentSetupId(setupId)
  }
  const choosePrinter = (id: string) => {
    rememberPrinter()
    store.setPrinterId(id)
    const p = findPrinter(id, store.slicerTarget)
    if (!p || !geometry) return
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    const s = geometry.boundingBox!.getSize(new THREE.Vector3())
    const over = printerOverflow(p, [s.x, s.y, s.z])
    if (over.length) setTooBig({ printer: p, over })
  }
  const scanAbort = useRef<AbortController | null>(null)
  const [exporting, setExporting] = useState(false)
  /** When on, width/height sliders stay proportional (equal when square). */
  const [lockAspect, setLockAspect] = useState(true)
  const [textValue, setTextValue] = useState('')
  const [textColor, setTextColor] = useState('#1A1A1A')
  const [textBold, setTextBold] = useState(true)
  const [textFontSource, setTextFontSource] = useState<TextFontSource>('builtin')
  const [builtinFont, setBuiltinFont] = useState(BUILTIN_TEXT_FONTS[0]!.label)
  const [systemFont, setSystemFont] = useState('Arial')
  const [systemFontList, setSystemFontList] = useState<string[] | null>(null)
  const [googleFont, setGoogleFont] = useState('')
  /** Google family that has finished downloading and can be drawn. */
  const [googleLoaded, setGoogleLoaded] = useState<string | null>(null)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [fontError, setFontError] = useState<string | null>(null)
  /** Uploaded font: the file's name and the family it was registered as. */
  const [uploadedFont, setUploadedFont] = useState<{ fileName: string; family: string } | null>(
    null,
  )
  const fontFileInput = useRef<HTMLInputElement>(null)
  const systemFontFamily = cleanFontFamily(systemFont)
  const googleFontFamily = cleanFontFamily(googleFont)
  const systemFontMissing = useMemo(
    () => textFontSource === 'system' && !!systemFontFamily && !isFontAvailable(systemFontFamily),
    [textFontSource, systemFontFamily],
  )
  const textFontCss =
    textFontSource === 'builtin'
      ? (BUILTIN_TEXT_FONTS.find((f) => f.label === builtinFont) ?? BUILTIN_TEXT_FONTS[0]!).css
      : textFontSource === 'system'
        ? systemFontFamily
          ? familyToCss(systemFontFamily)
          : null
        : textFontSource === 'upload'
          ? uploadedFont
            ? familyToCss(uploadedFont.family)
            : null
          : googleLoaded && googleLoaded === googleFontFamily
            ? familyToCss(googleLoaded)
            : null
  const fetchGoogleFont = async (): Promise<string | null> => {
    if (!googleFontFamily) {
      setFontError('Enter a Google Fonts family name')
      return null
    }
    if (googleLoaded === googleFontFamily) return familyToCss(googleFontFamily)
    setGoogleLoading(true)
    setFontError(null)
    try {
      await loadGoogleFont(googleFontFamily)
      setGoogleLoaded(googleFontFamily)
      return familyToCss(googleFontFamily)
    } catch (err) {
      setFontError(err instanceof Error ? err.message : 'Font failed to load')
      return null
    } finally {
      setGoogleLoading(false)
    }
  }
  const [showTextPanel, setShowTextPanel] = useState(false)
  const [showAdvanced, setShowAdvanced] = useState(false)

  const objectFilament =
    store.filaments.find((f) => f.id === store.baseFilamentId) ?? store.filaments[0] ?? null
  const selectedCheck = useStickerCheck({
    sticker: store.selectedSticker,
    stickers: store.stickers,
    geometry,
    filaments: store.filaments,
    objectFilament,
    nozzleMm: store.nozzleMm,
  })
  const selectedLocked = !!store.selectedSticker?.locked
  const rows = useMemo(() => stickerRows(store.stickers), [store.stickers])
  const selectedGroupId = store.selectedSticker?.groupId
  const selectedCopies = selectedGroupId
    ? store.stickers.filter((s) => s.groupId === selectedGroupId).length
    : 1
  // Wrap: which sides of the selected sticker run 90° or more round the model
  // (measured without the back cut, on a coarse grid) — they get the
  // "Don't wrap to back" option.
  const sel = store.selectedSticker
  const selWrap = sel?.mapping === 'wrap'
  const selPosition = sel?.position
  const selNormal = sel?.normal
  const selRotation = sel?.rotation ?? 0
  const selWidth = sel?.width ?? 0
  const selHeight = sel?.height ?? 0
  const wrapBackSides = useMemo(() => {
    if (!geometry || !selWrap || !selPosition || !selNormal) return []
    const field = projectStickerFieldCached(
      geometry,
      {
        position: selPosition,
        normal: selNormal,
        rotation: selRotation,
        width: selWidth,
        height: selHeight,
        mapping: 'wrap',
      },
      48,
    )
    const angles = wrapSideAngles(field)
    return (Object.keys(angles) as (keyof typeof angles)[]).filter((side) => angles[side] >= 90)
  }, [geometry, selWrap, selPosition, selNormal, selRotation, selWidth, selHeight])

  // GLB export turns the model to glTF's +Y up from the file's own up axis.
  const modelUp = modelUpAxis(store.modelKind)[2] === 1 ? 'z' : 'y'

  const mixPaletteSize = useMemo(
    () =>
      buildFilamentMixPalette(store.filaments, 32, {
        objectFilament,
        thicknessMm: store.selectedSticker
          ? stickerMatchThicknessMm(store.selectedSticker)
          : 0.4,
      }).length,
    [store.filaments, objectFilament, store.selectedSticker],
  )

  const colorSliderMax = Math.min(32, Math.max(store.filaments.length, mixPaletteSize))
  const colorSliderMin = Math.max(1, store.filaments.length)

  const onModel = (file: File | undefined) => {
    if (!file) return
    if (!isSupportedModelFile(file)) {
      store.setStatus('Please choose an .stl, .obj or .3mf file')
      return
    }
    void store.loadModel(file)
  }

  const onImage = (file: File | undefined) => {
    if (!file) return
    void store.beginPlaceImageFile(file).catch((err) =>
      store.setStatus(err instanceof Error ? err.message : 'Could not read image'),
    )
  }

  const addManual = () => {
    if (filamentsFull) {
      store.setStatus(filamentsFullMessage)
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

  /** Add a FilamentColors swatch (or find it if already added). Null when full. */
  const addLibraryFilament = (filament: Omit<Filament, 'id'>): Filament | null => {
    const existing =
      filament.libraryId != null
        ? store.filaments.find((f) => f.libraryId === filament.libraryId)
        : undefined
    if (existing) {
      store.setStatus(`${filament.name} is already in your filaments`)
      return existing
    }
    if (filamentsFull) {
      store.setStatus(filamentsFullMessage)
      return null
    }
    return store.addFilament(filament)
  }

  /** Scan a spool with the TD-1; `onAdded` gets the new filament. */
  const scanTd1s = async (forcePrompt = false, onAdded?: (f: Filament) => void) => {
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
      onAdded?.(added)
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

  /** " · …" note naming stickers the print check flags, or "". */
  const printIssueNote = async (g: THREE.BufferGeometry) => {
    const names = await stickersWithPrintIssues({
      stickers: store.stickers,
      geometry: g,
      filaments: store.filaments,
      objectFilament,
      nozzleMm: store.nozzleMm,
    })
    if (!names.length) return ''
    const list = names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} +${names.length - 3}`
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
      const slicerLabel =
        store.slicerTarget === 'orca'
          ? 'Orca Slicer'
          : store.slicerTarget === 'bambu'
            ? 'Bambu Studio'
            : 'PrusaSlicer'
      store.setStatus(`Building 3MF for ${slicerLabel}…`)
      const result = await exportPrintable3mf({
        baseGeometry: geometry,
        baseName: `${baseName}_base`,
        stickers: store.stickers,
        filaments: store.filaments,
        objectFilamentId: store.baseFilamentId,
        slicer: store.slicerTarget,
        printer: store.printer,
        nozzleMm: store.nozzleMm,
        filename: `${baseName}-stickers.3mf`,
      })
      const warn =
        store.slicerTarget === 'prusa'
          ? result.slotCount > 5
            ? ` · note: ${result.slotCount} solid slots (MMU often has 5; XL has 5 tools)`
            : ' · open as project'
          : result.warnedOver16
            ? ` · note: ${result.slotCount} slots (mixed-filament prefers ≤16)`
            : ''
      const objName = objectFilament?.name ?? `slot ${result.objectFilamentIndex + 1}`
      const mixLabel =
        store.slicerTarget === 'prusa'
          ? `${result.mixCount} solid mix slots`
          : `${result.mixCount} mixes`
      const meshWarn = result.baseNotWatertight
        ? ` · model isn't watertight, exported as-is (${slicerLabel} will repair it on import)`
        : ''
      const printerNote = store.printer
        ? store.slicerTarget === 'prusa'
          ? ` · centred on a ${store.printer.label} bed`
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

  /** Full-colour textured GLB: the image's own colours, for full-colour printers and renders. */
  const doExportGlb = async () => {
    if (!geometry) {
      store.setStatus('Load a model first')
      return
    }
    setExporting(true)
    try {
      store.setStatus('Building full-color GLB…')
      const baseName = modelBaseName(store.modelName, 'model')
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

  const saveProject = () => {
    const project = store.buildProject()
    const base = modelBaseName(store.modelName, 'project')
    downloadProjectJson(project, `${base}-stickers`)
    store.setStatus('Project saved (.spoolmark.json)')
  }

  return (
    <>
      <aside className="sidebar sidebar-left" aria-label="Project">
        <header className="brand">
          <div className="brand-text">
            <div className="brand-mark">Spoolmark</div>
            <div className="brand-sub">
              Model → filament mixes → 3MF
            </div>
          </div>
          <button
            type="button"
            className="btn ghost help-button"
            onClick={onOpenHelp}
            aria-haspopup="dialog"
            title="Help (?)"
          >
            <span className="help-button-icon" aria-hidden="true">?</span>
            Help
          </button>
        </header>

        <div className="theme-toggle" role="radiogroup" aria-label="Theme">
          <span className="theme-toggle-label">Theme</span>
          {THEME_OPTIONS.map(([value, label, hint]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={themePreference === value}
              className={`chip${themePreference === value ? ' on' : ''}`}
              title={hint}
              onClick={() => onThemePreference(value)}
            >
              {label}
            </button>
          ))}
        </div>

        <section className="panel">
          <h2>Model</h2>
          <input
            ref={modelInput}
            type="file"
            accept=".stl,.obj,.3mf,model/stl,model/obj,model/3mf,text/plain"
            hidden
            onChange={(e) => {
              onModel(e.target.files?.[0])
              // Clear so choosing the same file again still fires onChange.
              e.target.value = ''
            }}
          />
          <input
            ref={projectInput}
            type="file"
            accept=".json,.spoolmark.json,application/json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (!file) return
              void store.loadProject(file).catch((err) =>
                store.setStatus(err instanceof Error ? err.message : 'Could not load project'),
              )
              e.target.value = ''
            }}
          />
          <button type="button" className="btn primary" onClick={() => modelInput.current?.click()}>
            Upload STL / OBJ / 3MF
          </button>
          {store.modelName && <p className="meta">{store.modelName}</p>}
          <div className="mode-row">
            <button type="button" className="btn ghost" onClick={() => store.resetView()}>
              Reset view
            </button>
            <button type="button" className="btn ghost" onClick={saveProject} disabled={!store.modelUrl && !store.stickers.length}>
              Save project
            </button>
            <button type="button" className="btn ghost" onClick={() => projectInput.current?.click()}>
              Open…
            </button>
          </div>
          <p className="hint">
            Drag to rotate · scroll to scale · view cube (bottom left) snaps to faces · Esc cancels place · ⌘/Ctrl+Z undo · Del deletes
          </p>
        </section>

        <section className="panel">
          <h2>Filaments</h2>
          <label>
            Printer filament count
            <input
              type="range"
              min={MIN_FILAMENTS}
              max={MAX_FILAMENTS}
              step={1}
              value={store.filamentSlotCount}
              onChange={(e) => store.setFilamentSlotCount(Number(e.target.value))}
            />
            <span className="meta">
              {store.filamentSetup
                ? `${store.filamentSlotCount} of ${store.filamentCapacity} slots`
                : `${store.filamentSlotCount} slots`}
            </span>
          </label>
          {setupName && (
            <p className={`hint${overCapacity ? ' warn' : ''}`}>
              {overCapacity
                ? `More than the ${store.filamentCapacity} the ${setupName} holds: swap the rest by hand during the print.`
                : `The ${setupName} holds ${store.filamentCapacity}.`}{' '}
              Change it under <strong>Filament setup</strong> in the Export panel.
              {!overCapacity &&
                store.filamentSetup!.slots < MIN_FILAMENTS &&
                ' Stickers need a second filament: without a multi-material unit, swap it by hand.'}
            </p>
          )}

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
                  onChange={(e) =>
                    store.updateFilament(f.id, { color: e.target.value.toUpperCase() })
                  }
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

          {!filamentsFull && (
            <div className="row">
              <input
                placeholder="Name"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
              />
              <input
                type="color"
                value={manualColor}
                onChange={(e) => setManualColor(e.target.value)}
              />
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
            disabled={scanning || filamentsFull}
            addedIds={store.filaments.map((f) => f.libraryId)}
            onAdd={(filament) => void addLibraryFilament(filament)}
            onStatus={(message) => store.setStatus(message)}
          />

          <button
            type="button"
            className="btn secondary"
            onClick={() => void scanTd1s(false)}
            disabled={scanning || filamentsFull}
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
              disabled={filamentsFull}
            >
              Pick USB port…
            </button>
          )}
          <p className="hint">
            Spoolmark listens for the TD-1's readings (and sends <code>connect</code> →{' '}
            <code>P</code> only if it stays silent). The name in the Add row is used for the scan. If Chrome shows <code>TD-1 … Paired</code> with Connect grayed out, Cancel
            and use <strong>Scan with TD-1 (USB)</strong> (no dialog). First-time: Pick USB port →{' '}
            <code>cu.usbmodem…</code> → Connect, then <strong>insert filament</strong>. Close HueForge
            if it locks the port.
          </p>
          {!isWebSerialSupported() && (
            <p className="hint warn">Web Serial unavailable here — use Chrome/Edge desktop.</p>
          )}
        </section>

        <section className="panel export">
          <h2>Export</h2>
          <p className="hint">Nozzle (print check)</p>
          <div className="mode-row" role="group" aria-label="Nozzle for the print check">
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
          <p className="hint">Slicer target (tags the 3MF project for import)</p>
          <div className="mode-row">
            <button
              type="button"
              className={`chip ${store.slicerTarget === 'orca' ? 'on' : ''}`}
              onClick={() => chooseSlicer('orca')}
            >
              Orca
            </button>
            <button
              type="button"
              className={`chip ${store.slicerTarget === 'bambu' ? 'on' : ''}`}
              onClick={() => chooseSlicer('bambu')}
            >
              Bambu
            </button>
            <button
              type="button"
              className={`chip ${store.slicerTarget === 'prusa' ? 'on' : ''}`}
              onClick={() => chooseSlicer('prusa')}
            >
              Prusa
            </button>
          </div>
          <label className="hint" htmlFor="export-printer">
            Printer
          </label>
          <select
            id="export-printer"
            className="select-input"
            value={store.printerId}
            onChange={(e) => choosePrinter(e.target.value)}
          >
            <option value={NO_PRINTER}>Keep the slicer's printer</option>
            {printersFor(store.slicerTarget).map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          {store.printer && (
            <>
              <label className="hint" htmlFor="export-filament-setup">
                Filament setup
              </label>
              <select
                id="export-filament-setup"
                className="select-input"
                value={store.filamentSetupId}
                onChange={(e) => chooseSetup(e.target.value)}
              >
                {store.printer.setups.map((s) => (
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
              {store.slicerTarget === 'prusa'
                ? `Centres the model on the ${store.printer.label} bed. Pick the printer in PrusaSlicer.`
                : `Opens with ${printerPresetName(store.printer, store.nozzleMm)} selected${
                    presetNozzle(store.printer, store.nozzleMm) !== store.nozzleMm
                      ? ` (no ${store.nozzleMm} mm preset)`
                      : ''
                  }.`}
            </p>
          )}
          <button
            type="button"
            className="btn primary wide"
            disabled={!store.modelUrl || exporting}
            onClick={doExport}
          >
            {exporting
              ? 'Exporting…'
              : store.slicerTarget === 'orca'
                ? 'Download 3MF for Orca'
                : store.slicerTarget === 'bambu'
                  ? 'Download 3MF for Bambu'
                  : 'Download 3MF for Prusa'}
          </button>
          <p className="hint">
            {store.slicerTarget === 'prusa'
              ? 'PrusaSlicer project: each mix is a solid MMU/XL extruder slot (recipe color). Open as project; load parts as separate objects if prompted.'
              : '3MF with physical filaments plus mixed-filament slots (Orca/Bambu bbs format).'}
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
        </section>

        <footer className="sidebar-footer">
          Free software under{' '}
          <a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noreferrer">
            AGPL-3.0-or-later
          </a>
          {' · '}
          <a href="https://github.com/cyambo/Spoolmark" target="_blank" rel="noreferrer">
            Source code
          </a>
          {' · '}
          <a
            href={bugReportUrl({
              commit: __APP_COMMIT__,
              slicerTarget: store.slicerTarget,
              modelKind: store.modelKind,
              stickerCount: store.stickers.length,
              filamentCount: store.filaments.length,
              userAgent: navigator.userAgent,
              webSerial: isWebSerialSupported(),
              location: window.location.origin + window.location.pathname,
            })}
            target="_blank"
            rel="noreferrer"
            title="Opens a new GitHub issue with diagnostics filled in. Nothing is sent until you submit it."
          >
            Report a bug
          </a>
          {' · '}
          <a href={`${import.meta.env.BASE_URL}THIRD_PARTY_NOTICES.md`} target="_blank" rel="noreferrer">
            Notices
          </a>
        </footer>
      </aside>
      <aside className="sidebar sidebar-right" aria-label="Stickers">
        <section className="panel">
          <h2>Stickers</h2>
          <div className="mode-row">
            <button
              type="button"
              className="btn ghost"
              disabled={!store.canUndo}
              onClick={() => store.undo()}
              title="Undo (⌘/Ctrl+Z)"
            >
              Undo
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={!store.canRedo}
              onClick={() => store.redo()}
              title="Redo (⌘/Ctrl+Y)"
            >
              Redo
            </button>
          </div>
          <input
            ref={imgInput}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
            hidden
            onChange={(e) => {
              onImage(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <input
            ref={replaceImgInput}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              const id = store.selectedStickerId
              if (file && id) {
                void store.replaceStickerImage(id, file).catch((err) =>
                  store.setStatus(err instanceof Error ? err.message : 'Replace failed'),
                )
              }
              e.target.value = ''
            }}
          />
          <button
            type="button"
            className="btn primary"
            disabled={!store.modelUrl}
            onClick={() => imgInput.current?.click()}
          >
            Add sticker image
          </button>
          <button
            type="button"
            className="btn secondary"
            disabled={!store.modelUrl}
            onClick={() => setShowTextPanel((v) => !v)}
          >
            {showTextPanel ? 'Hide text sticker' : 'Add text sticker'}
          </button>
          {showTextPanel && (
            <div className="text-sticker-panel">
              <label>
                Text
                <textarea
                  rows={2}
                  value={textValue}
                  placeholder="Name, logo wordmark…"
                  onChange={(e) => setTextValue(e.target.value)}
                />
              </label>
              <label>
                Font
                <select
                  className="select-input"
                  value={textFontSource}
                  onChange={(e) => {
                    setTextFontSource(e.target.value as TextFontSource)
                    setFontError(null)
                  }}
                >
                  <option value="builtin">Built-in</option>
                  <option value="system">Installed on this computer</option>
                  <option value="google">Google Fonts</option>
                  <option value="upload">Font file…</option>
                </select>
              </label>
              {textFontSource === 'builtin' && (
                <select
                  className="select-input"
                  aria-label="Built-in font"
                  value={builtinFont}
                  onChange={(e) => setBuiltinFont(e.target.value)}
                >
                  {BUILTIN_TEXT_FONTS.map((f) => (
                    <option key={f.label} value={f.label}>
                      {f.label}
                    </option>
                  ))}
                </select>
              )}
              {textFontSource === 'system' && (
                <>
                  <div className="font-name-row">
                    <input
                      className="select-input"
                      aria-label="Installed font name"
                      list="text-sticker-system-fonts"
                      value={systemFont}
                      placeholder="Font name, e.g. Futura"
                      onChange={(e) => setSystemFont(e.target.value)}
                    />
                    {canListSystemFonts() && !systemFontList && (
                      <button
                        type="button"
                        className="btn ghost"
                        title="Ask the browser for the list of fonts installed on this computer"
                        onClick={() => {
                          setFontError(null)
                          listSystemFonts()
                            .then(setSystemFontList)
                            .catch(() =>
                              setFontError('Font list not available; type a font name instead'),
                            )
                        }}
                      >
                        List fonts
                      </button>
                    )}
                  </div>
                  <datalist id="text-sticker-system-fonts">
                    {(systemFontList ?? COMMON_SYSTEM_FONTS).map((f) => (
                      <option key={f} value={f} />
                    ))}
                  </datalist>
                  {systemFontMissing && (
                    <p className="hint warn">
                      “{systemFontFamily}” isn't installed here; the text would use a fallback
                      font.
                    </p>
                  )}
                </>
              )}
              {textFontSource === 'google' && (
                <>
                  <div className="font-name-row">
                    <input
                      className="select-input"
                      aria-label="Google Fonts family"
                      list="text-sticker-google-fonts"
                      value={googleFont}
                      placeholder="Family name, e.g. Bebas Neue"
                      onChange={(e) => {
                        setGoogleFont(e.target.value)
                        setFontError(null)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void fetchGoogleFont()
                      }}
                    />
                    <button
                      type="button"
                      className="btn ghost"
                      disabled={googleLoading || !googleFontFamily || googleLoaded === googleFontFamily}
                      onClick={() => void fetchGoogleFont()}
                    >
                      {googleLoading ? 'Loading…' : 'Load'}
                    </button>
                  </div>
                  <datalist id="text-sticker-google-fonts">
                    {POPULAR_GOOGLE_FONTS.map((f) => (
                      <option key={f} value={f} />
                    ))}
                  </datalist>
                  <p className="hint">
                    Any family from fonts.google.com. Loading one downloads it from Google's
                    servers.
                  </p>
                </>
              )}
              {textFontSource === 'upload' && (
                <div className="font-name-row">
                  <input
                    ref={fontFileInput}
                    type="file"
                    accept={FONT_FILE_ACCEPT}
                    hidden
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ''
                      if (!file) return
                      setFontError(null)
                      loadFontFile(file)
                        .then((family) => setUploadedFont({ fileName: file.name, family }))
                        .catch((err) =>
                          setFontError(err instanceof Error ? err.message : 'Font failed to load'),
                        )
                    }}
                  />
                  <span className="font-file-name">
                    {uploadedFont ? uploadedFont.fileName : 'TTF, OTF, WOFF or WOFF2'}
                  </span>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => fontFileInput.current?.click()}
                  >
                    {uploadedFont ? 'Change…' : 'Choose file…'}
                  </button>
                </div>
              )}
              {fontError && <p className="hint warn">{fontError}</p>}
              {textFontCss && (
                <div
                  className="text-sticker-preview"
                  style={{
                    fontFamily: textFontCss,
                    fontWeight: textBold ? 700 : 400,
                    color: textColor,
                  }}
                >
                  {textValue.trim() || 'Spoolmark'}
                </div>
              )}
              <div className="row">
                <label className="inline-label">
                  Color
                  <input
                    type="color"
                    value={textColor}
                    onChange={(e) => setTextColor(e.target.value.toUpperCase())}
                  />
                </label>
                <button
                  type="button"
                  className={`chip ${textBold ? 'on' : ''}`}
                  onClick={() => setTextBold((v) => !v)}
                >
                  Bold
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={
                    !store.modelUrl ||
                    !textValue.trim() ||
                    googleLoading ||
                    (textFontSource === 'system' && !systemFontFamily) ||
                    (textFontSource === 'upload' && !uploadedFont)
                  }
                  onClick={async () => {
                    const fontFamily =
                      textFontSource === 'google' ? await fetchGoogleFont() : textFontCss
                    if (!fontFamily) return
                    store
                      .beginPlaceTextSticker({
                        text: textValue,
                        color: textColor,
                        bold: textBold,
                        fontFamily,
                      })
                      .catch((err) =>
                        store.setStatus(err instanceof Error ? err.message : 'Text failed'),
                      )
                  }}
                >
                  Place text
                </button>
              </div>
            </div>
          )}
          {store.placeMode && !store.repositionId && store.pendingImage && (
            <StickerBrushPanel store={store} geometry={geometry} />
          )}
          {store.placeMode && (
            <button
              type="button"
              className={store.stampCount > 0 ? 'btn' : 'btn ghost'}
              onClick={() => store.cancelPlaceMode()}
              title="Esc"
            >
              {store.stampCount > 0 ? `Done placing (${store.stampCount})` : 'Cancel placement'}
            </button>
          )}

          <p className="hint">
            List order is the print stack — bottom first, top last. Overlaps composite with TD +
            alpha; upper shells offset outward. PNG / JPEG / WebP / SVG.
          </p>
          <ul className="sticker-list">
            {rows.map(({ lead: s, members }, i) => (
              <StickerListItem
                key={s.groupId ?? s.id}
                sticker={s}
                copies={members.length}
                index={i}
                total={rows.length}
                active={members.some((m) => m.id === store.selectedStickerId)}
                filaments={store.filaments}
                objectFilament={objectFilament}
                stickers={store.stickers}
                geometry={geometry}
                nozzleMm={store.nozzleMm}
                onSelect={() =>
                  // Clicking a group's row keeps whichever copy was picked in the view.
                  store.setSelectedStickerId(
                    members.some((m) => m.id === store.selectedStickerId)
                      ? store.selectedStickerId
                      : s.id,
                  )
                }
                onMove={(delta) => store.moveSticker(s.id, delta)}
                onToggleHidden={() => store.setStickerHidden(s.id, !s.hidden)}
                onToggleLocked={() => store.setStickerLocked(s.id, !s.locked)}
              />
            ))}
          </ul>

          {store.stickers.length > 0 && (
            <button type="button" className="btn ghost danger" onClick={() => store.clearStickers()}>
              Clear all stickers
            </button>
          )}

          {store.selectedSticker && (
            <div className="sticker-editor">
              {selectedCopies > 1 && (
                <div className="group-bar">
                  <span className="meta">
                    Group of {selectedCopies} — edits apply to every copy. Move (R) and delete
                    (Del) act on the copy you picked in the view.
                  </span>
                  <div className="mode-row">
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() => store.ungroupSticker(store.selectedSticker!.id)}
                    >
                      Ungroup
                    </button>
                    <button
                      type="button"
                      className="btn ghost danger"
                      disabled={selectedLocked}
                      onClick={() => store.removeGroup(store.selectedSticker!.id)}
                    >
                      Delete all {selectedCopies}
                    </button>
                  </div>
                </div>
              )}
              <label>
                Name
                <input
                  value={store.selectedSticker.name}
                  onFocus={() => store.checkpointHistory()}
                  onChange={(e) =>
                    store.updateSticker(store.selectedSticker!.id, { name: e.target.value })
                  }
                />
              </label>

              <div className="mode-row">
                <button
                  type="button"
                  className={`chip ${store.selectedSticker.hidden ? 'on' : ''}`}
                  aria-pressed={!!store.selectedSticker.hidden}
                  onClick={() =>
                    store.setStickerHidden(store.selectedSticker!.id, !store.selectedSticker!.hidden)
                  }
                  title="Hide in the 3D view (H). Hidden stickers are still exported."
                >
                  {store.selectedSticker.hidden ? 'Hidden in view' : 'Hide in view'}
                </button>
                <button
                  type="button"
                  className={`chip ${selectedLocked ? 'on' : ''}`}
                  aria-pressed={selectedLocked}
                  onClick={() => store.setStickerLocked(store.selectedSticker!.id, !selectedLocked)}
                  title="Lock (L): clicks in the view pass through it; it can't be moved, edited or deleted"
                >
                  {selectedLocked ? 'Sticker locked' : 'Lock sticker'}
                </button>
              </div>
              {selectedLocked && (
                <p className="hint">
                  Locked — clicks in the view go through it to whatever is below. Unlock to edit.
                </p>
              )}

              <PrintCheckPanel result={selectedCheck} nozzleMm={store.nozzleMm} />

              <fieldset className="plain-fieldset" disabled={selectedLocked}>

              <PosterizePreview
                imageDataUrl={store.selectedSticker.imageDataUrl}
                filaments={store.filaments}
                maxColors={store.selectedSticker.maxColors}
                objectFilament={objectFilament}
                thicknessMm={stickerMatchThicknessMm(store.selectedSticker)}
                stickers={store.stickers}
                stickerId={store.selectedSticker.id}
                geometry={geometry}
              />
              <StickerColorPanel
                result={selectedCheck}
                sticker={store.selectedSticker}
                filaments={store.filaments}
                filamentsFullMessage={filamentsFull ? filamentsFullMessage : null}
                baseFilamentId={store.baseFilamentId}
                scanning={scanning}
                onPick={(filamentId) =>
                  store.setStickerSolidFilament(store.selectedSticker!.id, filamentId)
                }
                onScan={() => {
                  const id = store.selectedSticker!.id
                  void scanTd1s(false, (f) => store.setStickerSolidFilament(id, f.id))
                }}
                onCancelScan={() => scanAbort.current?.abort()}
                onAddLibrary={(filament) => {
                  const f = addLibraryFilament(filament)
                  if (f) store.setStickerSolidFilament(store.selectedSticker!.id, f.id)
                }}
                onStatus={(message) => store.setStatus(message)}
              />
              <ColorPinsPanel
                result={selectedCheck}
                sticker={store.selectedSticker}
                filaments={store.filaments}
                onPin={(from, to) => store.setColorPin(store.selectedSticker!.id, from, to)}
                onClear={() => store.clearColorPins(store.selectedSticker!.id)}
              />

              <div className="mode-row">
                <button
                  type="button"
                  className="btn ghost"
                  disabled={
                    store.stickers.findIndex((s) => s.id === store.selectedSticker!.id) <= 0
                  }
                  onClick={() => store.moveSticker(store.selectedSticker!.id, -1)}
                >
                  Stack down
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={
                    store.stickers.findIndex((s) => s.id === store.selectedSticker!.id) >=
                    store.stickers.length - 1
                  }
                  onClick={() => store.moveSticker(store.selectedSticker!.id, 1)}
                >
                  Stack up
                </button>
              </div>

              <div className="mode-row">
                <button
                  type="button"
                  className="btn ghost"
                  disabled={!store.modelUrl}
                  onClick={() => store.beginRepositionSticker(store.selectedSticker!.id)}
                  title="Reposition (R)"
                >
                  Move
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => store.duplicateSticker(store.selectedSticker!.id)}
                  title="Duplicate (⌘/Ctrl+D)"
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => replaceImgInput.current?.click()}
                >
                  Replace image
                </button>
              </div>

              <div className="mode-row">
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => void store.flipSelectedSticker({ horizontal: true })}
                >
                  Flip H
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => void store.flipSelectedSticker({ vertical: true })}
                >
                  Flip V
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() =>
                    void store.dropBackgroundOnSelected().catch((err) =>
                      store.setStatus(err instanceof Error ? err.message : 'Drop bg failed'),
                    )
                  }
                  title="Make near-white pixels transparent"
                >
                  Drop bg
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() =>
                    void store.flattenColorsOnSelected().catch((err) =>
                      store.setStatus(err instanceof Error ? err.message : 'Flatten failed'),
                    )
                  }
                  title="Solid colours with hard edges: removes anti-aliasing, so soft edges don't print as an extra colour or a see-through fringe. Best for logos and flat art, not photos."
                >
                  Flatten
                </button>
              </div>

              <div className="mode-row">
                {MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`chip ${store.selectedSticker!.mode === m.id ? 'on' : ''}`}
                    onClick={() => store.setStickerMode(store.selectedSticker!.id, m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="mode-row" role="group" aria-label="How the sticker goes on">
                {(
                  [
                    { id: 'wrap', label: 'Wrap', title: 'Lay it on the surface like vinyl — follows curves all the way round' },
                    { id: 'project', label: 'Project', title: 'Shoot it straight along the surface normal — best on rough, bumpy models' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    title={m.title}
                    className={`chip ${(store.selectedSticker!.mapping ?? 'project') === m.id ? 'on' : ''}`}
                    aria-pressed={(store.selectedSticker!.mapping ?? 'project') === m.id}
                    onClick={() =>
                      store.updateSticker(store.selectedSticker!.id, { mapping: m.id }, { record: true })
                    }
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              {store.selectedSticker.mapping === 'wrap' &&
                (wrapBackSides.length > 0 || store.selectedSticker.noWrapBack) && (
                  <div className="mode-row">
                    <button
                      type="button"
                      className={`chip ${store.selectedSticker.noWrapBack ? 'on' : ''}`}
                      aria-pressed={!!store.selectedSticker.noWrapBack}
                      title="Stop the sticker where the surface turns more than 90° away, instead of wrapping round onto the back"
                      onClick={() =>
                        store.updateSticker(
                          store.selectedSticker!.id,
                          { noWrapBack: store.selectedSticker!.noWrapBack ? undefined : true },
                          { record: true },
                        )
                      }
                    >
                      Don't wrap to back
                    </button>
                    {wrapBackSides.length > 0 && (
                      <span className="meta">Wraps 90°+ on the {wrapBackSides.join(', ')}</span>
                    )}
                  </div>
                )}

              <div className="inline-label">
                <span>Size</span>
                <button
                  type="button"
                  className={`chip ${lockAspect ? 'on' : ''}`}
                  aria-pressed={lockAspect}
                  title={
                    lockAspect
                      ? 'Width and height are locked — move either slider to scale both'
                      : 'Lock width and height to the same aspect'
                  }
                  onClick={() => setLockAspect((v) => !v)}
                >
                  {lockAspect ? 'Locked' : 'Lock'}
                </button>
              </div>
              <label>
                Width (mm-ish)
                <div className="slider-with-num">
                  <input
                    type="range"
                    min={SIZE_MIN}
                    max={SIZE_MAX}
                    step={0.5}
                    value={store.selectedSticker.width}
                    onPointerDown={() => store.checkpointHistory()}
                    onKeyDown={(e) => {
                      if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                    }}
                    onChange={(e) => {
                      const next = Number(e.target.value)
                      const sticker = store.selectedSticker!
                      store.updateSticker(
                        sticker.id,
                        lockAspect
                          ? linkedSize(next, sticker.width, sticker.height, 'width')
                          : { width: next },
                      )
                    }}
                  />
                  <SizeInput
                    value={store.selectedSticker.width}
                    onFocus={() => store.checkpointHistory()}
                    onChange={(next) => {
                      const sticker = store.selectedSticker!
                      store.updateSticker(
                        sticker.id,
                        lockAspect
                          ? linkedSize(next, sticker.width, sticker.height, 'width')
                          : { width: next },
                      )
                    }}
                  />
                </div>
              </label>
              <label>
                Height
                <div className="slider-with-num">
                  <input
                    type="range"
                    min={SIZE_MIN}
                    max={SIZE_MAX}
                    step={0.5}
                    value={store.selectedSticker.height}
                    onPointerDown={() => store.checkpointHistory()}
                    onKeyDown={(e) => {
                      if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                    }}
                    onChange={(e) => {
                      const next = Number(e.target.value)
                      const sticker = store.selectedSticker!
                      store.updateSticker(
                        sticker.id,
                        lockAspect
                          ? linkedSize(next, sticker.width, sticker.height, 'height')
                          : { height: next },
                      )
                    }}
                  />
                  <SizeInput
                    value={store.selectedSticker.height}
                    onFocus={() => store.checkpointHistory()}
                    onChange={(next) => {
                      const sticker = store.selectedSticker!
                      store.updateSticker(
                        sticker.id,
                        lockAspect
                          ? linkedSize(next, sticker.width, sticker.height, 'height')
                          : { height: next },
                      )
                    }}
                  />
                </div>
              </label>
              <label>
                Rotation ({Math.round((store.selectedSticker.rotation * 180) / Math.PI)}°)
                <input
                  type="range"
                  min={-Math.PI}
                  max={Math.PI}
                  step={0.01}
                  value={store.selectedSticker.rotation}
                  onPointerDown={() => store.checkpointHistory()}
                    onKeyDown={(e) => {
                      if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                    }}
                  onChange={(e) =>
                    store.updateSticker(store.selectedSticker!.id, {
                      rotation: Number(e.target.value),
                    })
                  }
                />
              </label>
              <div className="mode-row">
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    store.checkpointHistory()
                    store.updateSticker(store.selectedSticker!.id, {
                      rotation: wrapRotation(store.selectedSticker!.rotation - SNAP_RAD),
                    })
                  }}
                >
                  −15°
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    store.checkpointHistory()
                    store.updateSticker(store.selectedSticker!.id, {
                      rotation: snapRotation(store.selectedSticker!.rotation),
                    })
                  }}
                >
                  Snap 15°
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    store.checkpointHistory()
                    store.updateSticker(store.selectedSticker!.id, {
                      rotation: wrapRotation(store.selectedSticker!.rotation + SNAP_RAD),
                    })
                  }}
                >
                  +15°
                </button>
              </div>
              {store.selectedSticker.mode !== 'inset' && (
                <label>
                  Thickness ({stickerThicknessMm(store.selectedSticker).toFixed(2)} mm)
                  <input
                    type="range"
                    min={MIN_THICKNESS_MM}
                    max={MAX_THICKNESS_MM}
                    step={0.05}
                    value={stickerThicknessMm(store.selectedSticker)}
                    onPointerDown={() => store.checkpointHistory()}
                    onKeyDown={(e) => {
                      if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                    }}
                    onChange={(e) =>
                      store.updateSticker(store.selectedSticker!.id, thicknessPatch(Number(e.target.value)))
                    }
                  />
                  <span className="meta">
                    {store.selectedSticker.mode === 'raise'
                      ? 'How far it stands off the model; it also sinks a hair in so it fuses.'
                      : 'How thick the colour layer is on the surface.'}{' '}
                    Thicker → less of the object filament shows through (TD match thickness).
                  </span>
                </label>
              )}
              {store.selectedSticker.mode !== 'inset' && (
                <div className="mode-row">
                  <button
                    type="button"
                    className={`chip ${store.selectedSticker.levelTop ? 'on' : ''}`}
                    aria-pressed={!!store.selectedSticker.levelTop}
                    title="Where this sticker lies over stickers below it, build the rest up in the object filament so its top is level instead of stepping up over them"
                    onClick={() =>
                      store.updateSticker(
                        store.selectedSticker!.id,
                        { levelTop: store.selectedSticker!.levelTop ? undefined : true },
                        { record: true },
                      )
                    }
                  >
                    Level top
                  </button>
                  <span className="meta">
                    {store.selectedSticker.levelTop
                      ? 'Raised on a riser in the object filament wherever it is not over a lower sticker.'
                      : 'Off: it steps up where it lies over a lower sticker.'}
                  </span>
                </div>
              )}
              {store.selectedSticker.mode === 'inset' && (
                <label>
                  Flush depth (mm)
                  <input
                    type="range"
                    min={0.2}
                    max={2}
                    step={0.05}
                    value={stickerInsetMm(store.selectedSticker)}
                    onPointerDown={() => store.checkpointHistory()}
                    onKeyDown={(e) => {
                      if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                    }}
                    onChange={(e) =>
                      store.updateSticker(store.selectedSticker!.id, {
                        insetMm: Number(e.target.value),
                      })
                    }
                  />
                  <span className="meta">
                    Sunk flush into the model — the slicer cuts the pocket (3MF). Also the TD match
                    thickness. A full-color GLB is not cut.
                  </span>
                </label>
              )}
              {(store.selectedSticker.mode === 'raise' || store.selectedSticker.mode === 'inset') && (
                <label>
                  Chamfer (mm)
                  <input
                    type="range"
                    min={0}
                    max={MAX_CHAMFER_MM}
                    step={0.05}
                    value={stickerChamferMm(store.selectedSticker)}
                    onPointerDown={() => store.checkpointHistory()}
                    onKeyDown={(e) => {
                      if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                    }}
                    onChange={(e) =>
                      store.updateSticker(store.selectedSticker!.id, {
                        chamferMm: Number(e.target.value),
                      })
                    }
                  />
                  <span className="meta">
                    {stickerChamferMm(store.selectedSticker) > 0
                      ? `${stickerChamferMm(store.selectedSticker).toFixed(2)} mm bevel on the outline — ${
                          store.selectedSticker.mode === 'raise'
                            ? 'the top slopes down to the model'
                            : 'the pocket narrows toward its floor (the surface stays flush)'
                        }. 45° up to the ${store.selectedSticker.mode === 'raise' ? 'raise' : 'flush'} depth, shallower past it.`
                      : 'Off — square edges.'}
                  </span>
                </label>
              )}
              <label>
                Mix colors ({store.selectedSticker.maxColors})
                <input
                  type="range"
                  min={colorSliderMin}
                  max={colorSliderMax}
                  step={1}
                  value={Math.min(
                    colorSliderMax,
                    Math.max(colorSliderMin, store.selectedSticker.maxColors),
                  )}
                  onPointerDown={() => store.checkpointHistory()}
                  onKeyDown={(e) => {
                    if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                  }}
                  onChange={(e) =>
                    store.updateSticker(store.selectedSticker!.id, {
                      maxColors: Number(e.target.value),
                    })
                  }
                />
                <span className="meta">
                  {colorSliderMin} filaments ← → {colorSliderMax} mixed colors
                </span>
              </label>

              <button
                type="button"
                className="btn ghost"
                onClick={() => setShowAdvanced((v) => !v)}
              >
                {showAdvanced ? 'Hide projection' : 'Projection settings'}
              </button>
              {showAdvanced && (
                <>
                  {(store.selectedSticker.mapping ?? 'project') === 'project' && (
                  <label>
                    Wrap angle ({store.selectedSticker.wrapDeg ?? 110}°)
                    <input
                      type="range"
                      min={45}
                      max={180}
                      step={1}
                      value={store.selectedSticker.wrapDeg ?? 110}
                      onPointerDown={() => store.checkpointHistory()}
                    onKeyDown={(e) => {
                      if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                    }}
                      onChange={(e) =>
                        store.updateSticker(store.selectedSticker!.id, {
                          wrapDeg: Number(e.target.value),
                        })
                      }
                    />
                    <span className="meta">Max angle from hit normal — past this, samples drop</span>
                  </label>
                  )}
                  <label>
                    Detail ({(store.selectedSticker.cellMm ?? DEFAULT_CELL_MM).toFixed(1)} mm cells)
                    <input
                      type="range"
                      min={0.2}
                      max={2}
                      step={0.1}
                      value={store.selectedSticker.cellMm ?? DEFAULT_CELL_MM}
                      onPointerDown={() => store.checkpointHistory()}
                    onKeyDown={(e) => {
                      if (SLIDER_KEYS.has(e.key)) store.checkpointHistory()
                    }}
                      onChange={(e) =>
                        store.updateSticker(store.selectedSticker!.id, {
                          cellMm: Number(e.target.value),
                        })
                      }
                    />
                    <span className="meta">
                      Size of one printed colour cell. 0.4 mm ≈ one nozzle line; larger is faster.
                      {effectiveCellMm(store.selectedSticker) >
                      (store.selectedSticker.cellMm ?? DEFAULT_CELL_MM) + 0.005
                        ? ` This sticker is too large for that: its cells are ${effectiveCellMm(
                            store.selectedSticker,
                          ).toFixed(2)} mm (at most ${MAX_GRID} cells per side).`
                        : ''}
                    </span>
                  </label>
                </>
              )}

              <button
                type="button"
                className="btn ghost danger"
                onClick={() => store.removeSticker(store.selectedSticker!.id)}
              >
                Delete sticker
              </button>
              </fieldset>
            </div>
          )}
        </section>

        {store.status && <p className="status">{store.status}</p>}

      </aside>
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
      <dialog
        ref={trimDialog}
        className="import-dialog"
        aria-labelledby="trim-dialog-title"
        onCancel={(e) => {
          e.preventDefault()
          cancelTrim()
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) cancelTrim()
        }}
      >
        {trimKeep ? (
          <div className="import-dialog-body">
            <h2 id="trim-dialog-title">More filaments than the printer holds</h2>
            <p>
              {setupName
                ? `The ${setupName} holds ${store.filamentCapacity} filaments`
                : `This setup holds ${store.filamentCapacity} filaments`}
              ; you have {store.filaments.length}. Keep them all and swap spools by hand during the
              print, or choose the ones to keep.
            </p>
            <ul className="trim-list">
              {store.filaments.map((f, i) => {
                const kept = trimKeep.includes(f.id)
                return (
                  <li key={f.id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={kept}
                        disabled={!kept && trimKeep.length >= store.filamentCapacity}
                        onChange={() =>
                          setTrimKeep((cur) =>
                            kept ? cur.filter((id) => id !== f.id) : [...cur, f.id],
                          )
                        }
                      />
                      <span className="swatch static mini" style={{ background: f.color }} aria-hidden />
                      <span>
                        #{i + 1} {f.name}
                        {f.id === store.baseFilamentId && <span className="meta"> · object</span>}
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
            <p className="meta">
              Keeping {trimKeep.length} of {store.filamentCapacity}
              {trimKeep.length < MIN_FILAMENTS ? ` · keep at least ${MIN_FILAMENTS}` : ''}
            </p>
            <button
              type="button"
              className="btn primary wide"
              disabled={trimKeep.length < MIN_FILAMENTS || trimKeep.length > store.filamentCapacity}
              onClick={confirmTrim}
            >
              Remove {store.filaments.length - trimKeep.length}{' '}
              {store.filaments.length - trimKeep.length === 1 ? 'filament' : 'filaments'}
            </button>
            <button type="button" className="btn secondary wide" onClick={keepAllFilaments}>
              Keep all {store.filaments.length}
            </button>
            {canRevert && (
              <button type="button" className="btn ghost wide" onClick={cancelTrim}>
                Cancel
              </button>
            )}
          </div>
        ) : null}
      </dialog>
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
            <p className="meta">You can still export it.</p>
            <button type="submit" className="btn primary wide" autoFocus>
              OK
            </button>
          </form>
        ) : null}
      </dialog>
    </>
  )
}

function StickerListItem({
  sticker,
  copies,
  index,
  total,
  active,
  filaments,
  objectFilament,
  stickers,
  geometry,
  nozzleMm,
  onSelect,
  onMove,
  onToggleHidden,
  onToggleLocked,
}: {
  sticker: AppStore['stickers'][number]
  /** How many copies the row stands for (1 = a sticker on its own). */
  copies: number
  index: number
  total: number
  active: boolean
  filaments: AppStore['filaments']
  objectFilament: AppStore['filaments'][number] | null
  stickers: AppStore['stickers']
  geometry: THREE.BufferGeometry | null
  nozzleMm: number
  onSelect: () => void
  onMove: (delta: number) => void
  onToggleHidden: () => void
  onToggleLocked: () => void
}) {
  const check = useStickerCheck({
    sticker,
    stickers,
    geometry,
    filaments,
    objectFilament,
    nozzleMm,
  })
  const warn = hasPrintIssues(check?.check)
  const thumb = usePosterizedImage(
    sticker.imageDataUrl,
    filaments,
    sticker.maxColors,
    true,
    objectFilament,
    stickerMatchThicknessMm(sticker),
    { stickers, stickerId: sticker.id, baseGeometry: geometry },
  )

  return (
    <li>
      <button
        type="button"
        className={`sticker-item ${active ? 'active' : ''} ${sticker.hidden ? 'is-hidden' : ''}`}
        onClick={onSelect}
      >
        <img src={thumb} alt="" />
        <span>
          {sticker.name}
          {copies > 1 && (
            <span className="group-count" title={`Group of ${copies} copies`}>
              {' '}×{copies}
            </span>
          )}
          <span className="meta">
            {' '}
            · {index === 0 ? 'bottom' : index === total - 1 ? 'top' : `L${index + 1}`}
            {sticker.hidden ? ' · hidden' : ''}
            {sticker.locked ? ' · locked' : ''}
          </span>
          {warn && (
            <span
              className="print-warn-badge"
              title={describePrintCheck(check!.check).join('\n')}
            >
              ⚠ print check
            </span>
          )}
        </span>
      </button>
      <div className="mode-row">
        <button
          type="button"
          className={`btn ghost ${sticker.hidden ? 'toggled' : ''}`}
          aria-pressed={!!sticker.hidden}
          onClick={onToggleHidden}
          title={sticker.hidden ? 'Show in the view' : 'Hide in the view (still exported)'}
        >
          {sticker.hidden ? 'Show' : 'Hide'}
        </button>
        <button
          type="button"
          className={`btn ghost ${sticker.locked ? 'toggled' : ''}`}
          aria-pressed={!!sticker.locked}
          onClick={onToggleLocked}
          title={sticker.locked ? 'Unlock' : 'Lock: no clicks, moves, edits or deletes'}
        >
          {sticker.locked ? 'Unlock' : 'Lock'}
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={index <= 0}
          onClick={() => onMove(-1)}
          title="Move toward bottom"
        >
          ↓
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={index >= total - 1}
          onClick={() => onMove(1)}
          title="Move toward top"
        >
          ↑
        </button>
      </div>
    </li>
  )
}

function PosterizePreview({
  imageDataUrl,
  filaments,
  maxColors,
  objectFilament,
  thicknessMm,
  stickers,
  stickerId,
  geometry,
}: {
  imageDataUrl: string
  filaments: AppStore['filaments']
  maxColors: number
  objectFilament: AppStore['filaments'][number] | null
  thicknessMm: number
  stickers: AppStore['stickers']
  stickerId: string
  geometry: THREE.BufferGeometry | null
}) {
  const poster = usePosterizedImage(
    imageDataUrl,
    filaments,
    maxColors,
    true,
    objectFilament,
    thicknessMm,
    { stickers, stickerId, baseGeometry: geometry },
  )

  return (
    <div className="posterize-preview">
      <div className="posterize-pair">
        <figure>
          <img src={imageDataUrl} alt="Original" />
          <figcaption>Original</figcaption>
        </figure>
        <figure>
          <img src={poster} alt="Posterized" />
          <figcaption>Stacked over underlayers</figcaption>
        </figure>
      </div>
    </div>
  )
}

/** Data URL of the print-check image (one pixel per cell, scaled up in CSS). */
function useCheckImage(result: StickerCheck | null): string | null {
  return useMemo(() => {
    if (!result || !hasPrintIssues(result.check)) return null
    const { gridW, gridH, cellRgb, check } = result
    const canvas = document.createElement('canvas')
    canvas.width = gridW
    canvas.height = gridH
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const pixels = printCheckPixels(check, gridW, gridH, (i) => {
      const rgb = cellRgb[i]!
      return rgb < 0 ? null : [rgb >> 16, (rgb >> 8) & 255, rgb & 255]
    })
    ctx.putImageData(new ImageData(pixels, gridW, gridH), 0, 0)
    return canvas.toDataURL('image/png')
  }, [result])
}

const CHECK_LEGEND: { flag: number; label: string }[] = [
  { flag: FLAG_THIN_WALL, label: 'wall too thin' },
  { flag: FLAG_THIN, label: 'thin detail' },
  { flag: FLAG_GAP, label: 'gap closes' },
  { flag: FLAG_THIN_COLOR, label: 'thin colour' },
  { flag: FLAG_SPECK, label: 'speck' },
  { flag: FLAG_FOLD, label: 'smoothed over groove or ridge' },
]

function rgbCss(flag: number): string {
  const [r, g, b] = FLAG_COLORS[flag]!
  return `rgb(${r} ${g} ${b})`
}

/** Printability warnings for the selected sticker, with a marked-up image. */
function PrintCheckPanel({
  result,
  nozzleMm,
}: {
  result: StickerCheck | null
  nozzleMm: number
}) {
  const image = useCheckImage(result)
  if (!result) {
    return <p className="hint">Print check: working…</p>
  }
  const lines = describePrintCheck(result.check)
  if (!lines.length) {
    return <p className="hint print-ok">Print check: fine for a {nozzleMm} mm nozzle.</p>
  }
  const flagsUsed = new Set(result.check.flags)
  return (
    <div className="print-check" role="status">
      <p className="print-check-title">Print check · {nozzleMm} mm nozzle</p>
      <ul>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {image && (
        <img
          className="print-check-image"
          src={image}
          alt="Sticker cells, with the ones that won't print well marked"
          style={{ aspectRatio: `${result.gridW} / ${result.gridH}` }}
        />
      )}
      <div className="print-check-legend">
        {CHECK_LEGEND.filter((l) => flagsUsed.has(l.flag)).map((l) => (
          <span key={l.flag}>
            <i style={{ background: rgbCss(l.flag) }} />
            {l.label}
          </span>
        ))}
      </div>
      <p className="hint">
        Fixes: make the sticker larger, use fewer mix colors, a coarser detail cell, or pin small
        colours into a neighbour below.
      </p>
    </div>
  )
}

function mixLabel(mix: FilamentMix, filaments: AppStore['filaments']): string {
  if (mix.isPure) return filaments[mix.components[0]!.filamentIndex]?.name ?? 'Filament'
  return mix.components
    .map((c) => `${filaments[c.filamentIndex]?.name ?? '?'} ${Math.round(c.ratio * 100)}%`)
    .join(' + ')
}

/**
 * The colours the match chose for this sticker, and a "prints
 * as" choice for each — automatic, another colour it uses (merge), or any
 * single filament.
 */
function ColorPinsPanel({
  result,
  sticker,
  filaments,
  onPin,
  onClear,
}: {
  result: StickerCheck | null
  sticker: AppStore['stickers'][number]
  filaments: AppStore['filaments']
  onPin: (from: string, to: string | null) => void
  onClear: () => void
}) {
  if (!result || !result.colors.length) return null
  // A filament picked for the whole sticker overrides pins (Sticker colour panel).
  if (sticker.solidFilamentId && filaments.some((f) => f.id === sticker.solidFilamentId)) return null
  const total = result.colors.reduce((s, c) => s + c.cells, 0) || 1
  const pinned = Object.keys(sticker.colorPins ?? {}).length
  // Targets: every colour the sticker uses (to merge), then each filament.
  const targets = new Map<string, string>()
  for (const c of result.colors) targets.set(c.key, mixLabel(c.mix, filaments))
  const pures = buildFilamentMixPalette(filaments, filaments.length).filter((m) => m.isPure)
  for (const m of pures) {
    const key = mixKey(m, filaments)
    if (key && !targets.has(key)) targets.set(key, mixLabel(m, filaments))
  }
  return (
    <div className="color-pins">
      <p className="print-check-title">
        Colours ({result.colors.length})
        {pinned > 0 && (
          <button type="button" className="btn ghost icon" onClick={onClear}>
            Reset {pinned} pin{pinned === 1 ? '' : 's'}
          </button>
        )}
      </p>
      <ul>
        {result.colors.map((c) => {
          const pinTo = sticker.colorPins?.[c.key]
          return (
            <li key={c.key}>
              <span
                className="swatch static"
                style={{ background: c.apparentHex }}
                title={c.apparentHex}
              />
              <span className="color-pin-name">
                {mixLabel(c.mix, filaments)}
                <span className="meta"> · {Math.max(1, Math.round((100 * c.cells) / total))}%</span>
              </span>
              <select
                className="select-input"
                aria-label={`Print ${mixLabel(c.mix, filaments)} as`}
                value={pinTo && targets.has(pinTo) ? pinTo : ''}
                onChange={(e) => onPin(c.key, e.target.value || null)}
              >
                <option value="">Auto</option>
                {[...targets].map(([key, label]) =>
                  key === c.key ? null : (
                    <option key={key} value={key}>
                      → {label}
                    </option>
                  ),
                )}
              </select>
              {pinTo && (
                <span
                  className="swatch static"
                  style={{ background: c.printsAs.apparentHex }}
                  title={`Prints as ${c.printsAs.apparentHex}`}
                />
              )}
            </li>
          )
        })}
      </ul>
      <p className="hint">
        Pick what a colour prints as: merge near-duplicates into one, or force a filament the match
        didn&apos;t pick. Applies to the preview and the 3MF.
      </p>
    </div>
  )
}

/**
 * Single-colour stickers: Change colour… prints the whole sticker in one
 * filament, picked from the list, the FilamentColors library or a TD-1 scan.
 */
function StickerColorPanel({
  result,
  sticker,
  filaments,
  filamentsFullMessage,
  baseFilamentId,
  scanning,
  onPick,
  onScan,
  onCancelScan,
  onAddLibrary,
  onStatus,
}: {
  result: StickerCheck | null
  sticker: AppStore['stickers'][number]
  filaments: AppStore['filaments']
  /** Set when no more filaments fit: says why. */
  filamentsFullMessage: string | null
  baseFilamentId: string | null
  scanning: boolean
  onPick: (filamentId: string | null) => void
  onScan: () => void
  onCancelScan: () => void
  onAddLibrary: (filament: Omit<Filament, 'id'>) => void
  onStatus: (message: string) => void
}) {
  const [open, setOpen] = useState(false)
  const solid = filaments.find((f) => f.id === sticker.solidFilamentId) ?? null
  const single = !!solid || result?.colors.length === 1
  if (!single) return null
  const autoColor = result?.colors[0]
  const currentName = solid ? solid.name : autoColor ? mixLabel(autoColor.mix, filaments) : '…'
  const currentHex = solid ? solid.color : (autoColor?.printsAs.apparentHex ?? 'transparent')
  const full = filamentsFullMessage != null
  return (
    <div className="color-pins sticker-color">
      <p className="print-check-title">
        <span>
          <span className="swatch static mini" style={{ background: currentHex }} aria-hidden />
          Sticker colour: {currentName}
          {!solid && <span className="meta"> (auto)</span>}
        </span>
        <button
          type="button"
          className="btn ghost icon"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? 'Done' : 'Change colour…'}
        </button>
      </p>
      {open && (
        <>
          <div className="sticker-color-chips" role="group" aria-label="Print the sticker in">
            {filaments.map((f) => {
              const isBase = f.id === baseFilamentId
              return (
                <button
                  key={f.id}
                  type="button"
                  className={`chip ${solid?.id === f.id ? 'on' : ''}`}
                  aria-pressed={solid?.id === f.id}
                  disabled={isBase}
                  title={
                    isBase
                      ? "The model's own filament: the sticker would print nothing"
                      : `Print the whole sticker in ${f.name}`
                  }
                  onClick={() => {
                    onPick(f.id)
                    onStatus(`${sticker.name} prints in ${f.name}`)
                  }}
                >
                  <span className="swatch static mini" style={{ background: f.color }} aria-hidden />
                  {f.name}
                </button>
              )
            })}
          </div>
          <div className="mode-row">
            {scanning ? (
              <button type="button" className="btn ghost" onClick={onCancelScan}>
                Cancel scan
              </button>
            ) : (
              <button
                type="button"
                className="btn secondary"
                onClick={onScan}
                disabled={full || !isWebSerialSupported()}
                title={
                  !isWebSerialSupported()
                    ? 'Web Serial needs Chrome or Edge on desktop'
                    : full
                      ? filamentsFullMessage
                      : 'Scan a spool and print the sticker in it'
                }
              >
                Scan with TD-1 (USB)
              </button>
            )}
            {solid && (
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  onPick(null)
                  onStatus(`${sticker.name} back to the automatic colour`)
                }}
              >
                Back to auto
              </button>
            )}
          </div>
          <FilamentLibraryPicker
            disabled={scanning}
            addedIds={[]}
            addLabel="Use"
            onAdd={onAddLibrary}
            onStatus={onStatus}
          />
          <p className="hint">
            Pick a filament to print the whole sticker in, scan a spool with the TD-1 or use one
            from the FilamentColors library (both are added to Filaments).
          </p>
        </>
      )}
    </div>
  )
}

/**
 * Sticker mode's brush: Size and Rotate change the preview under the cursor
 * and every stamp after it.
 */
function StickerBrushPanel({
  store,
  geometry,
}: {
  store: AppStore
  geometry: THREE.BufferGeometry | null
}) {
  const autoSize = defaultStickerSize(geometry)
  const size = store.brush.size ?? autoSize
  const image = store.stampTemplate?.imageDataUrl ?? store.pendingImage
  const sliderMax = Math.max(BRUSH_MIN_MM + 1, Math.min(BRUSH_MAX_MM, Math.ceil(autoSize * 5)))
  return (
    <div className="brush-panel">
      <div className="brush-head">
        {image && <img className="brush-preview" src={image} alt="" />}
        <div>
          <strong>Sticker mode</strong>
          <p className="meta">
            Click to stamp, as many times as you like. Drag to turn the model. Resize with
            ⌘/Ctrl/Alt+scroll or <kbd>[</kbd> <kbd>]</kbd>; turn 15° with <kbd>,</kbd> <kbd>.</kbd>.
            Esc when done.
          </p>
        </div>
      </div>
      <label>
        Size (mm)
        <div className="slider-with-num">
          <input
            type="range"
            min={BRUSH_MIN_MM}
            max={Math.max(sliderMax, size)}
            step={0.5}
            value={size}
            onChange={(e) => store.setBrush({ size: Number(e.target.value) })}
          />
          <input
            className="num-input"
            type="number"
            min={BRUSH_MIN_MM}
            max={BRUSH_MAX_MM}
            step={0.5}
            value={size}
            onChange={(e) => {
              const v = Number(e.target.value)
              if (e.target.value !== '' && Number.isFinite(v)) store.setBrush({ size: v })
            }}
          />
        </div>
      </label>
      <label>
        Rotate (°)
        <div className="slider-with-num">
          <input
            type="range"
            min={-180}
            max={180}
            step={1}
            value={store.brush.spinDeg}
            onChange={(e) => store.setBrush({ spinDeg: Number(e.target.value) })}
          />
          <input
            className="num-input"
            type="number"
            min={-180}
            max={180}
            step={1}
            value={store.brush.spinDeg}
            onChange={(e) => {
              const v = Number(e.target.value)
              if (e.target.value !== '' && Number.isFinite(v)) store.setBrush({ spinDeg: v })
            }}
          />
        </div>
      </label>
      <div className="inline-label">
        <button
          type="button"
          className={`chip ${store.brush.wrapBack ? '' : 'on'}`}
          aria-pressed={!store.brush.wrapBack}
          onClick={() => store.setBrush({ wrapBack: !store.brush.wrapBack })}
          title="New stamps stop where the surface turns away instead of wrapping round onto the back"
        >
          Don't wrap to back
        </button>
      </div>
      <span className="meta">
        {store.brush.wrapBack
          ? 'Off — a stamp bigger than the part wraps round it and laps over itself, each lap a shell higher.'
          : 'On — a stamp bigger than the part is trimmed where the surface turns away.'}
      </span>
      <label>
        When done stamping
        <select
          value={store.stampGrouping}
          onChange={(e) => store.setStampGrouping(e.target.value as AppStore['stampGrouping'])}
        >
          <option value="ask">Ask: keep separate or merge</option>
          <option value="merge">Merge into one group</option>
          <option value="separate">Keep separate</option>
        </select>
      </label>
    </div>
  )
}
