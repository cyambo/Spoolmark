import { DEFAULT_PATTERN, PATTERN_KINDS, PATTERN_TILE_MAX_MM, PATTERN_TILE_MIN_MM } from './patterns'
import { parseSavedView, type SavedView } from './savedView'
import { DEFAULT_QR, QR_LEVELS } from './qrSticker'
import { LETTER_SPACING_MAX, LETTER_SPACING_MIN, OUTLINE_MAX, OUTLINE_MIN } from './limits'
import { isSlicerTarget, type Filament, type ImageAdjust, type ProjectFont, type SlicerTarget, type Sticker, type StickerRelief, type StickerText, type StickerPattern, type StickerQr, type PaintDab, type ModelDab, type ColorHeights } from '../types'
import { sanitizeProjectFonts } from './projectFonts'
import { clampModelScale } from './modelScale'
import { normalizeSpin } from './printOrientation'
import { clampLayerHeight } from './mixLayers'
import {
  MAX_THICKNESS_MM,
  MIN_THICKNESS_MM,
  normalizeStickerMode,
  stickerUpVector,
  uprightRotation,
} from './stickerFrame'
import { normalizeAdjust } from './imageAdjust'
import {
  CELL_MM_MAX,
  CELL_MM_MIN,
  INSET_MM_MAX,
  INSET_MM_MIN,
  MAX_MIX_COLORS,
  WRAP_DEG_MAX,
  WRAP_DEG_MIN,
} from './limits'
import { FILL_ANGLE_MAX_DEG, FILL_ANGLE_MIN_DEG } from './surfaceFill'
import { MAX_SMOOTHING, MAX_SPECK_MM2 } from './cellColors'
import { MAX_CHAMFER_MM } from './stickerProjection'
import { RELIEF_MIN_BASE_MM } from './stickerRelief'
import { isModelPatternKind, MODEL_PATTERN_MAX_MM, MODEL_PATTERN_MIN_MM } from './modelPattern'
import { dropSingletonGroups } from './stickerGroups'

/**
 * The project file format, as written. docs/project-format.md is its spec.
 * Readers open any minor version of their major (newer minors only add
 * optional fields) and refuse any other major.
 */
export const FORMAT_ID = 'spoolmark'
export const FORMAT_VERSION = '1.7'
const FORMAT_MAJOR = 1

/** Other tools' data, by tool name. Kept as read and written back unchanged. */
export type Extensions = Record<string, unknown>

/** A project as the app holds it. The file form is projectToJson's output. */
export interface SpoolmarkProject {
  slicerTarget: SlicerTarget
  baseFilamentId: string | null
  filaments: Filament[]
  stickers: Sticker[]
  /** Font files saved in the project; missing when there are none. */
  fonts?: ProjectFont[]
  /** Original model filename */
  modelName: string | null
  /** Model file as base64 data URL (stl/obj) when saved with geometry */
  modelDataUrl: string | null
  /** Direction (model file coordinates) printed facing up; null or missing = the file's +Z. */
  printUp?: [number, number, number] | null
  /** Rotation on the bed about the print's up (degrees, -180…180); missing is 0. */
  printSpin?: number
  /** Color painted on the model itself, oldest step first. */
  paint?: ModelDab[]
  /** How the model was turned and zoomed on screen; absent = the top view. */
  view?: SavedView
  /** Model scale (1 or missing = the file's size); the stickers are stored at this scale. */
  modelScale?: number
  /** Slicer layer height the mixes were matched for (Orca, Bambu). */
  layerHeightMm?: number
  /** Two passes per layer for mixes (Orca's "Mixed color sublayer"). */
  mixSublayers?: boolean
  /** Project-level extensions read from the file. */
  extensions?: Extensions
}

function isVec3(v: unknown): v is [number, number, number] {
  return Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n))
}

function isPositive(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0
}

/**
 * A number from a file, clamped to the range the app's controls allow, or
 * undefined when it isn't a finite number. The spec lists these ranges, so
 * a hand-written or foreign file can't push a setting where the app never
 * puts it.
 */
function clampNumber(v: unknown, min: number, max: number): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined
  return Math.min(max, Math.max(min, v))
}

/** A setting where 0 or less means off: undefined then, otherwise clamped. */
function clampOptional(v: unknown, min: number, max: number): number | undefined {
  return isPositive(v) ? clampNumber(v, min, max) : undefined
}

