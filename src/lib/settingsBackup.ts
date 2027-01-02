import {
  AUTO_ALIGN_KEY,
  CHANGE_SECONDS_KEY,
  FILAMENT_KEY,
  FILAMENTS_CONFIRMED_KEY,
  LAYER_HEIGHT_KEY,
  NOZZLE_KEY,
  PRINTER_KEY,
  SETUP_KEY,
  SLICER_KEY,
  STAMP_GROUP_KEY,
  SUBLAYERS_KEY,
  isNozzleOption,
  isStampGrouping,
  loadAutoAlign,
  loadChangeSeconds,
  loadFilaments,
  loadLayerHeight,
  loadMixSublayers,
  loadNozzle,
  loadPrinterChoice,
  loadSetupChoice,
  loadSlicerTarget,
  loadStampGrouping,
  OBJECT_FILAMENT_KEY,
  sanitizeLoadedFilaments,
  sanitizePrinterChoice,
  sanitizeSetupChoice,
  type PrinterChoice,
  type SetupChoice,
  type StampGrouping,
} from '../hooks/appSettingsStorage'
import { sanitizeCollapsedSidebars, SIDEBARS_SHOWN, type CollapsedSidebars } from './sidebars.ts'
import { isSlicerTarget, SLICER_NAMES, SLICER_TARGETS, type Filament, type SlicerTarget } from '../types'
import { CUSTOM_PRINTERS_KEY, customPrinterProfile, loadCustomPrinters, sanitizeCustomPrinters, type CustomPrinter } from './customPrinters'
import {
  KEEP_ALL_FILAMENTS_KEY,
  MOBILE_NOTICE_SEEN_KEY,
  OPEN_SECTIONS_KEY,
  SIDEBAR_WIDTHS_KEY,
  COLLAPSED_SIDEBARS_KEY,
  VIEW_HINT_HIDDEN_KEY,
  WELCOME_SEEN_KEY,
} from './layoutKeys'
import { IMAGE_PRESETS_KEY, loadImagePresets, sanitizeImagePresets, type ImagePreset } from './imagePresets'
import { clampLayerHeight } from './mixLayers'
import { findMyFilament, loadMyFilaments, MY_FILAMENTS_KEY, sameFilament, sanitizeMyFilaments, type MyFilament } from './myFilaments'
import {
  GOOGLE_FONTS_KEY,
  googleFontsAllowed,
  HIDDEN_SLICERS_KEY,
  hiddenSlicers,
  isThemePreference,
  setGoogleFontsAllowed,
  setHiddenSlicers,
  THEME_KEY,
  themePreference,
  type ThemePreference,
} from './preferences'
import { findPrinter } from './printerProfiles'
import { clampChangeSeconds } from './filamentChanges'
import { filamentToJson } from './projectFile'
import { loadSavedPrinters, SAVED_PRINTERS_KEY, sanitizeSavedPrinters, type SavedPrinter } from './savedPrinters'
import { SETUP_SEEN_KEY } from './setupSeen'
import { FILAMENT_QUESTION_SEEN_KEY } from './filamentQuestion'
import { TAG_READER_PORT_KEY } from './tagScanner'
import { TOUR_SEEN_KEY } from './tourSeen'

/**
 * Settings backups: everything a user has set up in this browser, as one
 * file, so Back up settings / Restore settings (File menu) can carry it to
 * another browser or bring it back after the site data is cleared.
 *
 * It holds every setting Spoolmark keeps in localStorage, in five groups,
 * each restored or left alone on its own: preferences (Preferences…, the
 * theme, the stamp grouping answer, Auto align, the tag reader's USB port, the Edit image
 * dialog's saved presets), the printer
 * (slicer, printer, filament setup, nozzle, layer settings, saved and custom
 * printers), the loaded filaments, My filaments, and the layout (panel
 * widths, open and folded panels, the view controls hint, Keep all in the
 * too-many-filaments box, and which first-visit notices have been seen).
 * My filaments is in it because clearing the browser loses it with the rest,
 * and a backup that brought back everything but the spools wouldn't be one;
 * the library's own Export / Import stays for sharing spools and merging
 * them into a list. settingsBackup.test.ts fails when a new storage key isn't
 * in a group.
 *
 * Not in it: the open project and its autosave, which Save project keeps.
 *
 * docs/settings-backup.md is the spec and docs/settings-backup.schema.json its
 * schema. Every field in a group is optional when reading: a field that is
 * missing, or holds a value Spoolmark can't use, leaves that setting as it is.
 */

