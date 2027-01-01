import { strFromU8, strToU8, zipSync, type Zippable } from 'fflate'
import { parseProjectValue, projectToJson, type SpoolmarkProject } from './projectFile'
import { unzipLimited, ZipRefusedError } from './zipLimits'

/**
 * The `.spoolmark` project file: a zip holding the project JSON with the
 * model and sticker images as real files beside it, instead of base64 data
 * URLs inside the JSON (a third bigger, and not compressed).
 *
 *   project.json      projectToJson's output; modelDataUrl / imageDataUrl replaced by refs
 *   model/<name>      the original model file, as uploaded
 *   images/<n>.<ext>  sticker images, one per distinct image
 *   fonts/<n>.<ext>   font files saved in the project
 *
 * A ref is `{ "path": "images/0.png", "type": "image/png" }`, at
 * `project.modelFile`, at each sticker's `imageFile`, at each font's
 * `fontFile` and at the `imageFile`
 * of a sticker's `relief` that reads a separate height map. A `pattern` that
 * repeats a picture has it at `tileFile`.
 *
 * The format is described in docs/project-format.md. Older plain-JSON
 * `.spoolmark.json` files no longer open: readProjectBytes refuses them.
 */

export const ARCHIVE_EXTENSION = '.spoolmark'
export const ARCHIVE_MIME = 'application/vnd.spoolmark+zip'
const PROJECT_ENTRY = 'project.json'

interface FileRef {
  path: string
  type: string
}

/** Bytes and MIME type of a data URL (base64 or percent-encoded). */
export function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; type: string } {
  const comma = dataUrl.indexOf(',')
  if (!dataUrl.startsWith('data:') || comma < 0) throw new Error('Invalid data URL')
  const header = dataUrl.slice(5, comma)
  const payload = dataUrl.slice(comma + 1)
  const type = header.split(';')[0] || 'application/octet-stream'
  if (/;base64$/i.test(header) || /;base64;/i.test(header)) {
    const binary = atob(payload)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return { bytes, type }
  }
  return { bytes: strToU8(decodeURIComponent(payload)), type }
}

/** Base64 data URL of some bytes, built in chunks so large models don't overflow the stack. */
export function bytesToDataUrl(bytes: Uint8Array, type: string): string {
  const CHUNK = 0x8000
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK)))
  }
  return `data:${type || 'application/octet-stream'};base64,${btoa(parts.join(''))}`
}

const IMAGE_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
}

const FONT_EXT: Record<string, string> = {
  'font/ttf': 'ttf',
  'font/otf': 'otf',
  'font/woff': 'woff',
  'font/woff2': 'woff2',
}

/** Already-compressed formats are stored, not deflated again. */
function storeLevel(type: string): 0 | 6 {
  if (type === 'font/woff' || type === 'font/woff2') return 0
  return type in IMAGE_EXT && type !== 'image/svg+xml' ? 0 : 6
}

/** A model file name safe to use as a zip entry. */
function entryName(name: string | null): string {
  const base = (name ?? '').split(/[\\/]/).pop()?.replace(/[^\w.\- ]+/g, '_').trim()
  return base || 'model.stl'
}

/**
 * Every entry is stamped with this, not the time of saving, so the same
 * project saves as the same bytes and can be checked by its hash. Zip times
 * are local, so it is built from local fields to match in every time zone.
 */
const ENTRY_TIME = new Date(1980, 0, 1, 12)

/** JSON.stringify replacer: object keys in one order, however the object was built. */
function sortKeys(_key: string, value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
}

/** The project as `.spoolmark` zip bytes. */
export function packProject(project: SpoolmarkProject): Uint8Array {
  const files: Zippable = {}
  const add = (path: string, bytes: Uint8Array, type: string) => {
    files[path] = [bytes, { level: storeLevel(type) }]
  }

  let modelFile: FileRef | undefined
  if (project.modelDataUrl) {
    const { bytes, type } = dataUrlToBytes(project.modelDataUrl)
    modelFile = { path: `model/${entryName(project.modelName)}`, type }
    add(modelFile.path, bytes, type)
  }

  const { modelDataUrl: _model, stickers: jsonStickers, fonts: jsonFonts, ...top } = projectToJson(project)
  // Stamped copies and group members share one image: store it once.
  const byUrl = new Map<string, FileRef>()
  const imageRef = (url: string): FileRef => {
    let ref = byUrl.get(url)
    if (!ref) {
      const { bytes, type } = dataUrlToBytes(url)
      ref = { path: `images/${byUrl.size}.${IMAGE_EXT[type] ?? 'bin'}`, type }
      byUrl.set(url, ref)
      add(ref.path, bytes, type)
    }
    return ref
  }
  const stickers = (jsonStickers as Record<string, unknown>[]).map((s) => {
    const { imageDataUrl: url, relief, pattern, ...rest } = s
    const imageFile = imageRef(url as string)
    if (pattern && typeof pattern === 'object') {
      const { tileDataUrl, ...patternRest } = pattern as Record<string, unknown>
      rest.pattern = typeof tileDataUrl === 'string' ? { ...patternRest, tileFile: imageRef(tileDataUrl) } : patternRest
    }
    // A relief's height map is an image file too.
    if (relief && typeof relief === 'object') {
      const { imageDataUrl: mapUrl, ...reliefRest } = relief as Record<string, unknown>
      return {
        ...rest,
        imageFile,
        relief: typeof mapUrl === 'string' ? { ...reliefRest, imageFile: imageRef(mapUrl) } : reliefRest,
      }
    }
    return { ...rest, imageFile }
  })

  const fonts = (jsonFonts as { name: string; fontDataUrl: string }[] | undefined)?.map((f, i) => {
    const { bytes, type } = dataUrlToBytes(f.fontDataUrl)
    const fontFile = { path: `fonts/${i}.${FONT_EXT[type] ?? 'bin'}`, type }
    add(fontFile.path, bytes, type)
    return { name: f.name, fontFile }
  })

  const json = { ...top, modelFile, stickers, fonts }
  files[PROJECT_ENTRY] = [strToU8(JSON.stringify(json, sortKeys, 2)), { level: 6 }]
  return zipSync(files, { mtime: ENTRY_TIME })
}