/** A whole-number setting where 0 means off (Smoothing passes). */
function roundedOptional(v: unknown, max: number): number | undefined {
  const n = clampNumber(v, 0, max)
  return n !== undefined && Math.round(n) > 0 ? Math.round(n) : undefined
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

/** A sticker as the file holds it: the required fields are there and usable. */
function isFileSticker(raw: unknown): raw is Record<string, unknown> & {
  id: string
  imageDataUrl: string
  position: [number, number, number]
  normal: [number, number, number]
  widthMm: number
  heightMm: number
} {
  if (!isRecord(raw)) return false
  return (
    typeof raw.id === 'string' &&
    typeof raw.imageDataUrl === 'string' &&
    isVec3(raw.position) &&
    isVec3(raw.normal) &&
    Math.hypot(...raw.normal) > 1e-6 &&
    isPositive(raw.widthMm) &&
    isPositive(raw.heightMm)
  )
}

function parseExtensions(v: unknown): Extensions | undefined {
  return isRecord(v) && Object.keys(v).length ? v : undefined
}

const HEX_COLOR = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i
const FILAMENT_SOURCES = new Set<Filament['source']>(['manual', 'td1s', 'filamentcolors'])

function normalizeColor(c: string): string {
  const h = c.trim().replace(/^#/, '')
  const full = h.length === 3 ? [...h].map((x) => x + x).join('') : h
  return `#${full.toUpperCase()}`
}

/**
 * Filaments from a project file or local storage, made safe to use: entries
 * without a readable color are dropped, the other fields get defaults.
 * Anything that reaches the palette code with a bad color would crash it.
 */
export function sanitizeFilaments(raw: unknown): Filament[] {
  if (!Array.isArray(raw)) return []
  const out: Filament[] = []
  const ids = new Set<string>()
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const f = entry as Record<string, unknown>
    if (typeof f.color !== 'string' || !HEX_COLOR.test(f.color.trim())) continue
    let id = typeof f.id === 'string' && f.id ? f.id : crypto.randomUUID()
    if (ids.has(id)) id = crypto.randomUUID()
    ids.add(id)
    const source = FILAMENT_SOURCES.has(f.source as Filament['source'])
      ? (f.source as Filament['source'])
      : 'manual'
    const filament: Filament = {
      id,
      name: typeof f.name === 'string' ? f.name : `Filament ${out.length + 1}`,
      color: normalizeColor(f.color),
      source,
    }
    if (isPositive(f.td)) {
      filament.td = f.td
      if (f.tdApprox === true) filament.tdApprox = true
    }
    if (typeof f.libraryId === 'number' && Number.isFinite(f.libraryId)) filament.libraryId = f.libraryId
    if (typeof f.libraryUrl === 'string') filament.libraryUrl = f.libraryUrl
    if (typeof f.material === 'string' && f.material.trim()) filament.material = f.material.trim()
    if (typeof f.brand === 'string' && f.brand.trim()) filament.brand = f.brand.trim()
    out.push(filament)
  }
  return out
}

/**
 * A filament in file form: only the fields the format defines, with blank
 * text fields and an approximate-TD flag without a TD left out, so what is
 * written is what a reader keeps. Project files and filament library files
 * (filamentLibrary.ts) both write filaments this way.
 */
export function filamentToJson(f: Filament): Record<string, unknown> {
  const text = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined)
  const td = isPositive(f.td) ? f.td : undefined
  return {
    id: f.id,
    name: f.name,
    color: HEX_COLOR.test(f.color.trim()) ? normalizeColor(f.color) : f.color,
    source: f.source,
    td,
    tdApprox: td !== undefined && f.tdApprox ? true : undefined,
    libraryId: typeof f.libraryId === 'number' && Number.isFinite(f.libraryId) ? f.libraryId : undefined,
    libraryUrl: text(f.libraryUrl),
    material: text(f.material),
    brand: text(f.brand),
  }
}

/**
 * A direction as written: 9 decimals, and unchanged by being read. Opening a
 * file works these out again (`asRead`: through the rotation, or by
 * normalizing), which can tip the last digit, and with it the file's hash. So
 * the value is read back here until it stays put.
 */
function settledDirection(
  v: [number, number, number],
  asRead: (v: [number, number, number]) => [number, number, number],
): [number, number, number] {
  const round = (d: [number, number, number]) =>
    d.map((n) => Math.round(n * 1e9) / 1e9) as [number, number, number]
  let out = round(asRead(v))
  for (let i = 0; i < 8; i++) {
    const next = round(asRead(out))
    if (next.every((n, k) => n === out[k])) break
    out = next
  }
  return out
}

