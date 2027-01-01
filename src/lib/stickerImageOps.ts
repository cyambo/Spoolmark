/** Image helpers for sticker parity features (flip, bg drop, flatten, text, SVG). */

import { loadImage } from './color'
import { clearColor, type DropColor } from './dropColor'
import { flattenPixels } from './flattenImage'
import { cropPixelRect, type CropRect } from './imageCrop'
import { isUpright, orientedSize, type ImageOrient } from './imageOrient'
import { layoutText, spacedLine } from './textLayout'

function canvasToPngDataUrl(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL('image/png')
}

/** Flip a data-URL image horizontally and/or vertically. */
export async function flipImageDataUrl(
  src: string,
  axes: { horizontal?: boolean; vertical?: boolean },
): Promise<string> {
  const img = await loadImage(src)
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth || img.width
  canvas.height = img.naturalHeight || img.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  const sx = axes.horizontal ? -1 : 1
  const sy = axes.vertical ? -1 : 1
  ctx.translate(axes.horizontal ? canvas.width : 0, axes.vertical ? canvas.height : 0)
  ctx.scale(sx, sy)
  ctx.drawImage(img, 0, 0)
  return canvasToPngDataUrl(canvas)
}

/**
 * Cut a data-URL image to a rectangle of whole pixels (see cropPixelRect).
 * The result is a PNG, as after Flip, so transparency is kept.
 */
export async function cropImageDataUrl(
  src: string,
  rect: { sx: number; sy: number; sw: number; sh: number },
): Promise<string> {
  const img = await loadImage(src)
  const canvas = document.createElement('canvas')
  canvas.width = rect.sw
  canvas.height = rect.sh
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(img, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, rect.sw, rect.sh)
  return canvasToPngDataUrl(canvas)
}

/**
 * The Edit image dialog's changes to the image itself, in the order the
 * dialog shows them: turned and flipped (`orient`), the picked color dropped
 * (`drop`, picked on the turned picture), then cut to the crop (drawn over
 * the turned picture too). Null when none of them changes anything. `fw` and
 * `fh` are the fractions of the turned picture's width and height the crop
 * keeps, for the sticker's new W and H.
 */
export async function editImageDataUrl(
  src: string,
  edit: { orient: ImageOrient; drop: DropColor | null; crop: CropRect },
): Promise<{ dataUrl: string; fw: number; fh: number; cleared: number } | null> {
  const img = await loadImage(src)
  const w = img.naturalWidth || img.width
  const h = img.naturalHeight || img.height
  const size = orientedSize(w, h, edit.orient)
  const rect = cropPixelRect(edit.crop, size.width, size.height)
  const cropping = rect.sw < size.width || rect.sh < size.height
  if (isUpright(edit.orient) && !edit.drop && !cropping) return null
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  // Mirrored first, then turned clockwise about the center, as orientPixels does.
  ctx.translate(size.width / 2, size.height / 2)
  ctx.rotate((edit.orient.turns * Math.PI) / 2)
  ctx.scale(edit.orient.flipped ? -1 : 1, 1)
  ctx.drawImage(img, -w / 2, -h / 2)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  let cleared = 0
  if (edit.drop) {
    const data = ctx.getImageData(0, 0, size.width, size.height)
    cleared = clearColor(data.data, size.width, size.height, edit.drop)
    ctx.putImageData(data, 0, 0)
  }
  if (!cropping) return { dataUrl: canvasToPngDataUrl(canvas), fw: 1, fh: 1, cleared }
  const cut = document.createElement('canvas')
  cut.width = rect.sw
  cut.height = rect.sh
  const cutCtx = cut.getContext('2d')
  if (!cutCtx) throw new Error('Canvas unavailable')
  cutCtx.drawImage(canvas, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, rect.sw, rect.sh)
  return { dataUrl: canvasToPngDataUrl(cut), fw: rect.sw / size.width, fh: rect.sh / size.height, cleared }
}

/**
 * Clear the light background of RGBA pixels in place: near-white pixels
 * (every channel ≥ `threshold`) connected to the image's edges, through other
 * near-white or already transparent pixels. White inside the artwork (eyes,
 * highlights, white text in a logo) is not connected to the edges and stays.
 * Returns how many pixels it cleared.
 */
