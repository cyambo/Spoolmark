/**
 * Rotate 90° and flip for the Edit image dialog's Crop tab. While the dialog
 * is open the turns and flips are kept as one orientation: a mirror (or not)
 * followed by a number of clockwise quarter turns, which covers all eight ways
 * a picture can face. Done redraws the sticker's image that way (as Flip H
 * and Flip V in the sidebar do), and a quarter turn swaps the sticker's W and
 * H, so the turned picture keeps its size on the model.
 *
 * The crop box is drawn over the turned picture, so each turn or flip moves
 * the box with the picture (`orientCrop`) and the part already chosen stays
 * chosen.
 */
import type { CropAspectId, CropRect } from './imageCrop'

/** `flipped`: mirrored left to right first; then `turns` quarter turns clockwise. */
export interface ImageOrient {
  turns: 0 | 1 | 2 | 3
  flipped: boolean
}

export const UPRIGHT: ImageOrient = { turns: 0, flipped: false }

/** One button press in the Crop tab. */
export type OrientStep = 'left' | 'right' | 'flipH' | 'flipV'

export function isUpright(o: ImageOrient): boolean {
  return o.turns === 0 && !o.flipped
}

const turnsOf = (n: number) => (((n % 4) + 4) % 4) as ImageOrient['turns']

/**
 * The orientation after one more step on the picture as it shows now.
 * Mirroring a turned picture left to right is the same as mirroring it first
 * and turning it the other way; flipping top to bottom is that and a half turn.
 */
export function stepOrient(o: ImageOrient, step: OrientStep): ImageOrient {
  switch (step) {
    case 'right':
      return { turns: turnsOf(o.turns + 1), flipped: o.flipped }
    case 'left':
      return { turns: turnsOf(o.turns + 3), flipped: o.flipped }
    case 'flipH':
      return { turns: turnsOf(-o.turns), flipped: !o.flipped }
    case 'flipV':
      return { turns: turnsOf(2 - o.turns), flipped: !o.flipped }
  }
}

/** True when the picture lies on its side: width and height swap. */
export function isSideways(o: ImageOrient): boolean {
  return o.turns % 2 === 1
}

/** The picture's size once turned. */
export function orientedSize(width: number, height: number, o: ImageOrient): { width: number; height: number } {
  return isSideways(o) ? { width: height, height: width } : { width, height }
}

/** Where pixel (x, y) of a `width` × `height` picture lands once turned. */
export function orientPoint(x: number, y: number, width: number, height: number, o: ImageOrient): [number, number] {
  let px = o.flipped ? width - 1 - x : x
  let py = y
  let h = height
  let w = width
  for (let i = 0; i < o.turns; i++) {
    // A quarter turn clockwise: the left column becomes the top row.
    const nx = h - 1 - py
    py = px
    px = nx
    const t = w
    w = h
    h = t
  }
  return [px, py]
}

/** RGBA pixels turned and flipped into a new array (the input is left alone). */
export function orientPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  o: ImageOrient,
): { data: Uint8ClampedArray; width: number; height: number } {
  const size = orientedSize(width, height, o)
  if (isUpright(o)) return { data: new Uint8ClampedArray(data), ...size }
  const out = new Uint8ClampedArray(data.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [nx, ny] = orientPoint(x, y, width, height, o)
      const from = (y * width + x) * 4
      const to = (ny * size.width + nx) * 4
      out[to] = data[from]!
      out[to + 1] = data[from + 1]!
      out[to + 2] = data[from + 2]!
      out[to + 3] = data[from + 3]!
    }
  }
  return { data: out, ...size }
}

/** The crop box (in fractions of the picture) after the same step, so it stays on the same part. */
export function orientCrop(c: CropRect, step: OrientStep): CropRect {
  switch (step) {
    case 'right':
      return { x: 1 - (c.y + c.h), y: c.x, w: c.h, h: c.w }
    case 'left':
      return { x: c.y, y: 1 - (c.x + c.w), w: c.h, h: c.w }
    case 'flipH':
      return { ...c, x: 1 - (c.x + c.w) }
    case 'flipV':
      return { ...c, y: 1 - (c.y + c.h) }
  }
}

/** A locked crop shape after a quarter turn: 4:3 becomes 3:4 and so on, so the box keeps its shape. */
export function turnedAspect(id: CropAspectId): CropAspectId {
  const swaps: Partial<Record<CropAspectId, CropAspectId>> = {
    '4:3': '3:4',
    '3:4': '4:3',
    '16:9': '9:16',
    '9:16': '16:9',
  }
  return swaps[id] ?? id
}