/**
 * A sticker in file form. The image's top is stored as a direction (`up`)
 * rather than the app's rotation, which is measured from an internal axis
 * choice (stickerBasis) that other tools shouldn't need to copy.
 */
function stickerToJson(s: Sticker): Record<string, unknown> {
  const editor = s.hidden || s.locked ? { hidden: s.hidden || undefined, locked: s.locked || undefined } : undefined
  return {
    id: s.id,
    name: s.name,
    imageDataUrl: s.imageDataUrl,
    position: s.position,
    normal: s.normal,
    up: settledDirection(stickerUpVector(s.normal, s.rotation), (up) =>
      stickerUpVector(s.normal, uprightRotation(s.normal, up)),
    ),
    widthMm: s.width,
    heightMm: s.height,
    mapping: s.mapping === 'wrap' ? 'wrap' : 'project',
    noWrapBack: s.noWrapBack,
    wrapDeg: s.wrapDeg,
    mode: s.mode,
    raiseMm: s.raiseMm,
    insetMm: s.insetMm,
    chamferMm: s.chamferMm,
    relief: s.relief,
    levelTop: s.levelTop,
    maxColors: s.maxColors,
    cellMm: s.cellMm,
    smoothing: s.smoothing,
    adjust: s.adjust,
    speckMm2: s.speckMm2,
    colorPins: s.colorPins,
    colorHeights: s.colorHeights,
    solidFilamentId: s.solidFilamentId,
    groupId: s.groupId,
    text: s.text,
    qr: s.qr,
    pattern: s.pattern,
    area: s.area?.length ? s.area : undefined,
    editor,
    extensions: s.extensions,
  }
}

/**
 * The project in file form, model and images inline as data URLs (the
 * archive swaps them for files; the autosave keeps them). Fields that are
 * undefined are left out when it is turned into JSON.
 */
export function projectToJson(project: SpoolmarkProject): Record<string, unknown> {
  return {
    format: FORMAT_ID,
    version: FORMAT_VERSION,
    slicerTarget: project.slicerTarget,
    baseFilamentId: project.baseFilamentId,
    filaments: project.filaments.map(filamentToJson),
    stickers: project.stickers.map(stickerToJson),
    fonts: project.fonts?.length
      ? project.fonts.map((f) => ({ name: f.name, fontDataUrl: f.dataUrl }))
      : undefined,
    modelName: project.modelName,
    modelDataUrl: project.modelDataUrl,
    printUp: project.printUp ? settledDirection(project.printUp, (v) => parsePrintUp(v) ?? v) : null,
    printSpin: project.printSpin ? normalizeSpin(project.printSpin) || undefined : undefined,
    modelScale: project.modelScale !== undefined && project.modelScale !== 1 ? project.modelScale : undefined,
    layerHeightMm: project.layerHeightMm,
    mixSublayers: project.mixSublayers,
    paint: project.paint?.length ? project.paint : undefined,
    view: project.view,
    extensions: project.extensions,
  }
}

export function serializeProject(project: SpoolmarkProject): string {
  return JSON.stringify(projectToJson(project), null, 2)
}

/** Refuses files of another format or another major version. */
function checkFormat(raw: Record<string, unknown>) {
  if (raw.format !== FORMAT_ID) throw new Error('Not a Spoolmark project')
  const m = typeof raw.version === 'string' ? /^(\d+)\.(\d+)$/.exec(raw.version) : null
  if (!m) throw new Error(`Unsupported project version: ${JSON.stringify(raw.version)}`)
  const major = Number(m[1])
  if (major > FORMAT_MAJOR) {
    throw new Error(`This project needs a newer version of Spoolmark (format ${raw.version})`)
  }
  if (major !== FORMAT_MAJOR) throw new Error(`Unsupported project version: ${raw.version}`)
}

/** String → string pins only; anything else (or an empty map) is dropped. */
function sanitizeColorPins(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' && k && v && k !== v) out[k] = v
  }
  return Object.keys(out).length ? out : undefined
}