export function clearEdgeBackground(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  threshold = 240,
): number {
  const n = width * height
  const light = (p: number) => {
    const o = p * 4
    return data[o + 3]! < 8 || (data[o]! >= threshold && data[o + 1]! >= threshold && data[o + 2]! >= threshold)
  }
  const seen = new Uint8Array(n)
  const stack: number[] = []
  const seed = (p: number) => {
    if (!seen[p] && light(p)) {
      seen[p] = 1
      stack.push(p)
    }
  }
  for (let x = 0; x < width; x++) {
    seed(x)
    seed((height - 1) * width + x)
  }
  for (let y = 0; y < height; y++) {
    seed(y * width)
    seed(y * width + width - 1)
  }
  let cleared = 0
  while (stack.length) {
    const p = stack.pop()!
    if (data[p * 4 + 3]! !== 0) {
      data[p * 4 + 3] = 0
      cleared++
    }
    const x = p % width
    if (x > 0) seed(p - 1)
    if (x < width - 1) seed(p + 1)
    if (p >= width) seed(p - width)
    if (p < n - width) seed(p + width)
  }
  return cleared
}

/** Clear every near-white pixel, wherever it is (enclosed ones too, like the inside of an O). */
export function clearAllLight(data: Uint8ClampedArray, threshold = 240): number {
  let cleared = 0
  for (let o = 0; o < data.length; o += 4) {
    if (data[o + 3]! < 8) continue
    if (data[o]! >= threshold && data[o + 1]! >= threshold && data[o + 2]! >= threshold) {
      data[o + 3] = 0
      cleared++
    }
  }
  return cleared
}

/**
 * Make light pixels transparent: `edges` (default) only the background
 * connected to the image's edges (see clearEdgeBackground), `all` every
 * near-white pixel (see clearAllLight).
 */
export async function dropLightBackground(
  src: string,
  options: { threshold?: number; mode?: 'edges' | 'all' } = {},
): Promise<{ dataUrl: string; cleared: number }> {
  const img = await loadImage(src)
  const w = img.naturalWidth || img.width
  const h = img.naturalHeight || img.height
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(img, 0, 0)
  const imageData = ctx.getImageData(0, 0, w, h)
  const cleared =
    options.mode === 'all'
      ? clearAllLight(imageData.data, options.threshold)
      : clearEdgeBackground(imageData.data, w, h, options.threshold)
  ctx.putImageData(imageData, 0, 0)
  return { dataUrl: canvasToPngDataUrl(canvas), cleared }
}

/**
 * Flat colors with hard edges (see flattenPixels): every pixel fully clear
 * or opaque in one of the image's main colors, so anti-aliased edges don't
 * print as a third color or a see-through fringe.
 */
export async function flattenImageColors(src: string): Promise<string> {
  const img = await loadImage(src)
  const w = img.naturalWidth || img.width
  const h = img.naturalHeight || img.height
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(img, 0, 0)
  const imageData = ctx.getImageData(0, 0, w, h)
  flattenPixels(imageData.data)
  ctx.putImageData(imageData, 0, 0)
  return canvasToPngDataUrl(canvas)
}

export interface TextStickerOptions {
  text: string
  color?: string
  bold?: boolean
  fontFamily?: string
  align?: 'center' | 'right'
  /** Extra space between letters, in percent of the font size. */
  letterSpacing?: number
  /** A line round the letters, `width` in percent of the font size. */
  outline?: { color: string; width: number }
  /** Padding around glyphs in CSS px before export. */
  padding?: number
}

export const DEFAULT_TEXT_COLOR = '#1A1A1A'
const DEFAULT_TEXT_FONT = '"Sora Variable", system-ui, sans-serif'

/**
 * Make sure the text sticker's font is loaded before it is drawn. A canvas
 * never waits for web fonts: before the first use of a weight it silently
 * draws with a fallback font.
 */
export async function ensureTextStickerFont(options: Pick<TextStickerOptions, 'bold' | 'fontFamily'>) {
  if (typeof document === 'undefined' || !document.fonts?.load) return
  const weight = (options.bold ?? true) ? '700' : '400'
  try {
    await document.fonts.load(`${weight} 128px ${options.fontFamily ?? DEFAULT_TEXT_FONT}`)
  } catch {
    // Draw with whatever is available.
  }
}

/** A small solid square of `color`, to run through the same matching as a sticker. */
export function colorSwatchDataUrl(color: string): string {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 8
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 8, 8)
  return canvasToPngDataUrl(canvas)
}

