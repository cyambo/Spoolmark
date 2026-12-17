import { isSlicerTarget, type Filament, type ImageAdjust, type SlicerTarget, type Sticker, type StickerText } from '../types'
import { clampModelScale } from './modelScale'
import { clampLayerHeight } from './mixLayers'
import { normalizeStickerMode, stickerThicknessMm, thicknessPatch } from './stickerFrame'
import { normalizeAdjust } from './imageAdjust'

/**
 * 2: stickers are stored in model file coordinates (mm).
 * 1: stickers were stored in a centered, 80 mm-normalized model space.
 */
export const PROJECT_VERSION = 2 as const

export interface SpoolmarkProject {
  version: typeof PROJECT_VERSION
  slicerTarget: SlicerTarget
  baseFilamentId: string | null
  filaments: Filament[]
  stickers: Sticker[]
  /** Original model filename */
  modelName: string | null
  /** Model file as base64 data URL (stl/obj) when saved with geometry */
  modelDataUrl: string | null
  /** Direction (model file coordinates) printed facing up; null or missing = the file's +Z. */
  printUp?: [number, number, number] | null
  /** Model scale (1 or missing = the file's size); the stickers are stored at this scale. */
  modelScale?: number
  /** Slicer layer height the mixes were matched for (Orca, Bambu). */
  layerHeightMm?: number
  /** Two passes per layer for mixes (Orca's "Mixed color sublayer"). */
  mixSublayers?: boolean
}

/** Parsed project plus whether sticker coordinates still need the v1 → v2 conversion. */
export type ParsedProject = SpoolmarkProject & { legacyNormalized: boolean }

function isVec3(v: unknown): v is [number, number, number] {
  return Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n))
}

function isPositive(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0
}

