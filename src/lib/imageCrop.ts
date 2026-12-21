/**
 * Crop for the Edit image dialog. While the dialog is open the crop is a
 * rectangle over the image in fractions of its width and height (0…1, from
 * the top left), so it doesn't depend on the preview's size. Done cuts the
 * sticker's image to it (as Flip and Flatten change the image), and the
 * sticker's W and H shrink by the same fractions, so what is left of the
 * image keeps its size on the model.
 */
import { SIZE_MAX, SIZE_MIN } from './stickerSize'

export interface CropRect {
  x: number
  y: number
  w: number
  h: number
}

export const FULL_CROP: CropRect = { x: 0, y: 0, w: 1, h: 1 }

/** The aspect choices: width over height of the cropped image, `null` for any. */
export const CROP_ASPECTS = [
  { id: 'free', label: 'Free', ratio: null },
  { id: 'original', label: 'Original', ratio: 'original' },
  { id: 'square', label: 'Square', ratio: 1 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '3:4', label: '3:4', ratio: 3 / 4 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
] as const

export type CropAspectId = (typeof CROP_ASPECTS)[number]['id']

/** The ratio an aspect choice locks to, for an image of `imageAspect` (width / height); null = free. */
export function aspectRatioOf(id: CropAspectId, imageAspect: number): number | null {
  const ratio = CROP_ASPECTS.find((a) => a.id === id)?.ratio ?? null
  return ratio === 'original' ? imageAspect : ratio
}

/** The smallest crop side, as a fraction: a few pixels of the image, never less than 2 %. */
export function minCropFraction(pixels: number): number {
  return Math.min(1, Math.max(0.02, 8 / Math.max(1, pixels)))
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** True when the crop keeps the whole image (to within half a pixel of a 2048 px image). */
export function isFullCrop(c: CropRect): boolean {
  const e = 1 / 4096
  return c.x <= e && c.y <= e && c.x + c.w >= 1 - e && c.y + c.h >= 1 - e
}

/** The crop kept inside the image and at least `minW` × `minH`. */
export function clampCrop(c: CropRect, minW = 0, minH = 0): CropRect {
  const w = Math.min(1, Math.max(minW, Number.isFinite(c.w) ? c.w : 1))
  const h = Math.min(1, Math.max(minH, Number.isFinite(c.h) ? c.h : 1))
  const x = Math.min(1 - w, clamp01(Number.isFinite(c.x) ? c.x : 0))
  const y = Math.min(1 - h, clamp01(Number.isFinite(c.y) ? c.y : 0))
  return { x, y, w, h }
}

/**
 * The largest crop of `ratio` (width / height, in pixels) that fits in the
 * image, centered where the current crop is centered as far as the image
 * allows. `imageAspect` is the image's width / height.
 */
export function fitCropToAspect(c: CropRect, ratio: number, imageAspect: number): CropRect {
  // In fractions, a crop of pixel aspect `ratio` has w / h = ratio / imageAspect.
  const k = ratio / imageAspect
  const w = k >= 1 ? 1 : k
  const h = k >= 1 ? 1 / k : 1
  const cx = c.x + c.w / 2
  const cy = c.y + c.h / 2
  return clampCrop({ x: cx - w / 2, y: cy - h / 2, w, h })
}

/** What a drag in the crop box moves: the whole box, a corner or an edge. */
export type CropHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w'

/**
 * The crop after dragging `handle` by (dx, dy), in fractions of the image,
 * from the crop as it was when the drag started. A corner or edge moves only
 * its own sides, and stops at the image's edge and at the smallest size. With
 * `ratio` set, a corner keeps that aspect (the opposite corner stays put) and
 * an edge moves the side across from it with it, about the middle.
 */
export function dragCrop(
  start: CropRect,
  handle: CropHandle,
  dx: number,
  dy: number,
  opts: { ratio: number | null; imageAspect: number; minW: number; minH: number },
): CropRect {
  if (handle === 'move') return clampCrop({ ...start, x: start.x + dx, y: start.y + dy })
  const west = handle.includes('w')
  const east = handle.includes('e')
  const north = handle.includes('n')
  const south = handle.includes('s')
  let left = start.x
  let right = start.x + start.w
  let top = start.y
  let bottom = start.y + start.h

  if (opts.ratio == null) {
    if (west) left = Math.min(right - opts.minW, Math.max(0, left + dx))
    if (east) right = Math.max(left + opts.minW, Math.min(1, right + dx))
    if (north) top = Math.min(bottom - opts.minH, Math.max(0, top + dy))
    if (south) bottom = Math.max(top + opts.minH, Math.min(1, bottom + dy))
    return { x: left, y: top, w: right - left, h: bottom - top }
  }

  // w / h in fractions for the locked pixel aspect.
  const k = opts.ratio / opts.imageAspect
  const minW = Math.max(opts.minW, opts.minH * k)
  if (handle === 'n' || handle === 's' || handle === 'e' || handle === 'w') {
    // An edge: its side moves, the other dimension follows about the middle.
    const cx = start.x + start.w / 2
    const cy = start.y + start.h / 2
    let w: number
    if (handle === 'e' || handle === 'w') {
      const room = Math.min(handle === 'e' ? 1 - start.x : start.x + start.w, 2 * Math.min(cy, 1 - cy) * k)
      w = Math.min(room, Math.max(minW, start.w + (handle === 'e' ? dx : -dx)))
      const x = handle === 'e' ? start.x : start.x + start.w - w
      return { x, y: cy - w / k / 2, w, h: w / k }
    }
    const room = Math.min(handle === 's' ? 1 - start.y : start.y + start.h, 2 * Math.min(cx, 1 - cx) / k)
    const h = Math.min(room, Math.max(minW / k, start.h + (handle === 's' ? dy : -dy)))
    const y = handle === 's' ? start.y : start.y + start.h - h
    return { x: cx - (h * k) / 2, y, w: h * k, h }
  }
  // A corner: the opposite corner stays put; the size follows whichever way
  // the drag went further, held to the room that corner has.
  const ax = west ? right : left
  const ay = north ? bottom : top
  const wantW = Math.max(west ? right - (left + dx) : right + dx - left, 0)
  const wantH = Math.max(north ? bottom - (top + dy) : bottom + dy - top, 0)
  const roomW = Math.min(west ? ax : 1 - ax, (north ? ay : 1 - ay) * k)
  const w = Math.min(roomW, Math.max(minW, Math.max(wantW, wantH * k)))
  const h = w / k
  return { x: west ? ax - w : ax, y: north ? ay - h : ay, w, h }
}

/** The crop in whole pixels of an image `width` × `height`: at least 1 × 1, inside the image. */
export function cropPixelRect(c: CropRect, width: number, height: number) {
  const sx = Math.min(width - 1, Math.max(0, Math.round(c.x * width)))
  const sy = Math.min(height - 1, Math.max(0, Math.round(c.y * height)))
  const sw = Math.max(1, Math.min(width - sx, Math.round((c.x + c.w) * width) - sx))
  const sh = Math.max(1, Math.min(height - sy, Math.round((c.y + c.h) * height) - sy))
  return { sx, sy, sw, sh }
}

/**
 * A sticker's W and H after its image is cut to `fw` × `fh` of itself (the
 * fractions of the pixels kept): the same scale on the model, so what stays
 * of the image doesn't move or grow. A crop that would leave an edge under
 * the smallest sticker size scales both up together, keeping the new shape.
 */
export function croppedStickerSize(
  size: { width: number; height: number },
  fw: number,
  fh: number,
): { width: number; height: number } {
  let width = size.width * fw
  let height = size.height * fh
  const up = SIZE_MIN / Math.min(width, height)
  if (up > 1) {
    width *= up
    height *= up
  }
  const round = (v: number) => Math.min(SIZE_MAX, Math.round(v * 100) / 100)
  return { width: round(width), height: round(height) }
}