/** Rasterize typed text to a transparent PNG data URL for sticker placement. */
export function renderTextSticker(options: TextStickerOptions): string {
  const text = options.text.trim()
  if (!text) throw new Error('Enter some text')
  const color = options.color ?? DEFAULT_TEXT_COLOR
  const bold = options.bold ?? true
  const fontFamily = options.fontFamily ?? DEFAULT_TEXT_FONT
  const fontSize = 128
  const strokePx = options.outline ? (fontSize * options.outline.width) / 100 : 0
  const padding = (options.padding ?? 24) + strokePx
  const spacing = (fontSize * (options.letterSpacing ?? 0)) / 100

  const font = `${bold ? '700' : '400'} ${fontSize}px ${fontFamily}`
  const measure = document.createElement('canvas')
  const mctx = measure.getContext('2d')
  if (!mctx) throw new Error('Canvas unavailable')
  mctx.font = font
  mctx.textBaseline = 'top'
  mctx.textAlign = 'left'
  const lines = text.split(/\n/).map((l) => l.trimEnd())
  const lineHeight = fontSize * 1.2
  // Spaced letters are drawn one by one (not every browser's canvas can space
  // them), split into what reads as one letter so accents and emoji stay whole.
  const segmenter = spacing ? new Intl.Segmenter() : null
  const runs = lines.map((line) => {
    if (!segmenter || !line) return { parts: [line], starts: [0], metrics: mctx.measureText(line || ' ') }
    const parts = Array.from(segmenter.segment(line), (s) => s.segment)
    return { parts, ...spacedLine(parts.map((p) => mctx.measureText(p)), spacing) }
  })
  const layout = layoutText(
    runs.map((r) => r.metrics),
    lineHeight,
    padding,
    options.align,
  )
  const canvas = document.createElement('canvas')
  canvas.width = layout.width
  canvas.height = layout.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.font = font
  ctx.fillStyle = color
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'
  const draw = (paint: (part: string, x: number, y: number) => void) =>
    runs.forEach((run, i) => {
      run.parts.forEach((part, k) => {
        paint(part, layout.x + layout.offsets[i]! + run.starts[k]!, layout.y + i * lineHeight)
      })
    })
  if (options.outline) {
    ctx.strokeStyle = options.outline.color
    // Half the stroke is under the letters, which are filled over it.
    ctx.lineWidth = strokePx * 2
    ctx.lineJoin = 'round'
    draw((part, x, y) => ctx.strokeText(part, x, y))
  }
  draw((part, x, y) => ctx.fillText(part, x, y))
  return canvasToPngDataUrl(canvas)
}

/** Longest side (px) SVG stickers are rasterized at, whatever size the file states. */
export const SVG_RASTER_LONG_SIDE = 2048

const CSS_UNIT_PX: Record<string, number> = {
  '': 1,
  px: 1,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
}

/** An absolute SVG length in px, or null for missing / relative (%, em) values. */
function parseSvgLength(value: string | null): number | null {
  if (value == null) return null
  const m = /^\s*([+]?\d*\.?\d+(?:e[+-]?\d+)?)\s*([a-z]*)\s*$/i.exec(value)
  if (!m) return null
  const factor = CSS_UNIT_PX[m[2].toLowerCase()]
  const n = Number(m[1]) * (factor ?? NaN)
  return Number.isFinite(n) && n > 0 ? n : null
}

