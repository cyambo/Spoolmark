/**
 * Repeating patterns: drawn at the sticker's size in millimetres, so a bigger
 * sticker shows more repeats, not bigger ones. Pure, one flat color per pixel.
 */
import type { PatternKind, StickerPattern } from '../types'

export const PATTERN_KINDS: { kind: PatternKind; label: string }[] = [
  { kind: 'stripes', label: 'Stripes' },
  { kind: 'checker', label: 'Checks' },
  { kind: 'dots', label: 'Dots' },
  { kind: 'hexagons', label: 'Hexagons' },
  { kind: 'carbon', label: 'Carbon weave' },
  { kind: 'knurl', label: 'Knurl' },
  { kind: 'wood', label: 'Wood grain' },
  { kind: 'image', label: 'My image' },
]

export const PATTERN_TILE_MIN_MM = 1
export const PATTERN_TILE_MAX_MM = 100

export const DEFAULT_PATTERN: StickerPattern = {
  kind: 'stripes',
  tileMm: 4,
  angle: 45,
  color: '#000000',
  background: null,
}

/** Longest side of the drawn picture, and its finest scale. */
const MAX_PIXELS = 1024
const MAX_PIXELS_PER_MM = 24

/** A decoded picture to repeat, for the `image` kind. */
export interface TilePixels {
  data: Uint8ClampedArray
  width: number
  height: number
}

const frac = (v: number) => v - Math.floor(v)

/** Whether the pattern's mark covers this point, in repeats (x right, y down). */
function marked(kind: Exclude<PatternKind, 'image'>, x: number, y: number): boolean {
  switch (kind) {
    case 'stripes':
      return frac(x) < 0.5
    case 'checker':
      return (frac(x) < 0.5) !== (frac(y) < 0.5)
    case 'dots':
      return Math.hypot(frac(x) - 0.5, frac(y) - 0.5) < 0.3
    case 'hexagons': {
      // The outlines of a honeycomb one repeat wide per cell.
      const h = Math.sqrt(3)
      let best = { dx: 0, dy: 0, d: Infinity }
      for (const [ox, oy] of [[0, 0], [0.5, h / 2]] as const) {
        const dx = x - ox - Math.round(x - ox)
        const dy = y - oy - h * Math.round((y - oy) / h)
        const d = dx * dx + dy * dy
        if (d < best.d) best = { dx, dy, d }
      }
      const ax = Math.abs(best.dx)
      const ay = Math.abs(best.dy)
      return Math.max(ax, ax / 2 + (ay * h) / 2) > 0.4
    }
    case 'carbon': {
      // A 2 × 2 weave: each half-repeat square carries threads one way or the other.
      const across = (Math.floor(x * 2) + Math.floor(y * 2)) % 2 === 0
      return frac((across ? y : x) * 8) < 0.5
    }
    case 'knurl':
      return frac(x + y) < 0.2 || frac(x - y) < 0.2
    case 'wood':
      return frac(y * 3 + 0.35 * Math.sin(x * 2 * Math.PI * 0.5) + 0.15 * Math.sin((x + y) * 2 * Math.PI)) < 0.28
  }
}

function rgb(hex: string): [number, number, number] {
  const full = hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex
  return [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number]
}

/** The pattern's pixels for a sticker `widthMm` × `heightMm`, top row first. */
export function patternPixels(
  pattern: StickerPattern,
  widthMm: number,
  heightMm: number,
  tile?: TilePixels,
): TilePixels {
  const scale = Math.min(MAX_PIXELS_PER_MM, MAX_PIXELS / Math.max(widthMm, heightMm, 1e-6))
  const width = Math.max(1, Math.round(widthMm * scale))
  const height = Math.max(1, Math.round(heightMm * scale))
  const data = new Uint8ClampedArray(width * height * 4)
  const fg = rgb(pattern.color)
  const bg = pattern.background ? rgb(pattern.background) : null
  const a = (pattern.angle * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  const tileMm = Math.max(PATTERN_TILE_MIN_MM, pattern.tileMm)
  // A repeat of a picture keeps the picture's shape: `tileMm` is its width.
  const aspect = pattern.kind === 'image' && tile ? tile.height / tile.width : 1
  for (let py = 0; py < height; py++) {
    // From the sticker's middle, so resizing grows the pattern evenly all round.
    const my = (py + 0.5) / scale - heightMm / 2
    for (let px = 0; px < width; px++) {
      const mx = (px + 0.5) / scale - widthMm / 2
      const x = (mx * cos - my * sin) / tileMm
      const y = (mx * sin + my * cos) / tileMm
      const at = (py * width + px) * 4
      if (pattern.kind === 'image') {
        if (!tile) continue
        const tx = Math.min(tile.width - 1, Math.floor(frac(x + 0.5) * tile.width))
        const ty = Math.min(tile.height - 1, Math.floor(frac(y / aspect + 0.5) * tile.height))
        const from = (ty * tile.width + tx) * 4
        const alpha = tile.data[from + 3]! / 255
        for (let c = 0; c < 3; c++) {
          data[at + c] = bg ? tile.data[from + c]! * alpha + bg[c]! * (1 - alpha) : tile.data[from + c]!
        }
        data[at + 3] = bg ? 255 : tile.data[from + 3]!
        continue
      }
      const color = marked(pattern.kind, x, y) ? fg : bg
      if (!color) continue
      data.set(color, at)
      data[at + 3] = 255
    }
  }
  return { data, width, height }
}