export const SETTINGS_FORMAT = 'spoolmark-settings'
export const SETTINGS_VERSION = '3.2'
const SETTINGS_MAJOR = 3

export const SETTINGS_MIME = 'application/json'
/** What Restore settings… offers to open. */
export const SETTINGS_ACCEPT = '.json,application/json'

/** "spoolmark-settings-2026-12-20.json", by the local date. */
export function settingsFileName(at: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `spoolmark-settings-${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}.json`
}

export type BackupPreferences = {
  theme: ThemePreference
  googleFonts: boolean
  /** Slicers hidden from the Printer panel; never all of them. */
  hiddenSlicers: SlicerTarget[]
  stampGrouping: StampGrouping
  /** The sticker bar's Auto align button. Since 2.2. */
  autoAlign: boolean
  /** USB ids of the NFC tag reader last picked, so scans find it without asking; null = none. */
  tagReaderPort: UsbPortIds | null
  /** The Edit image dialog's saved presets (Save preset), in order. Since 1.1. */
  imagePresets: ImagePreset[]
}

export type UsbPortIds = { usbVendorId: number; usbProductId: number }

export type BackupPrinter = {
  slicer: SlicerTarget
  /** Printer id per slicer. */
  printers: PrinterChoice
  /** Filament setup id per printer id. */
  filamentSetups: SetupChoice
  nozzleMm: number
  layerHeightMm: number
  mixSublayers: boolean
  /** Seconds per filament change; null = the printer setup's typical time. Dropped in 3.0, back in 3.2. */
  changeSeconds: number | null
  savedPrinters: SavedPrinter[]
  customPrinters: CustomPrinter[]
}

export type BackupFilaments = {
  /** The Filaments panel's list, in order. */
  loaded: Filament[]
  /** Which of them the model prints in; null = the first. */
  objectFilamentId: string | null
  /** The user said the starter filaments are theirs ("These are my filaments"). */
  confirmed: boolean
}

/** First-visit notices already shown: true = don't show again. */
export type SeenNotices = {
  welcome: boolean
  mobileNotice: boolean
  setup: boolean
  tour: boolean
  /** "What's loaded in your printer?" was answered. Since 3.2. */
  filamentQuestion: boolean
}

export type BackupLayout = {
  /** Sidebar widths in px; null = the defaults. */
  panelWidths: { left: number; right: number } | null
  /** Which sidebars are hidden. */
  collapsedSidebars: CollapsedSidebars
  /** Open (true) or folded (false) panels and "More" sections, by id. */
  openPanels: Record<string, boolean>
  viewControlsHidden: boolean
  /** The slicer, printer and setup Keep all was pressed for; null = never. */
  keepAllFilaments: string | null
  seen: SeenNotices
}

/** A backup as read from a file: any group, and any field in it, may be missing. */
export type SettingsBackup = {
  preferences?: Partial<BackupPreferences>
  printer?: Partial<BackupPrinter>
  filaments?: Partial<BackupFilaments>
  myFilaments?: MyFilament[]
  layout?: Partial<Omit<BackupLayout, 'seen'>> & { seen?: Partial<SeenNotices> }
}

/** Everything, as this browser has it now. */
export type FullSettings = {
  preferences: BackupPreferences
  printer: BackupPrinter
  filaments: BackupFilaments
  myFilaments: MyFilament[]
  layout: BackupLayout
}

export type SettingsGroup = keyof FullSettings
export const SETTINGS_GROUPS: readonly SettingsGroup[] = ['preferences', 'printer', 'filaments', 'myFilaments', 'layout']

/** Each group's name, as the Restore settings box lists it. */
export const SETTINGS_GROUP_NAMES: Record<SettingsGroup, string> = {
  preferences: 'Preferences and theme',
  printer: 'Printer',
  filaments: 'Loaded filaments',
  myFilaments: 'My filaments',
  layout: 'Layout and notices',
}

/**
 * Every localStorage key a backup carries. The settings backup test checks
 * that each key the app writes is one of them.
 */
