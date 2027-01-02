/** Image helpers for sticker parity features (flip, bg drop, flatten, text, SVG). */

import { loadImage } from './color'
import { clearColor, type DropColor } from './dropColor'
import { flattenPixels } from './flattenImage'
import { cropPixelRect, type CropRect } from './imageCrop'
import { PRINT_ALPHA_MIN } from './limits'
import { isUpright, orientedSize, type ImageOrient } from './imageOrient'
import { layoutText, spacedLine, TEXT_LONG_SIDE } from './textLayout'

function canvasToPngDataUrl(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL('image/png')
}

/** Whether any pixel of this RGBA data is opaque enough to print. */
export function hasVisiblePixel(rgba: ArrayLike<number>): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i]! >= PRINT_ALPHA_MIN) return true
  return false
}

/** A sticker of this image would be invisible and print nothing, so it isn't made. */
function requireVisible(ctx: CanvasRenderingContext2D, message: string) {
  const { width, height } = ctx.canvas
  if (!hasVisiblePixel(ctx.getImageData(0, 0, width, height).data)) throw new Error(message)
}

const NOTHING_LEFT = 'That would leave nothing to print, so the image was not changed'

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
  /** A relief map may end up clear all over; a sticker's picture may not. */
  options: { mayBeBlank?: boolean } = {},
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
  if (!cropping) {
    if (edit.drop && !options.mayBeBlank) requireVisible(ctx, NOTHING_LEFT)
    return { dataUrl: canvasToPngDataUrl(canvas), fw: 1, fh: 1, cleared }
  }
  const cut = document.createElement('canvas')
  cut.width = rect.sw
  cut.height = rect.sh
  const cutCtx = cut.getContext('2d')
  if (!cutCtx) throw new Error('Canvas unavailable')
  cutCtx.drawImage(canvas, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, rect.sw, rect.sh)
  if (!options.mayBeBlank) requireVisible(cutCtx, NOTHING_LEFT)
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
  if (cleared > 0) requireVisible(ctx, NOTHING_LEFT)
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

/** Letter size (px) text is drawn at, unless that makes the image too large. */
export const TEXT_FONT_PX = 128

/** Rasterize typed text to a transparent PNG data URL for sticker placement. */
export function renderTextSticker(options: TextStickerOptions): string {
  return drawTextSticker(options).dataUrl
}

/** The letter size (px) in a text sticker's image of this size. Only one at the size limit was drawn smaller. */
export function textFontPx(options: TextStickerOptions, width: number, height: number): number {
  return Math.max(width, height) === TEXT_LONG_SIDE ? drawTextSticker(options).fontPx : TEXT_FONT_PX
}

/** {@link renderTextSticker}, with the image's size and the letter size (px) it was drawn at. */
export function drawTextSticker(options: TextStickerOptions): { dataUrl: string; height: number; fontPx: number } {
  const text = options.text.trim()
  if (!text) throw new Error('Enter some text')
  const color = options.color ?? DEFAULT_TEXT_COLOR
  const bold = options.bold ?? true
  const fontFamily = options.fontFamily ?? DEFAULT_TEXT_FONT
  const fontSize = TEXT_FONT_PX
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
  ctx.scale(layout.scale, layout.scale)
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
  return { dataUrl: canvasToPngDataUrl(canvas), height: canvas.height, fontPx: fontSize * layout.scale }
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
  return tag.replace(/^<[\w:-]+/, (open) => `${open} ${name}="${value}"`)
}

