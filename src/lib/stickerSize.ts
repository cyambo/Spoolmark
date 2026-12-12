/** Sticker size and rotation rules shared by the editor controls. */

export const SIZE_MIN = 2
/** Sticker edge limits in model millimetres. */
export const SIZE_MAX = 240

/** Slider/typed edge length: half-millimetre steps inside the limits. */
export function clampSize(n: number): number {
  const v = Number.isFinite(n) ? n : SIZE_MIN
  const snapped = Math.round(v * 2) / 2
  return Math.min(SIZE_MAX, Math.max(SIZE_MIN, snapped))
}

/** Edge derived from the other one under a locked aspect: kept precise, not snapped. */
function derivedSize(n: number): number {
  return Math.min(SIZE_MAX, Math.max(SIZE_MIN, Math.round(n * 100) / 100))
}

/**
 * Width/height when one edge moves with the aspect locked. The moving edge is
 * held to the range where the other edge also fits, so hitting a limit stops
 * the resize instead of squashing the sticker to a new shape.
 */
export function linkedSize(
  next: number,
  width: number,
  height: number,
  axis: 'width' | 'height',
): { width: number; height: number } {
  const ratio = width / Math.max(height, 0.001)
  if (axis === 'width') {
    const lo = Math.max(SIZE_MIN, SIZE_MIN * ratio)
    const hi = Math.min(SIZE_MAX, SIZE_MAX * ratio)
    const w = Math.min(hi, Math.max(lo, clampSize(next)))
    return { width: w, height: derivedSize(w / ratio) }
  }
  const lo = Math.max(SIZE_MIN, SIZE_MIN / ratio)
  const hi = Math.min(SIZE_MAX, SIZE_MAX / ratio)
  const h = Math.min(hi, Math.max(lo, clampSize(next)))
  return { width: derivedSize(h * ratio), height: h }
}

/**
 * Typed size text → edge length, or null while the text is not yet a usable
 * value (empty, partial like "1" on the way to "15", or out of range).
 */
export function parseSizeInput(text: string): number | null {
  const t = text.trim().replace(',', '.')
  if (t === '') return null
  const v = Number(t)
  if (!Number.isFinite(v) || v < SIZE_MIN || v > SIZE_MAX) return null
  return v
}

/** Angle in radians wrapped to (−π, π]. */
export function wrapRotation(rad: number): number {
  if (!Number.isFinite(rad)) return 0
  const tau = Math.PI * 2
  let r = ((rad % tau) + tau) % tau
  if (r > Math.PI) r -= tau
  return Math.abs(r) < 1e-12 ? 0 : r
}