export const BACKED_UP_KEYS: readonly string[] = [
  THEME_KEY,
  GOOGLE_FONTS_KEY,
  HIDDEN_SLICERS_KEY,
  STAMP_GROUP_KEY,
  AUTO_ALIGN_KEY,
  TAG_READER_PORT_KEY,
  IMAGE_PRESETS_KEY,
  SLICER_KEY,
  PRINTER_KEY,
  SETUP_KEY,
  NOZZLE_KEY,
  LAYER_HEIGHT_KEY,
  SUBLAYERS_KEY,
  CHANGE_SECONDS_KEY,
  SAVED_PRINTERS_KEY,
  CUSTOM_PRINTERS_KEY,
  FILAMENT_KEY,
  OBJECT_FILAMENT_KEY,
  FILAMENTS_CONFIRMED_KEY,
  MY_FILAMENTS_KEY,
  SIDEBAR_WIDTHS_KEY,
  COLLAPSED_SIDEBARS_KEY,
  OPEN_SECTIONS_KEY,
  VIEW_HINT_HIDDEN_KEY,
  KEEP_ALL_FILAMENTS_KEY,
  WELCOME_SEEN_KEY,
  MOBILE_NOTICE_SEEN_KEY,
  SETUP_SEEN_KEY,
  TOUR_SEEN_KEY,
  FILAMENT_QUESTION_SEEN_KEY,
]

/** The settings this browser keeps now. */
export function readSettings(storage: Pick<Storage, 'getItem'>): FullSettings {
  const prefStorage = storage as Storage
  return {
    preferences: {
      theme: themePreference(storage),
      googleFonts: googleFontsAllowed(prefStorage),
      hiddenSlicers: [...hiddenSlicers(prefStorage)],
      stampGrouping: loadStampGrouping(storage),
      autoAlign: loadAutoAlign(storage),
      tagReaderPort: parseJson(storage.getItem(TAG_READER_PORT_KEY), sanitizePortIds),
      imagePresets: loadImagePresets(storage),
    },
    printer: {
      slicer: loadSlicerTarget(storage),
      printers: loadPrinterChoice(storage),
      filamentSetups: loadSetupChoice(storage),
      nozzleMm: loadNozzle(storage),
      layerHeightMm: loadLayerHeight(storage),
      mixSublayers: loadMixSublayers(storage),
      changeSeconds: storage.getItem(CHANGE_SECONDS_KEY) == null ? null : loadChangeSeconds(storage),
      savedPrinters: loadSavedPrinters(storage),
      customPrinters: loadCustomPrinters(storage),
    },
    filaments: {
      loaded: loadFilaments(storage),
      objectFilamentId: storage.getItem(OBJECT_FILAMENT_KEY),
      confirmed: storage.getItem(FILAMENTS_CONFIRMED_KEY) === '1',
    },
    myFilaments: loadMyFilaments(storage),
    layout: {
      panelWidths: parseJson(storage.getItem(SIDEBAR_WIDTHS_KEY), sanitizeWidths),
      collapsedSidebars:
        parseJson(storage.getItem(COLLAPSED_SIDEBARS_KEY), sanitizeCollapsedSidebars) ?? { ...SIDEBARS_SHOWN },
      openPanels: parseJson(storage.getItem(OPEN_SECTIONS_KEY), sanitizeOpenPanels) ?? {},
      // Collapsed unless the user opened it (the key is '0'), as the Controls box starts.
      viewControlsHidden: storage.getItem(VIEW_HINT_HIDDEN_KEY) !== '0',
      keepAllFilaments: storage.getItem(KEEP_ALL_FILAMENTS_KEY),
      seen: {
        welcome: storage.getItem(WELCOME_SEEN_KEY) === '1',
        mobileNotice: storage.getItem(MOBILE_NOTICE_SEEN_KEY) === '1',
        setup: storage.getItem(SETUP_SEEN_KEY) === '1',
        tour: storage.getItem(TOUR_SEEN_KEY) === '1',
        filamentQuestion: storage.getItem(FILAMENT_QUESTION_SEEN_KEY) === '1',
      },
    },
  }
}

function parseJson<T>(raw: string | null, sanitize: (v: unknown) => T | null): T | null {
  if (raw == null) return null
  try {
    return sanitize(JSON.parse(raw))
  } catch {
    return null
  }
}

