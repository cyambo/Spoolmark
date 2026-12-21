/**
 * Drop a color, for the Edit image dialog: click a color in the preview and
 * the pixels close to it turn transparent, like Drop bg but for a background
 * of any color (a green screen, a gray card, a colored page). Done makes the
 * change on the sticker's image, as Drop bg does, so it can't be undone by a
 * slider; Undo brings the pixels back.
 *
 * `connected` drops only the area around the click (through pixels of that
 * color and ones already transparent), so the same color inside the artwork
 * stays; `everywhere` drops every pixel of that color.
 */

/** How the color picked in the preview is dropped. */
export interface DropColor {
  /** The picked color, from the image as stored (before the sliders). */
  color: [number, number, number]
  /** Where it was picked, in fractions of the (turned) picture, from the top left. */
  at: { x: number; y: number }
  /** 0 … 100: how far a color may be from the picked one and still drop. */
  tolerance: number
  area: 'connected' | 'everywhere'
}

export const DROP_TOLERANCE_MAX = 100
export const DEFAULT_DROP_TOLERANCE = 15

/** Pixels this transparent (alpha under 8) count as already gone, as Drop bg counts them. */
const CLEAR_ALPHA = 8

/**
 * The color at (fx, fy), in fractions of the image, or null where the image
 * is already transparent (nothing to pick there).
 */
export function pickColor(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  fx: number,
  fy: number,
): [number, number, number] | null {
  const x = Math.min(width - 1, Math.max(0, Math.floor(fx * width)))
  const y = Math.min(height - 1, Math.max(0, Math.floor(fy * height)))
  const o = (y * width + x) * 4
  if (data[o + 3]! < CLEAR_ALPHA) return null
  return [data[o]!, data[o + 1]!, data[o + 2]!]
}

/**
 * The largest distance (in RGB, 0 … 255 a channel) a pixel may be from the
 * picked color to drop: tolerance 100 reaches 255, about as far as from
 * white to a mid gray. 0 drops only the exact color.
 */
export function dropDistance(tolerance: number): number {
  const t = Math.min(DROP_TOLERANCE_MAX, Math.max(0, Number.isFinite(tolerance) ? tolerance : 0))
  return (t / DROP_TOLERANCE_MAX) * 255
}

/**
 * Make the pixels close to `drop.color` transparent, in place, and return how
 * many were cleared. Alpha alone changes, so the colors that stay are untouched.
 */
export function clearColor(data: Uint8ClampedArray, width: number, height: number, drop: DropColor): number {
  const [cr, cg, cb] = drop.color
  const limit = dropDistance(drop.tolerance) ** 2
  const close = (p: number) => {
    const o = p * 4
    const dr = data[o]! - cr
    const dg = data[o + 1]! - cg
    const db = data[o + 2]! - cb
    return dr * dr + dg * dg + db * db <= limit
  }
  let cleared = 0
  const clear = (p: number) => {
    if (data[p * 4 + 3]! !== 0) {
      data[p * 4 + 3] = 0
      cleared++
    }
  }
  const n = width * height
  if (drop.area === 'everywhere') {
    for (let p = 0; p < n; p++) if (data[p * 4 + 3]! >= CLEAR_ALPHA && close(p)) clear(p)
    return cleared
  }
  const sx = Math.min(width - 1, Math.max(0, Math.floor(drop.at.x * width)))
  const sy = Math.min(height - 1, Math.max(0, Math.floor(drop.at.y * height)))
  const seen = new Uint8Array(n)
  const stack: number[] = []
  // Already-transparent pixels join areas up, as with Drop bg, so a gap cut
  // by an earlier drop doesn't stop this one.
  const passable = (p: number) => data[p * 4 + 3]! < CLEAR_ALPHA || close(p)
  const visit = (p: number) => {
    if (!seen[p] && passable(p)) {
      seen[p] = 1
      stack.push(p)
    }
  }
  visit(sy * width + sx)
  while (stack.length) {
    const p = stack.pop()!
    clear(p)
    const x = p % width
    if (x > 0) visit(p - 1)
    if (x < width - 1) visit(p + 1)
    if (p >= width) visit(p - width)
    if (p < n - width) visit(p + width)
  }
  return cleared
}

/** The color as #rrggbb, for the swatch beside the tolerance. */
export function colorHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`
}