/** The root element's opening tag. Its values may hold a ">", and a comment before it may hold an old tag. */
function rootTag(svgText: string): { tag: string; index: number } | null {
  for (const m of svgText.matchAll(/<!--[^]*?-->|<(?:[\w-]+:)?svg(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    if (!m[0].startsWith('<!--')) return { tag: m[0], index: m.index }
  }
  return null
}

/**
 * An SVG copied out of a web page can lack the namespaces a page doesn't need
 * and a file does: without them it isn't drawn at all.
 */
export function withSvgNamespaces(svgText: string): string {
  const root = rootTag(svgText)
  if (!root || !/^<svg/i.test(root.tag)) return svgText
  let { tag } = root
  if (getAttr(tag, 'xmlns') == null) tag = setAttr(tag, 'xmlns', 'http://www.w3.org/2000/svg')
  if (/\sxlink:/.test(svgText) && getAttr(tag, 'xmlns:xlink') == null) {
    tag = setAttr(tag, 'xmlns:xlink', 'http://www.w3.org/1999/xlink')
  }
  return svgText.slice(0, root.index) + tag + svgText.slice(root.index + root.tag.length)
}

/** The SVG showing this part of its drawing, whatever its root says. */
export function withSvgViewBox(svgText: string, x: number, y: number, width: number, height: number): string {
  const root = rootTag(svgText)
  if (!root) return svgText
  let { tag } = root
  // A percentage, or a size in a style, would win over the box or squash it.
  tag = setAttr(tag, 'style', 'overflow:hidden')
  tag = setAttr(setAttr(tag, 'width', String(width)), 'height', String(height))
  tag = setAttr(tag, 'viewBox', `${x} ${y} ${width} ${height}`)
  return svgText.slice(0, root.index) + tag + svgText.slice(root.index + root.tag.length)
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
  const root = rootTag(svgText)
  if (!root) return null
  let { tag } = root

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
  const svg = svgText.slice(0, root.index) + tag + svgText.slice(root.index + root.tag.length)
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

const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

/** Largest drawing (units) looked for in an SVG that doesn't say its size. */
const SVG_LARGEST = 16384
const SVG_LOOK_PX = 1024

/**
 * The part of an SVG with no stated size that is drawn on: a browser would
 * show its first 300 × 150 units and cut the rest off. It is looked at from
 * further and further off until nothing is cut. It is only ever drawn as an
 * image, never put in the page, where it could run scripts or load files.
 * Null when it is empty, or fills whatever it is given (a 100% background).
 */
async function drawnPart(svgText: string): Promise<{ x: number; y: number; width: number; height: number } | null> {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SVG_LOOK_PX
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  const look = async (x: number, y: number, size: number) => {
    const img = await loadImage(svgUrl(withSvgViewBox(svgText, x, y, size, size)))
    ctx.clearRect(0, 0, SVG_LOOK_PX, SVG_LOOK_PX)
    ctx.drawImage(img, 0, 0, SVG_LOOK_PX, SVG_LOOK_PX)
    return inkBounds(ctx.getImageData(0, 0, SVG_LOOK_PX, SVG_LOOK_PX).data, SVG_LOOK_PX, SVG_LOOK_PX)
  }
  for (let size = 512; size <= SVG_LARGEST; size *= 2) {
    const ink = await look(0, 0, size)
    if (!ink || ink.right > SVG_LOOK_PX - 2 || ink.bottom > SVG_LOOK_PX - 2) continue
    const unit = size / SVG_LOOK_PX
    // Look again from close by, so a small drawing in it is cut out exactly.
    const [x0, y0] = [Math.max(0, ink.left - 1) * unit, Math.max(0, ink.top - 1) * unit]
    const near = (Math.max(ink.right - ink.left, ink.bottom - ink.top) + 3) * unit
    const close = await look(x0, y0, near)
    if (!close) return null
    const fine = near / SVG_LOOK_PX
    return {
      x: x0 + close.left * fine,
      y: y0 + close.top * fine,
      width: (close.right - close.left) * fine,
      height: (close.bottom - close.top) * fine,
    }
  }
  return null
}

/** The rectangle of RGBA pixels that aren't clear (right and bottom are one past it), or null. */
export function inkBounds(data: ArrayLike<number>, width: number, height: number) {
  let [left, top, right, bottom] = [width, height, 0, 0]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!data[(y * width + x) * 4 + 3]) continue
      if (x < left) left = x
      if (x >= right) right = x + 1
      if (y < top) top = y
      bottom = y + 1
    }
  }
  return right > left ? { left, top, right, bottom } : null
}

/**
 * Convert SVG file text (or data URL) into a PNG data URL. The SVG is drawn
 * with its longest side at {@link SVG_RASTER_LONG_SIDE} px, so small stated
 * sizes (icons at 24×24) still give a sharp sticker.
 */
export async function svgToPngDataUrl(svgTextOrDataUrl: string): Promise<string> {
  const isUrl = svgTextOrDataUrl.startsWith('data:')
  const read = isUrl ? decodeSvgDataUrl(svgTextOrDataUrl) : svgTextOrDataUrl
  const text = read == null ? null : withSvgNamespaces(read)
  let resized = text != null ? resizeSvgForRaster(text) : null
  if (text != null && !resized) {
    const part = await drawnPart(text)
    if (part) resized = resizeSvgForRaster(withSvgViewBox(text, part.x, part.y, part.width, part.height))
  }
  const img = await loadImage(resized ? svgUrl(resized.svg) : text != null ? svgUrl(text) : svgTextOrDataUrl)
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
  const dataUrl = await readStickerImage(file)
  const img = await loadImage(dataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth || img.width
  canvas.height = img.naturalHeight || img.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(img, 0, 0)
  requireVisible(ctx, `${file.name} is blank: there is nothing to print`)
  return dataUrl
}

async function readStickerImage(file: File): Promise<string> {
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