function sanitizePortIds(v: unknown): UsbPortIds | null {
  if (!isRecord(v)) return null
  const { usbVendorId, usbProductId } = v
  return Number.isInteger(usbVendorId) && Number.isInteger(usbProductId)
    ? { usbVendorId: usbVendorId as number, usbProductId: usbProductId as number }
    : null
}

function sanitizeWidths(v: unknown): { left: number; right: number } | null {
  if (!isRecord(v) || !isFiniteNumber(v.left) || !isFiniteNumber(v.right)) return null
  return { left: Math.round(v.left), right: Math.round(v.right) }
}

function sanitizeOpenPanels(v: unknown): Record<string, boolean> | null {
  if (!isRecord(v)) return null
  const out: Record<string, boolean> = {}
  for (const [k, open] of Object.entries(v)) if (typeof open === 'boolean') out[k] = open
  return out
}

/** The backup in file form. `spoolmarkVersion` and `savedAt` are for people reading it. */
export function settingsToJson(
  s: FullSettings,
  meta: { spoolmarkVersion: string; savedAt: Date },
): Record<string, unknown> {
  return {
    format: SETTINGS_FORMAT,
    version: SETTINGS_VERSION,
    spoolmarkVersion: meta.spoolmarkVersion,
    savedAt: meta.savedAt.toISOString(),
    preferences: {
      ...s.preferences,
      hiddenSlicers: [...s.preferences.hiddenSlicers],
      imagePresets: s.preferences.imagePresets.map((p) => ({ ...p, adjust: { ...p.adjust } })),
    },
    printer: {
      ...s.printer,
      savedPrinters: s.printer.savedPrinters.map((p) => ({ ...p })),
      customPrinters: s.printer.customPrinters.map((p) => ({ ...p, bed: [...p.bed] })),
    },
    filaments: {
      loaded: s.filaments.loaded.map(filamentToJson),
      objectFilamentId: s.filaments.objectFilamentId,
      confirmed: s.filaments.confirmed,
    },
    myFilaments: s.myFilaments.map(filamentToJson),
    layout: { ...s.layout, openPanels: { ...s.layout.openPanels }, seen: { ...s.layout.seen } },
  }
}