/** Per-color heights in mm, 0 … 3; 0 means the color doesn't print. */
function sanitizeColorHeights(raw: unknown): ColorHeights | undefined {
  if (!isRecord(raw) || !isRecord(raw.byColor)) return undefined
  const clamp = (mm: number) => Math.min(MAX_THICKNESS_MM, Math.max(0, mm))
  const byColor: Record<string, number> = {}
  for (const [k, v] of Object.entries(raw.byColor)) {
    if (k && typeof v === 'number' && Number.isFinite(v)) byColor[k] = clamp(v)
  }
  if (!Object.keys(byColor).length) return undefined
  const held = typeof raw.matchMm === 'number' && raw.matchMm > 0 ? clamp(raw.matchMm) : MAX_THICKNESS_MM
  return { matchMm: held, byColor }
}

/**
 * A sticker's Relief, or undefined when missing or malformed. A map source
 * needs its image: without one the whole relief is dropped.
 */
function sanitizeRelief(raw: unknown): StickerRelief | undefined {
  if (!isRecord(raw)) return undefined
  const common = {
    invert: raw.invert === true ? true : undefined,
    baseMm: clampOptional(raw.baseMm, RELIEF_MIN_BASE_MM, MAX_THICKNESS_MM),
  }
  if (raw.source === 'luminance') return { source: 'luminance', ...common }
  if (raw.source === 'image' && typeof raw.imageDataUrl === 'string' && raw.imageDataUrl) {
    return { source: 'image', imageDataUrl: raw.imageDataUrl, ...common }
  }
  return undefined
}

const TEXT_FONT_SOURCES = new Set<StickerText['fontSource']>(['builtin', 'system', 'google', 'upload'])

/** A text sticker's text and font, or undefined when missing or malformed. */
function sanitizeStickerText(raw: unknown): StickerText | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const t = raw as Record<string, unknown>
  if (typeof t.text !== 'string' || !t.text.trim()) return undefined
  if (typeof t.fontName !== 'string' || !TEXT_FONT_SOURCES.has(t.fontSource as StickerText['fontSource'])) {
    return undefined
  }
  const spacing = clampNumber(t.letterSpacing, LETTER_SPACING_MIN, LETTER_SPACING_MAX)
  const outline = isRecord(t.outline) ? t.outline : null
  const outlineWidth = outline ? clampNumber(outline.width, OUTLINE_MIN, OUTLINE_MAX) : undefined
  return {
    text: t.text,
    color: hexOr(t.color, '#1A1A1A'),
    bold: t.bold !== false,
    fontSource: t.fontSource as StickerText['fontSource'],
    fontName: t.fontName,
    ...(t.align === 'center' || t.align === 'right' ? { align: t.align } : {}),
    ...(spacing ? { letterSpacing: spacing } : {}),
    ...(outline && outlineWidth !== undefined
      ? { outline: { color: hexOr(outline.color, '#FFFFFF'), width: outlineWidth } }
      : {}),
  }
}

function hexOr(v: unknown, fallback: string): string {
  return typeof v === 'string' && HEX_COLOR.test(v) ? normalizeColor(v) : fallback
}

function sanitizeStickerQr(raw: unknown): StickerQr | undefined {
  if (!isRecord(raw) || typeof raw.text !== 'string' || !raw.text) return undefined
  return {
    text: raw.text,
    level: QR_LEVELS.some((l) => l.level === raw.level) ? (raw.level as StickerQr['level']) : DEFAULT_QR.level,
    color: hexOr(raw.color, DEFAULT_QR.color),
    background: hexOr(raw.background, DEFAULT_QR.background),
  }
}

function sanitizeStickerPattern(raw: unknown): StickerPattern | undefined {
  if (!isRecord(raw) || !PATTERN_KINDS.some((k) => k.kind === raw.kind)) return undefined
  const kind = raw.kind as StickerPattern['kind']
  const tile = typeof raw.tileDataUrl === 'string' && raw.tileDataUrl ? raw.tileDataUrl : undefined
  // A picture pattern with no picture can't be redrawn: it stays a plain image.
  if (kind === 'image' && !tile) return undefined
  return {
    kind,
    tileMm: clampNumber(raw.tileMm, PATTERN_TILE_MIN_MM, PATTERN_TILE_MAX_MM) ?? DEFAULT_PATTERN.tileMm,
    angle: clampNumber(raw.angle, -180, 180) ?? 0,
    color: hexOr(raw.color, DEFAULT_PATTERN.color),
    background: typeof raw.background === 'string' && HEX_COLOR.test(raw.background) ? normalizeColor(raw.background) : null,
    ...(kind === 'image' ? { tileDataUrl: tile } : {}),
  }
}

