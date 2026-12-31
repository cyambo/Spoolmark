/**
 * Font files saved in the project, so text stickers can be redrawn and new
 * ones made with them after the project is reopened. A sticker names one by
 * `fontSource: 'upload'` and the font's name, so a version of Spoolmark without
 * project fonts still opens its text.
 */

import type { ProjectFont, Sticker } from '../types'
import { cleanFontFamily } from './textFonts'

const FONT_MIME: Record<string, string> = {
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2',
}

/** By extension: browsers often give a font file no MIME type. */
export function fontMimeType(fileName: string): string {
  return FONT_MIME[fileName.split('.').pop()?.toLowerCase() ?? ''] ?? 'font/ttf'
}

/** The name a font file is listed under: its file name without the extension. */
export function fontBaseName(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/["'\\;{}<>]/g, '').replace(/\s+/g, ' ').trim()
  return base.slice(0, 60).trim() || 'Font'
}

/**
 * The list with this file added. The same file again is not added twice; a
 * different one of the same name gets a number.
 */
export function withProjectFont(
  fonts: ProjectFont[],
  fileName: string,
  dataUrl: string,
): { fonts: ProjectFont[]; name: string } {
  const same = fonts.find((f) => f.dataUrl === dataUrl)
  if (same) return { fonts, name: same.name }
  const base = fontBaseName(fileName)
  let name = base
  for (let n = 2; fonts.some((f) => f.name === name); n++) name = `${base} ${n}`
  return { fonts: [...fonts, { name, dataUrl }], name }
}

/**
 * Text stickers drawn with this font file before it was saved to the project
 * name the upload ("Name (uploaded 2)"): point them at the saved font.
 */
export function adoptProjectFont(stickers: Sticker[], fileName: string, name: string): Sticker[] {
  const base = fontBaseName(fileName)
  let changed = false
  const next = stickers.map((s) => {
    const used = s.text?.fontSource === 'upload' ? s.text.fontName : null
    if (!used || used.replace(/ \(uploaded \d+\)$/, '') !== base || used === base) return s
    changed = true
    return { ...s, text: { ...s.text!, fontName: name } }
  })
  return changed ? next : stickers
}

/** Fonts from a project file: entries without a usable name or file are dropped. */
export function sanitizeProjectFonts(raw: unknown): ProjectFont[] {
  if (!Array.isArray(raw)) return []
  const out: ProjectFont[] = []
  for (const f of raw as unknown[]) {
    if (!f || typeof f !== 'object') continue
    const { name, fontDataUrl } = f as { name?: unknown; fontDataUrl?: unknown }
    const clean = typeof name === 'string' ? cleanFontFamily(name) : null
    if (!clean || out.some((o) => o.name === clean)) continue
    if (typeof fontDataUrl !== 'string' || !fontDataUrl.startsWith('data:')) continue
    out.push({ name: clean, dataUrl: fontDataUrl })
  }
  return out
}

const registered = new Map<string, Promise<string>>()
let count = 0

/**
 * Register a project font with the browser and resolve with the family name to
 * draw it with. The family is its own, so two projects' fonts of one name (or
 * an installed font) never shadow each other.
 */
export function loadProjectFont(font: ProjectFont): Promise<string> {
  let load = registered.get(font.dataUrl)
  if (load) return load
  const family = `${font.name} (project ${++count})`
  load = (async () => {
    const binary = atob(font.dataUrl.slice(font.dataUrl.indexOf(',') + 1))
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
    const face = new FontFace(family, bytes)
    try {
      await face.load()
    } catch {
      throw new Error(`“${font.name}” isn't a font file this browser can read`)
    }
    document.fonts.add(face)
    return family
  })()
  registered.set(font.dataUrl, load)
  load.catch(() => registered.delete(font.dataUrl))
  return load
}