function isSticker(raw: unknown): raw is Sticker {
  if (!raw || typeof raw !== 'object') return false
  const s = raw as Record<string, unknown>
  return (
    typeof s.id === 'string' &&
    typeof s.imageDataUrl === 'string' &&
    isVec3(s.position) &&
    isVec3(s.normal) &&
    isPositive(s.width) &&
    isPositive(s.height)
  )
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
 * without a readable colour are dropped, the other fields get defaults.
 * Anything that reaches the palette code with a bad colour would crash it.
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

export function serializeProject(project: SpoolmarkProject): string {
  return JSON.stringify(project, null, 2)
}

/** Depth an old recess-mode sticker stored as `recessMm`, if any. */
function legacyRecessMm(s: object): number | undefined {
  const d = (s as { recessMm?: unknown }).recessMm
  return typeof d === 'number' ? d : undefined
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

const TEXT_FONT_SOURCES = new Set<StickerText['fontSource']>(['builtin', 'system', 'google', 'upload'])

/** A text sticker's text and font, or undefined when missing or malformed. */
function sanitizeStickerText(raw: unknown): StickerText | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const t = raw as Record<string, unknown>
  if (typeof t.text !== 'string' || !t.text.trim()) return undefined
  if (typeof t.fontName !== 'string' || !TEXT_FONT_SOURCES.has(t.fontSource as StickerText['fontSource'])) {
    return undefined
  }
  return {
    text: t.text,
    color: typeof t.color === 'string' && HEX_COLOR.test(t.color) ? normalizeColor(t.color) : '#1A1A1A',
    bold: t.bold !== false,
    fontSource: t.fontSource as StickerText['fontSource'],
    fontName: t.fontName,
  }
}

export function parseProject(json: string): ParsedProject {
  return parseProjectValue(JSON.parse(json))
}

/** A project already parsed from JSON (or unpacked from a `.spoolmark` zip), checked. */
export function parseProjectValue(value: unknown): ParsedProject {
  const raw = value as Partial<SpoolmarkProject>
  if (!raw || typeof raw !== 'object') throw new Error('Invalid project file')
  const version = raw.version as number | undefined
  if (version !== 1 && version !== 2) throw new Error(`Unsupported project version: ${String(raw.version)}`)
  if (!Array.isArray(raw.filaments) || !Array.isArray(raw.stickers)) {
    throw new Error('Project missing filaments or stickers')
  }
  const stickers = raw.stickers.filter(isSticker).map((s, i) => {
    const mode = normalizeStickerMode(s.mode)
    // Colour and raise share one thickness now: keep the one this mode used.
    const thickness = stickerThicknessMm({
      mode: typeof s.mode === 'string' ? s.mode : mode,
      raiseMm: typeof s.raiseMm === 'number' ? s.raiseMm : 0.4,
      shellMm: typeof s.shellMm === 'number' ? s.shellMm : 0.4,
    })
    return {
      ...s,
      name: typeof s.name === 'string' ? s.name : `Sticker ${i + 1}`,
      mode,
      rotation: typeof s.rotation === 'number' && Number.isFinite(s.rotation) ? s.rotation : 0,
      ...thicknessPatch(thickness),
      // Old recess projects stored their depth as recessMm.
      insetMm: typeof s.insetMm === 'number' ? s.insetMm : legacyRecessMm(s),
      maxColors: typeof s.maxColors === 'number' ? s.maxColors : 8,
      wrapDeg: typeof s.wrapDeg === 'number' ? s.wrapDeg : 110,
      mapping: s.mapping === 'wrap' ? ('wrap' as const) : ('project' as const),
      noWrapBack: s.noWrapBack === true ? true : undefined,
      cellMm: typeof s.cellMm === 'number' ? s.cellMm : undefined,
      smoothing: typeof s.smoothing === 'number' && s.smoothing > 0 ? s.smoothing : undefined,
      speckMm2: typeof s.speckMm2 === 'number' && s.speckMm2 > 0 ? s.speckMm2 : undefined,
      adjust: normalizeAdjust(s.adjust && typeof s.adjust === 'object' ? (s.adjust as ImageAdjust) : undefined),
      levelTop: s.levelTop === true ? true : undefined,
      chamferMm: typeof s.chamferMm === 'number' && s.chamferMm > 0 ? s.chamferMm : undefined,
      colorPins: sanitizeColorPins(s.colorPins),
      solidFilamentId:
        typeof s.solidFilamentId === 'string' && s.solidFilamentId ? s.solidFilamentId : undefined,
      hidden: s.hidden === true ? true : undefined,
      locked: s.locked === true ? true : undefined,
      groupId: typeof s.groupId === 'string' && s.groupId ? s.groupId : undefined,
      text: sanitizeStickerText(s.text),
    }
  })
  return {
    version: PROJECT_VERSION,
    legacyNormalized: version === 1,
    slicerTarget: isSlicerTarget(raw.slicerTarget) ? raw.slicerTarget : 'orca',
    baseFilamentId: typeof raw.baseFilamentId === 'string' ? raw.baseFilamentId : null,
    filaments: sanitizeFilaments(raw.filaments),
    stickers,
    modelName: typeof raw.modelName === 'string' ? raw.modelName : null,
    modelDataUrl: typeof raw.modelDataUrl === 'string' ? raw.modelDataUrl : null,
    printUp: parsePrintUp(raw.printUp),
    ...(parseModelScale(raw.modelScale) !== 1 ? { modelScale: parseModelScale(raw.modelScale) } : {}),
    ...(typeof raw.layerHeightMm === 'number' && Number.isFinite(raw.layerHeightMm)
      ? { layerHeightMm: clampLayerHeight(raw.layerHeightMm) }
      : {}),
    ...(typeof raw.mixSublayers === 'boolean' ? { mixSublayers: raw.mixSublayers } : {}),
  }
}

function parseModelScale(v: unknown): number {
  return typeof v === 'number' ? clampModelScale(v) : 1
}

function parsePrintUp(v: unknown): [number, number, number] | null {
  if (!isVec3(v)) return null
  const l = Math.hypot(v[0], v[1], v[2])
  if (!(l > 1e-6)) return null
  return [v[0] / l, v[1] / l, v[2] / l]
}

/**
 * Map v1 stickers (normalized space) back into model file coordinates.
 * Sizes scale with the model so each sticker covers the same area; shell
 * thicknesses are physical intents and stay as they were.
 */
export function convertLegacyStickers(
  stickers: Sticker[],
  frame: { center: { x: number; y: number; z: number }; scale: number },
): Sticker[] {
  const k = 1 / frame.scale
  return stickers.map((s) => ({
    ...s,
    position: [
      s.position[0] * k + frame.center.x,
      s.position[1] * k + frame.center.y,
      s.position[2] * k + frame.center.z,
    ],
    normal: [...s.normal] as [number, number, number],
    width: s.width * k,
    height: s.height * k,
  }))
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