/** A painting step, or undefined when it can't be placed. */
function sanitizeDab(raw: unknown): PaintDab | undefined {
  if (!isRecord(raw) || !isVec3(raw.center)) return undefined
  const fill = clampNumber(raw.fillDeg, FILL_ANGLE_MIN_DEG, FILL_ANGLE_MAX_DEG)
  const radius = typeof raw.radiusMm === 'number' && raw.radiusMm > 0 && Number.isFinite(raw.radiusMm) ? raw.radiusMm : undefined
  const edge = Array.isArray(raw.loopEdge) && raw.loopEdge.length === 2 ? raw.loopEdge : undefined
  const loop: PaintDab['loopEdge'] =
    edge && isVec3(edge[0]) && isVec3(edge[1])
      ? [
          [edge[0][0], edge[0][1], edge[0][2]],
          [edge[1][0], edge[1][1], edge[1][2]],
        ]
      : undefined
  if (loop === undefined && fill === undefined && radius === undefined) return undefined
  return {
    center: [raw.center[0], raw.center[1], raw.center[2]],
    ...(loop ? { loopEdge: loop } : fill !== undefined ? { fillDeg: fill } : { radiusMm: radius }),
    ...(raw.erase === true ? { erase: true } : {}),
  }
}

/** The painted area's usable dabs, or undefined when there are none. */
function sanitizeArea(raw: unknown): PaintDab[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const dabs = raw.flatMap((d) => sanitizeDab(d) ?? [])
  return dabs.length ? dabs : undefined
}

/** Color painted on the model: a dab that paints needs the filament it paints with. */
function sanitizePaint(raw: unknown): ModelDab[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const dabs = raw.flatMap((d): ModelDab[] => {
    const pattern = isRecord(d) && isRecord(d.pattern) ? d.pattern : undefined
    if (pattern && isRecord(d)) {
      const sizeMm = clampNumber(pattern.sizeMm, MODEL_PATTERN_MIN_MM, MODEL_PATTERN_MAX_MM)
      if (!isVec3(d.center) || !isModelPatternKind(pattern.kind) || sizeMm === undefined) return []
      if (typeof d.filamentId !== 'string' || !d.filamentId) return []
      const center: [number, number, number] = [d.center[0], d.center[1], d.center[2]]
      return [{ center, pattern: { kind: pattern.kind, sizeMm }, filamentId: d.filamentId }]
    }
    const dab = sanitizeDab(d)
    if (!dab) return []
    if (dab.erase) return [dab]
    const id = (d as Record<string, unknown>).filamentId
    return typeof id === 'string' && id ? [{ ...dab, filamentId: id }] : []
  })
  return dabs.length ? dabs : undefined
}

export function parseProject(json: string): SpoolmarkProject {
  return parseProjectValue(JSON.parse(json))
}