function getAttr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*(["'])([^]*?)\\1`, 'i').exec(tag)
  return m ? m[2] : null
}

function setAttr(tag: string, name: string, value: string): string {
  const re = new RegExp(`(\\s${name}\\s*=\\s*)(["'])[^]*?\\2`, 'i')
  if (re.test(tag)) return tag.replace(re, `$1"${value}"`)
  return tag.replace(/^<svg\b/i, `<svg ${name}="${value}"`)
}

/**
 * Rewrite an SVG's root size so it renders with its longest side at
 * `longSide` px while keeping its aspect ratio. A viewBox is added from the
 * stated width/height when missing, so the drawing scales instead of being
 * cropped. Returns null when the SVG has neither a viewBox nor an absolute
 * width and height: its drawing size is then unknown.
 */
export function resizeSvgForRaster(
  svgText: string,
  longSide = SVG_RASTER_LONG_SIDE,
): { svg: string; width: number; height: number } | null {
  const open = /<svg\b[^>]*>/i.exec(svgText)
  if (!open) return null
  let tag = open[0]

  const vb = getAttr(tag, 'viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number)
  const vbValid =
    vb != null && vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0
  const w = parseSvgLength(getAttr(tag, 'width'))
  const h = parseSvgLength(getAttr(tag, 'height'))

  let aspect: number
  if (vbValid) {
    aspect = w != null && h != null ? w / h : vb[2] / vb[3]
  } else if (w != null && h != null) {
    aspect = w / h
    tag = setAttr(tag, 'viewBox', `0 0 ${w} ${h}`)
  } else {
    return null
  }

  const width = Math.max(1, Math.round(aspect >= 1 ? longSide : longSide * aspect))
  const height = Math.max(1, Math.round(aspect >= 1 ? longSide / aspect : longSide))
  tag = setAttr(setAttr(tag, 'width', String(width)), 'height', String(height))
  const svg = svgText.slice(0, open.index) + tag + svgText.slice(open.index + open[0].length)
  return { svg, width, height }
}

function decodeSvgDataUrl(dataUrl: string): string | null {
  const comma = dataUrl.indexOf(',')
  if (comma < 0 || !/^data:image\/svg\+xml/i.test(dataUrl)) return null
  const meta = dataUrl.slice(0, comma)
  const body = dataUrl.slice(comma + 1)
  try {
    if (/;base64$/i.test(meta)) {
      const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
      return new TextDecoder().decode(bytes)
    }
    return decodeURIComponent(body)
  } catch {
    return null
  }
}

/**
 * Convert SVG file text (or data URL) into a PNG data URL. The SVG is drawn
 * with its longest side at {@link SVG_RASTER_LONG_SIDE} px, so small stated
 * sizes (icons at 24×24) still give a sharp sticker.
 */
export async function svgToPngDataUrl(svgTextOrDataUrl: string): Promise<string> {
  const text = svgTextOrDataUrl.startsWith('data:')
    ? decodeSvgDataUrl(svgTextOrDataUrl)
    : svgTextOrDataUrl
  const resized = text != null ? resizeSvgForRaster(text) : null
  const dataUrl = resized
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(resized.svg)}`
    : svgTextOrDataUrl.startsWith('data:')
      ? svgTextOrDataUrl
      : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgTextOrDataUrl)}`
  const img = await loadImage(dataUrl)
  const w = resized?.width ?? Math.max(1, img.naturalWidth || img.width || 512)
  const h = resized?.height ?? Math.max(1, img.naturalHeight || img.height || 512)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(img, 0, 0, w, h)
  return canvasToPngDataUrl(canvas)
}

/**
 * Longest side (px) raster stickers are kept at. Every edit, preview and
 * export walks the image's pixels on the main thread, and a sticker never
 * prints more than a few hundred cells across, so a 12 MP photo only costs
 * time and memory.
 */
export const RASTER_LONG_SIDE = 2048

/** Size an image is scaled to so its longest side is at most `longSide`, or null if it fits. */
export function downscaledSize(
  width: number,
  height: number,
  longSide = RASTER_LONG_SIDE,
): { width: number; height: number } | null {
  const long = Math.max(width, height)
  if (!(long > longSide) || !(width > 0) || !(height > 0)) return null
  const k = longSide / long
  return {
    width: Math.max(1, Math.round(width * k)),
    height: Math.max(1, Math.round(height * k)),
  }
}

/** Scale a raster data URL down to {@link RASTER_LONG_SIDE} when it is larger. */
async function limitRasterSize(dataUrl: string): Promise<string> {
  const img = await loadImage(dataUrl)
  const size = downscaledSize(img.naturalWidth || img.width, img.naturalHeight || img.height)
  if (!size) return dataUrl
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return dataUrl
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, size.width, size.height)
  return canvasToPngDataUrl(canvas)
}

/** Read an image File into a PNG/JPEG data URL; SVG is rasterized, huge rasters scaled down. */
export async function fileToStickerDataUrl(file: File): Promise<string> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.svg') || file.type === 'image/svg+xml') {
    const text = await file.text()
    return svgToPngDataUrl(text)
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Could not read image'))
    }
    reader.onerror = () => reject(new Error('Could not read image'))
    reader.readAsDataURL(file)
  })
  return limitRasterSize(dataUrl)
}
