/** Image helpers for sticker parity features (flip, bg drop, text, SVG). */

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Failed to load image'))
    img.src = src
  })
}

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
 * Drop near-white (or near-corner) background to transparency.
 * Matches Filafy / Layerpaint "drop background" for logos on white.
 */
export async function dropLightBackground(
  src: string,
  options: { threshold?: number } = {},
): Promise<string> {
  const threshold = options.threshold ?? 240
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
  const d = imageData.data
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i]!
    const g = d[i + 1]!
    const b = d[i + 2]!
    const a = d[i + 3]!
    if (a < 8) continue
    if (r >= threshold && g >= threshold && b >= threshold) {
      d[i + 3] = 0
    }
  }
  ctx.putImageData(imageData, 0, 0)
  return canvasToPngDataUrl(canvas)
}

export interface TextStickerOptions {
  text: string
  color?: string
  bold?: boolean
  fontFamily?: string
  /** Padding around glyphs in CSS px before export. */
  padding?: number
}

/** Rasterize typed text to a transparent PNG data URL for sticker placement. */
export function renderTextSticker(options: TextStickerOptions): string {
  const text = options.text.trim()
  if (!text) throw new Error('Enter some text')
  const color = options.color ?? '#1A1A1A'
  const bold = options.bold ?? true
  const fontFamily = options.fontFamily ?? 'IBM Plex Sans, system-ui, sans-serif'
  const padding = options.padding ?? 24
  const fontSize = 128

  const measure = document.createElement('canvas')
  const mctx = measure.getContext('2d')
  if (!mctx) throw new Error('Canvas unavailable')
  mctx.font = `${bold ? '700' : '400'} ${fontSize}px ${fontFamily}`
  const lines = text.split(/\n/).map((l) => l.trimEnd())
  const lineHeight = fontSize * 1.2
  let maxW = 0
  for (const line of lines) {
    maxW = Math.max(maxW, mctx.measureText(line || ' ').width)
  }
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(maxW + padding * 2)
  canvas.height = Math.ceil(lines.length * lineHeight + padding * 2)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.font = `${bold ? '700' : '400'} ${fontSize}px ${fontFamily}`
  ctx.fillStyle = color
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'
  lines.forEach((line, i) => {
    ctx.fillText(line, padding, padding + i * lineHeight)
  })
  return canvasToPngDataUrl(canvas)
}

/** Convert SVG file text (or data URL) into a PNG data URL. */
export async function svgToPngDataUrl(svgTextOrDataUrl: string): Promise<string> {
  let dataUrl = svgTextOrDataUrl
  if (!dataUrl.startsWith('data:')) {
    dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgTextOrDataUrl)}`
  }
  const img = await loadImage(dataUrl)
  const w = Math.max(1, img.naturalWidth || img.width || 512)
  const h = Math.max(1, img.naturalHeight || img.height || 512)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(img, 0, 0, w, h)
  return canvasToPngDataUrl(canvas)
}

/** Read an image File into a PNG/JPEG data URL; SVG is rasterized. */
export async function fileToStickerDataUrl(file: File): Promise<string> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.svg') || file.type === 'image/svg+xml') {
    const text = await file.text()
    return svgToPngDataUrl(text)
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Could not read image'))
    }
    reader.onerror = () => reject(new Error('Could not read image'))
    reader.readAsDataURL(file)
  })
}