export function serializeSettings(s: FullSettings, meta: { spoolmarkVersion: string; savedAt: Date }): string {
  return JSON.stringify(settingsToJson(s, meta), null, 2)
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** When the backup was made and with which Spoolmark, as the file says (not checked). */
export type BackupInfo = { savedAt: Date | null; spoolmarkVersion: string | null }

/**
 * A settings backup from a parsed file, made safe. Throws with a message for
 * the user when the value isn't a backup this version can read.
 */
export function parseSettingsBackup(value: unknown): { backup: SettingsBackup; info: BackupInfo } {
  if (!isRecord(value) || value.format !== SETTINGS_FORMAT) {
    throw new Error('Not a Spoolmark settings backup')
  }
  const m = typeof value.version === 'string' ? /^(\d+)\.(\d+)$/.exec(value.version) : null
  if (!m) throw new Error(`Unsupported settings backup version: ${JSON.stringify(value.version)}`)
  if (Number(m[1]) > SETTINGS_MAJOR) {
    throw new Error(`This settings backup needs a newer version of Spoolmark (format ${value.version})`)
  }
  // 1.x differs only in td1s and tagReader, the switches that showed the scan
  // buttons. The buttons always show now, so reading past them migrates it.
  // 2.x differs only in having printer.changeSeconds, which 3.0 and 3.1 lacked:
  // it is read wherever it is.
  if (Number(m[1]) < 1) throw new Error(`Unsupported settings backup version: ${value.version}`)

  const backup: SettingsBackup = {}
  const prefs = groupOf(value, 'preferences')
  if (prefs) {
    const p: Partial<BackupPreferences> = {}
    if (isThemePreference(prefs.theme)) p.theme = prefs.theme
    if (typeof prefs.googleFonts === 'boolean') p.googleFonts = prefs.googleFonts
    if (Array.isArray(prefs.hiddenSlicers)) {
      const list = SLICER_TARGETS.filter((t) => (prefs.hiddenSlicers as unknown[]).includes(t))
      // Hiding every slicer would leave nothing to export for.
      if (list.length < SLICER_TARGETS.length) p.hiddenSlicers = list
    }
    if (isStampGrouping(prefs.stampGrouping)) p.stampGrouping = prefs.stampGrouping
    if (typeof prefs.autoAlign === 'boolean') p.autoAlign = prefs.autoAlign
    if (prefs.tagReaderPort === null) p.tagReaderPort = null
    else if (sanitizePortIds(prefs.tagReaderPort)) p.tagReaderPort = sanitizePortIds(prefs.tagReaderPort)
    if (Array.isArray(prefs.imagePresets)) p.imagePresets = sanitizeImagePresets(prefs.imagePresets)
    backup.preferences = p
  }

  const printer = groupOf(value, 'printer')
  if (printer) {
    const p: Partial<BackupPrinter> = {}
    if (isSlicerTarget(printer.slicer)) p.slicer = printer.slicer
    const printers = sanitizePrinterChoice(printer.printers)
    if (printers) p.printers = printers
    const setups = sanitizeSetupChoice(printer.filamentSetups)
    if (setups) p.filamentSetups = setups
    if (isNozzleOption(printer.nozzleMm)) p.nozzleMm = printer.nozzleMm
    if (isFiniteNumber(printer.layerHeightMm)) p.layerHeightMm = clampLayerHeight(printer.layerHeightMm)
    if (typeof printer.mixSublayers === 'boolean') p.mixSublayers = printer.mixSublayers
    if (printer.changeSeconds === null) p.changeSeconds = null
    else if (isFiniteNumber(printer.changeSeconds)) p.changeSeconds = clampChangeSeconds(printer.changeSeconds)
    if (Array.isArray(printer.savedPrinters)) p.savedPrinters = sanitizeSavedPrinters(printer.savedPrinters)
    if (Array.isArray(printer.customPrinters)) p.customPrinters = sanitizeCustomPrinters(printer.customPrinters)
    backup.printer = p
  }

  const filaments = groupOf(value, 'filaments')
  if (filaments) {
    const f: Partial<BackupFilaments> = {}
    const loaded = sanitizeLoadedFilaments(filaments.loaded)
    if (loaded) f.loaded = loaded
    if (filaments.objectFilamentId === null || typeof filaments.objectFilamentId === 'string') {
      f.objectFilamentId = filaments.objectFilamentId
    }
    if (typeof filaments.confirmed === 'boolean') f.confirmed = filaments.confirmed
    backup.filaments = f
  }

  const layout = groupOf(value, 'layout')
  if (layout) {
    const l: NonNullable<SettingsBackup['layout']> = {}
    if (layout.panelWidths === null) l.panelWidths = null
    else if (sanitizeWidths(layout.panelWidths)) l.panelWidths = sanitizeWidths(layout.panelWidths)
    const collapsed = sanitizeCollapsedSidebars(layout.collapsedSidebars)
    if (collapsed) l.collapsedSidebars = collapsed
    const open = sanitizeOpenPanels(layout.openPanels)
    if (open) l.openPanels = open
    if (typeof layout.viewControlsHidden === 'boolean') l.viewControlsHidden = layout.viewControlsHidden
    if (layout.keepAllFilaments === null || typeof layout.keepAllFilaments === 'string') {
      l.keepAllFilaments = layout.keepAllFilaments
    }
    if (isRecord(layout.seen)) {
      const seen: Partial<SeenNotices> = {}
      for (const k of ['welcome', 'mobileNotice', 'setup', 'tour', 'filamentQuestion'] as const) {
        if (typeof layout.seen[k] === 'boolean') seen[k] = layout.seen[k]
      }
      l.seen = seen
    }
    backup.layout = l
  }

  if (value.myFilaments !== undefined) {
    if (!Array.isArray(value.myFilaments)) throw new Error('Settings backup is damaged: myFilaments is not a list')
    backup.myFilaments = sanitizeMyFilaments(value.myFilaments)
  }

  const savedAt = typeof value.savedAt === 'string' ? new Date(value.savedAt) : null
  return {
    backup,
    info: {
      savedAt: savedAt && Number.isFinite(savedAt.getTime()) ? savedAt : null,
      spoolmarkVersion: typeof value.spoolmarkVersion === 'string' ? value.spoolmarkVersion : null,
    },
  }
}

function groupOf(value: Record<string, unknown>, name: string): Record<string, unknown> | null {
  const g = value[name]
  if (g === undefined) return null
  if (!isRecord(g)) throw new Error(`Settings backup is damaged: ${name} is not an object`)
  return g
}

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Read a file picked with Restore settings…. Throws with a message for the user. */
export function readSettingsFile(bytes: Uint8Array): { backup: SettingsBackup; info: BackupInfo } {
  let value: unknown
  try {
    value = JSON.parse(new TextDecoder().decode(bytes).replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('Not a Spoolmark settings backup (it isn’t readable JSON)')
  }
  return parseSettingsBackup(value)
}

/** What restoring one group would change, in words, for the Restore settings box. */
export type GroupChanges = { group: SettingsGroup; name: string; changes: string[] }

/**
 * The groups the backup holds, each with what restoring it would change from
 * `now`. A group whose list is empty is the same as now.
 */
export function describeRestore(now: FullSettings, backup: SettingsBackup): GroupChanges[] {
  const out: GroupChanges[] = []
  const add = (group: SettingsGroup, changes: string[]) =>
    out.push({ group, name: SETTINGS_GROUP_NAMES[group], changes })

  if (backup.preferences) {
    const a = now.preferences
    const b = backup.preferences
    const c: string[] = []
    change(c, 'Theme', a.theme, b.theme, themeName)
    change(c, 'Allow Google Fonts', a.googleFonts, b.googleFonts, onOff)
    if (b.hiddenSlicers && !sameList(a.hiddenSlicers, b.hiddenSlicers)) {
      c.push(`Hidden slicers: ${slicerList(a.hiddenSlicers)} → ${slicerList(b.hiddenSlicers)}`)
    }
    change(c, 'After stamping copies', a.stampGrouping, b.stampGrouping, stampName)
    change(c, 'Auto align', a.autoAlign, b.autoAlign, onOff)
    if (b.tagReaderPort !== undefined && !sameJson(a.tagReaderPort, b.tagReaderPort)) {
      c.push(`NFC tag reader's USB port: ${a.tagReaderPort ? 'remembered' : 'none'} → ${b.tagReaderPort ? 'the backup’s reader' : 'none'}`)
    }
    if (b.imagePresets && !sameJson(a.imagePresets, b.imagePresets)) {
      c.push(`Image presets: ${names(a.imagePresets)} → ${names(b.imagePresets)}`)
    }
    add('preferences', c)
  }

  if (backup.printer) {
    const a = now.printer
    const b = backup.printer
    const c: string[] = []
    change(c, 'Slicer', a.slicer, b.slicer, (s) => SLICER_NAMES[s])
    if (b.printers) {
      const customA = a.customPrinters.map(customPrinterProfile)
      const customB = (b.customPrinters ?? a.customPrinters).map(customPrinterProfile)
      for (const slicer of SLICER_TARGETS) {
        const idA = a.printers[slicer]
        const idB = b.printers[slicer]
        if ((idA ?? null) === (idB ?? null)) continue
        const label = (id: string | undefined, custom: typeof customA) =>
          findPrinter(id, slicer, custom)?.label ?? 'none'
        c.push(`Printer for ${SLICER_NAMES[slicer]}: ${label(idA, customA)} → ${label(idB, customB)}`)
      }
    }
    if (b.filamentSetups) {
      const ids = new Set([...Object.keys(a.filamentSetups), ...Object.keys(b.filamentSetups)])
      const n = [...ids].filter((id) => a.filamentSetups[id] !== b.filamentSetups![id]).length
      if (n) c.push(`Filament setup: different for ${n} ${n === 1 ? 'printer' : 'printers'}`)
    }
    change(c, 'Nozzle', a.nozzleMm, b.nozzleMm, (v) => `${v} mm`)
    change(c, 'Layer height', a.layerHeightMm, b.layerHeightMm, (v) => `${v} mm`)
    change(c, 'Sub-layers', a.mixSublayers, b.mixSublayers, onOff)
    change(c, 'Seconds per change', a.changeSeconds, b.changeSeconds, (v) =>
      v == null ? 'typical for the setup' : `${v} s`,
    )
    if (b.savedPrinters && !sameJson(a.savedPrinters, b.savedPrinters)) {
      c.push(`Saved printers: ${names(a.savedPrinters)} → ${names(b.savedPrinters)}`)
    }
    if (b.customPrinters && !sameJson(a.customPrinters, b.customPrinters)) {
      c.push(`Custom printers: ${names(a.customPrinters)} → ${names(b.customPrinters)}`)
    }
    add('printer', c)
  }

  if (backup.filaments) {
    const a = now.filaments
    const b = backup.filaments
    const c: string[] = []
    if (b.loaded && !sameFilaments(a.loaded, b.loaded)) {
      c.push(`Filaments: ${names(a.loaded)} → ${names(b.loaded)}`)
    }
    if (b.objectFilamentId !== undefined) {
      const name = (list: Filament[], id: string | null) =>
        (list.find((f) => f.id === id) ?? list[0])?.name ?? 'none'
      const before = name(a.loaded, a.objectFilamentId)
      const after = name(b.loaded ?? a.loaded, b.objectFilamentId)
      if (before !== after) c.push(`Object filament: ${before} → ${after}`)
    }
    change(c, 'These are my filaments', a.confirmed, b.confirmed, (v) => (v ? 'said' : 'not said'))
    add('filaments', c)
  }

  if (backup.myFilaments) {
    const a = now.myFilaments
    const b = backup.myFilaments
    const c: string[] = []
    if (!sameFilaments(a, b)) {
      const added = b.filter((f) => !findMyFilament(a, f)).length
      const changed = b.filter((f) => {
        const mine = findMyFilament(a, f)
        return mine && !sameFilament(mine, f)
      }).length
      const removed = a.filter((f) => !findMyFilament(b, f)).length
      c.push(`Replaces your ${spools(a.length)} with the backup's ${spools(b.length)}`)
      const parts = [
        added && `${added} new`,
        changed && `${changed} with other details`,
        removed && `${removed} of yours not in the backup, which would be removed`,
      ].filter(Boolean)
      if (parts.length) c.push(parts.join(', '))
    }
    add('myFilaments', c)
  }

  if (backup.layout) {
    const a = now.layout
    const b = backup.layout
    const c: string[] = []
    if (b.panelWidths !== undefined && !sameJson(a.panelWidths, b.panelWidths)) {
      const w = (v: BackupLayout['panelWidths']) => (v ? `${v.left} and ${v.right} px` : 'the defaults')
      c.push(`Sidebar widths: ${w(a.panelWidths)} → ${w(b.panelWidths)}`)
    }
    if (b.collapsedSidebars && !sameJson(a.collapsedSidebars, b.collapsedSidebars)) {
      const shown = (v: CollapsedSidebars) =>
        v.left && v.right ? 'both hidden' : v.left ? 'left hidden' : v.right ? 'right hidden' : 'both shown'
      c.push(`Sidebars: ${shown(a.collapsedSidebars)} → ${shown(b.collapsedSidebars)}`)
    }
    if (b.openPanels) {
      const ids = new Set([...Object.keys(a.openPanels), ...Object.keys(b.openPanels)])
      const n = [...ids].filter((id) => id in b.openPanels! && a.openPanels[id] !== b.openPanels![id]).length
      if (n) c.push(`Open and folded panels: different for ${n} ${n === 1 ? 'panel' : 'panels'}`)
    }
    change(c, 'View controls hint', a.viewControlsHidden, b.viewControlsHidden, (v) => (v ? 'hidden' : 'shown'))
    change(c, 'Keep all filaments answer', a.keepAllFilaments, b.keepAllFilaments, (v) => (v ? 'given' : 'none'))
    const seenName: Record<keyof SeenNotices, string> = {
      welcome: 'Welcome notice',
      mobileNotice: 'Phone and tablet notice',
      setup: 'First-visit setup',
      tour: 'Tour',
      filamentQuestion: 'What’s loaded question',
    }
    for (const k of Object.keys(seenName) as (keyof SeenNotices)[]) {
      change(c, seenName[k], a.seen[k], b.seen?.[k], (v) => (v ? 'seen' : 'not seen yet'))
    }
    add('layout', c)
  }
  return out
}

function change<T>(out: string[], label: string, a: T, b: T | undefined, show: (v: T) => string) {
  if (b === undefined || a === b) return
  out.push(`${label}: ${show(a)} → ${show(b)}`)
}

const onOff = (v: boolean) => (v ? 'on' : 'off')
const themeName = (t: ThemePreference) => (t === 'system' ? 'Auto' : t === 'light' ? 'Light' : 'Dark')
const stampName = (s: StampGrouping) =>
  s === 'ask' ? 'ask' : s === 'merge' ? 'always merge' : 'always keep separate'
const slicerList = (list: readonly SlicerTarget[]) =>
  list.length ? list.map((t) => SLICER_NAMES[t]).join(', ') : 'none'
const sameList = <T,>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((v, i) => v === b[i])
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const spools = (n: number) => `${n} ${n === 1 ? 'spool' : 'spools'}`

/** Names, shortened past six: "White, Black, Red" or "none". */
function names(list: readonly { name: string }[]): string {
  if (!list.length) return 'none'
  const shown = list.slice(0, 6).map((f) => f.name.trim() || 'unnamed')
  return list.length > 6 ? `${shown.join(', ')} and ${list.length - 6} more` : shown.join(', ')
}

/** Same spools in the same order; ids aside, as a backup's ids may be its own. */
function sameFilaments(a: readonly Filament[], b: readonly Filament[]): boolean {
  return a.length === b.length && a.every((f, i) => sameFilament(f, b[i]!))
}

/** Only the groups the user ticked. */
export function pickGroups(backup: SettingsBackup, groups: ReadonlySet<SettingsGroup>): SettingsBackup {
  const out: SettingsBackup = {}
  for (const g of SETTINGS_GROUPS) {
    if (groups.has(g) && backup[g] !== undefined) (out as Record<string, unknown>)[g] = backup[g]
  }
  return out
}

/**
 * Put back the preferences kept outside the app store (Preferences…, the tag
 * reader's port). The theme, the stamp grouping and Auto align are the caller's: they
 * live in React state.
 */
export function applyBrowserPreferences(p: Partial<BackupPreferences>, storage?: Storage | null) {
  if (p.googleFonts !== undefined) setGoogleFontsAllowed(p.googleFonts, storage)
  if (p.hiddenSlicers !== undefined) setHiddenSlicers(p.hiddenSlicers, storage)
  if (p.tagReaderPort !== undefined) {
    writeItem(storage, TAG_READER_PORT_KEY, p.tagReaderPort ? JSON.stringify(p.tagReaderPort) : null)
  }
  if (p.imagePresets !== undefined) {
    writeItem(storage, IMAGE_PRESETS_KEY, p.imagePresets.length ? JSON.stringify(p.imagePresets) : null)
  }
}

/**
 * Put back the layout and the notices seen. The components read them when
 * they mount, so they take effect the next time Spoolmark opens.
 */
export function applyBrowserLayout(l: NonNullable<SettingsBackup['layout']>, storage?: Storage | null) {
  if (l.panelWidths !== undefined) {
    writeItem(storage, SIDEBAR_WIDTHS_KEY, l.panelWidths ? JSON.stringify(l.panelWidths) : null)
  }
  if (l.collapsedSidebars) writeItem(storage, COLLAPSED_SIDEBARS_KEY, JSON.stringify(l.collapsedSidebars))
  if (l.openPanels) writeItem(storage, OPEN_SECTIONS_KEY, JSON.stringify(l.openPanels))
  if (l.viewControlsHidden !== undefined) writeItem(storage, VIEW_HINT_HIDDEN_KEY, l.viewControlsHidden ? '1' : '0')
  if (l.keepAllFilaments !== undefined) writeItem(storage, KEEP_ALL_FILAMENTS_KEY, l.keepAllFilaments)
  const seenKeys: Record<keyof SeenNotices, string> = {
    welcome: WELCOME_SEEN_KEY,
    mobileNotice: MOBILE_NOTICE_SEEN_KEY,
    setup: SETUP_SEEN_KEY,
    tour: TOUR_SEEN_KEY,
    filamentQuestion: FILAMENT_QUESTION_SEEN_KEY,
  }
  for (const [k, key] of Object.entries(seenKeys) as [keyof SeenNotices, string][]) {
    const seen = l.seen?.[k]
    if (seen !== undefined) writeItem(storage, key, seen ? '1' : null)
  }
}

/** Set or (null) remove a key; storage that refuses is skipped, as everywhere else. */
function writeItem(storage: Storage | null | undefined, key: string, value: string | null) {
  try {
    const st = storage === undefined ? localStorage : storage
    if (!st) return
    if (value == null) st.removeItem(key)
    else st.setItem(key, value)
  } catch {
    // Storage blocked (private mode): this setting isn't kept.
  }
}