function isRef(v: unknown): v is FileRef {
  return (
    !!v &&
    typeof v === 'object' &&
    typeof (v as FileRef).path === 'string' &&
    typeof (v as FileRef).type === 'string'
  )
}

/** Whether these bytes start like a zip (local file header "PK\3\4"). */
export function isZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4
}

/** A `.spoolmark` zip, back to a project with data URLs, checked like any project. */
export function unpackProject(zip: Uint8Array): SpoolmarkProject {
  let files: Record<string, Uint8Array>
  try {
    files = unzipLimited(zip)
  } catch (e) {
    if (e instanceof ZipRefusedError) throw e
    throw new Error('This project file is damaged (could not unzip it)')
  }
  const entry = files[PROJECT_ENTRY]
  if (!entry) throw new Error('Not a Spoolmark project (no project.json inside)')
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(strFromU8(entry)) as Record<string, unknown>
  } catch {
    throw new Error('Invalid project file')
  }
  if (!raw || typeof raw !== 'object') throw new Error('Invalid project file')

  const read = (ref: unknown): string | undefined => {
    if (!isRef(ref)) return undefined
    const bytes = files[ref.path]
    return bytes ? bytesToDataUrl(bytes, ref.type) : undefined
  }

  const { modelFile, ...rest } = raw
  const project = {
    ...rest,
    modelDataUrl: read(modelFile) ?? null,
    // A font whose file is missing has no fontDataUrl, and parseProject drops it.
    fonts: Array.isArray(raw.fonts)
      ? raw.fonts.map((f: unknown) => {
          if (!f || typeof f !== 'object') return f
          const { fontFile, ...font } = f as Record<string, unknown>
          return { ...font, fontDataUrl: read(fontFile) }
        })
      : undefined,
    // A sticker whose image is missing has no imageDataUrl, and parseProject drops it.
    stickers: Array.isArray(raw.stickers)
      ? raw.stickers.map((s: unknown) => {
          if (!s || typeof s !== 'object') return s
          const { imageFile, relief, ...st } = s as Record<string, unknown>
          if (st.pattern && typeof st.pattern === 'object') {
            const { tileFile, ...patternRest } = st.pattern as Record<string, unknown>
            st.pattern = { ...patternRest, tileDataUrl: read(tileFile) }
          }
          let reliefWithImage = relief
          if (relief && typeof relief === 'object') {
            const { imageFile: mapFile, ...reliefRest } = relief as Record<string, unknown>
            reliefWithImage = { ...reliefRest, imageDataUrl: read(mapFile) }
          }
          return { ...st, ...(reliefWithImage !== undefined ? { relief: reliefWithImage } : {}), imageDataUrl: read(imageFile) }
        })
      : raw.stickers,
  }
  return parseProjectValue(project)
}

/** A `.spoolmark` project file the user opened. */
export function readProjectBytes(bytes: Uint8Array): SpoolmarkProject {
  if (!isZip(bytes)) {
    // Most likely an old `.spoolmark.json` save, which is no longer read.
    throw new Error('Not a Spoolmark project (open a .spoolmark file)')
  }
  return unpackProject(bytes)
}

/** Whether a file name looks like a Spoolmark project. */
export function isProjectFileName(name: string): boolean {
  return name.toLowerCase().endsWith(ARCHIVE_EXTENSION)
}

/** Download the project; returns the file as it was named and written. */
export function downloadProject(project: SpoolmarkProject, filename: string): File {
  const bytes = packProject(project)
  const blob = new Blob([bytes as BlobPart], { type: ARCHIVE_MIME })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  const name = isProjectFileName(filename) ? filename : `${filename}${ARCHIVE_EXTENSION}`
  a.download = name
  a.click()
  // Revoking right after click() can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return new File([blob], name, { type: ARCHIVE_MIME })
}