/** A project already parsed from JSON (or unpacked from a `.spoolmark` zip), checked. */
export function parseProjectValue(value: unknown): SpoolmarkProject {
  if (!isRecord(value)) throw new Error('Invalid project file')
  const raw = value
  checkFormat(raw)
  if (!Array.isArray(raw.filaments) || !Array.isArray(raw.stickers)) {
    throw new Error('Project missing filaments or stickers')
  }
  // The app finds stickers by id, so two of one id would be edited and
  // deleted as one: a repeat gets a new one.
  const stickerIds = new Set<string>()
  const read = raw.stickers.filter(isFileSticker).map((s, i): Sticker => {
    const id = !s.id || stickerIds.has(s.id) ? crypto.randomUUID() : s.id
    stickerIds.add(id)
    const editor = isRecord(s.editor) ? s.editor : {}
    return {
      id,
      name: typeof s.name === 'string' ? s.name : `Sticker ${i + 1}`,
      imageDataUrl: s.imageDataUrl,
      position: [...s.position],
      normal: [...s.normal],
      rotation: isVec3(s.up) ? uprightRotation(s.normal, s.up) : 0,
      width: s.widthMm,
      height: s.heightMm,
      mode: normalizeStickerMode(s.mode),
      raiseMm: clampOptional(s.raiseMm, MIN_THICKNESS_MM, MAX_THICKNESS_MM) ?? 0.4,
      insetMm: clampOptional(s.insetMm, INSET_MM_MIN, INSET_MM_MAX),
      maxColors: Math.round(clampNumber(s.maxColors, 1, MAX_MIX_COLORS) ?? 8),
      wrapDeg: clampNumber(s.wrapDeg, WRAP_DEG_MIN, WRAP_DEG_MAX) ?? 110,
      mapping: s.mapping === 'wrap' ? 'wrap' : 'project',
      noWrapBack: s.noWrapBack === true ? true : undefined,
      cellMm: clampOptional(s.cellMm, CELL_MM_MIN, CELL_MM_MAX),
      smoothing: roundedOptional(s.smoothing, MAX_SMOOTHING),
      speckMm2: clampOptional(s.speckMm2, 0, MAX_SPECK_MM2),
      adjust: normalizeAdjust(isRecord(s.adjust) ? (s.adjust as ImageAdjust) : undefined),
      relief: sanitizeRelief(s.relief),
      levelTop: s.levelTop === true ? true : undefined,
      chamferMm: clampOptional(s.chamferMm, 0, MAX_CHAMFER_MM),
      colorPins: sanitizeColorPins(s.colorPins),
      colorHeights: sanitizeColorHeights(s.colorHeights),
      solidFilamentId:
        typeof s.solidFilamentId === 'string' && s.solidFilamentId ? s.solidFilamentId : undefined,
      hidden: editor.hidden === true ? true : undefined,
      locked: editor.locked === true ? true : undefined,
      groupId: typeof s.groupId === 'string' && s.groupId ? s.groupId : undefined,
      text: sanitizeStickerText(s.text),
      qr: sanitizeStickerQr(s.qr),
      pattern: sanitizeStickerPattern(s.pattern),
      area: sanitizeArea(s.area),
      extensions: parseExtensions(s.extensions),
    }
  })
  // A group needs two stickers: one left on its own (its copies dropped or
  // missing their images) is an ordinary sticker.
  const stickers = dropSingletonGroups(read)
  const extensions = parseExtensions(raw.extensions)
  const fonts = sanitizeProjectFonts(raw.fonts)
  const paint = sanitizePaint(raw.paint)
  const view = parseSavedView(raw.view)
  return {
    slicerTarget: isSlicerTarget(raw.slicerTarget) ? raw.slicerTarget : 'orca',
    baseFilamentId: typeof raw.baseFilamentId === 'string' ? raw.baseFilamentId : null,
    filaments: sanitizeFilaments(raw.filaments),
    stickers,
    ...(fonts.length ? { fonts } : {}),
    modelName: typeof raw.modelName === 'string' ? raw.modelName : null,
    modelDataUrl: typeof raw.modelDataUrl === 'string' ? raw.modelDataUrl : null,
    printUp: parsePrintUp(raw.printUp),
    ...(parsePrintSpin(raw.printSpin) ? { printSpin: parsePrintSpin(raw.printSpin) } : {}),
    ...(parseModelScale(raw.modelScale) !== 1 ? { modelScale: parseModelScale(raw.modelScale) } : {}),
    ...(typeof raw.layerHeightMm === 'number' && Number.isFinite(raw.layerHeightMm)
      ? { layerHeightMm: clampLayerHeight(raw.layerHeightMm) }
      : {}),
    ...(typeof raw.mixSublayers === 'boolean' ? { mixSublayers: raw.mixSublayers } : {}),
    ...(paint ? { paint } : {}),
    ...(view ? { view } : {}),
    ...(extensions ? { extensions } : {}),
  }
}

function parseModelScale(v: unknown): number {
  return typeof v === 'number' ? clampModelScale(v) : 1
}

function parsePrintSpin(v: unknown): number {
  return typeof v === 'number' ? normalizeSpin(v) : 0
}

function parsePrintUp(v: unknown): [number, number, number] | null {
  if (!isVec3(v)) return null
  const l = Math.hypot(v[0], v[1], v[2])
  if (!(l > 1e-6)) return null
  return [v[0] / l, v[1] / l, v[2] / l]
}

export async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Could not read file'))
    }
    reader.onerror = () => reject(new Error('Could not read file'))
    reader.readAsDataURL(file)
  })
}

export function dataUrlToObjectUrl(dataUrl: string): string {
  const comma = dataUrl.indexOf(',')
  if (comma < 0) throw new Error('Invalid data URL')
  const header = dataUrl.slice(0, comma)
  const payload = dataUrl.slice(comma + 1)
  const isBase64 = /;base64/i.test(header)
  const mimeMatch = /^data:([^;,]+)/i.exec(header)
  const mime = mimeMatch?.[1] ?? 'application/octet-stream'
  const binary = isBase64 ? atob(payload) : decodeURIComponent(payload)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return URL.createObjectURL(new Blob([bytes], { type: mime }))
}
