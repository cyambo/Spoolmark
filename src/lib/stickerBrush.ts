import type { Sticker } from '../types'
import { rotationAfterMove, sizeForAspect, uprightRotation } from './stickerFrame'

/**
 * Sticker mode's brush: what the next click stamps. `size` is the long edge in
 * mm (null: the model's default size); `spinDeg` turns the sticker from
 * upright. `wrapBack` lets a wrapped stamp carry on round the back of the
 * part; off, it stops where the surface turns away ("Don't wrap to back").
 */
export type StickerBrush = {
  size: number | null
  spinDeg: number
  wrapBack: boolean
}

/**
 * Stamps start trimmed at the back, like paint: a brush bigger than the part
 * (a nail, a fin) would otherwise wrap round it and lap over itself, each lap
 * lifted a shell thickness off the one below.
 */
export const DEFAULT_BRUSH: StickerBrush = { size: null, spinDeg: 0, wrapBack: false }

export const BRUSH_MIN_MM = 1
export const BRUSH_MAX_MM = 200

export function clampBrushSize(mm: number): number {
  if (!Number.isFinite(mm)) return BRUSH_MIN_MM
  return Math.min(BRUSH_MAX_MM, Math.max(BRUSH_MIN_MM, Math.round(mm * 10) / 10))
}

/** Wrap degrees into (-180, 180]. */
export function wrapSpinDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0
  let d = ((deg % 360) + 360) % 360
  if (d > 180) d -= 360
  return Math.round(d * 10) / 10
}

/** Scale the brush by one scroll step (deltaY > 0 shrinks). */
export function brushSizeAfterWheel(current: number, deltaY: number): number {
  return clampBrushSize(current * Math.exp(-deltaY * 0.002))
}

/**
 * A sticker being moved, resized by the scroll so far (scale 1: as it was).
 * The long edge stays within the brush limits and the aspect is kept.
 */
export function moveScaleAfterWheel(
  sticker: Pick<Sticker, 'width' | 'height'>,
  scale: number,
  deltaY: number,
): number {
  const long = Math.max(sticker.width, sticker.height)
  if (!(long > 0)) return 1
  const next = brushSizeAfterWheel(long * scale, deltaY)
  return next / long
}

/** The moved sticker's width and height at that scale. */
export function scaledSize(
  sticker: Pick<Sticker, 'width' | 'height'>,
  scale: number,
): Pick<Sticker, 'width' | 'height'> {
  if (scale === 1) return { width: sticker.width, height: sticker.height }
  return { width: sticker.width * scale, height: sticker.height * scale }
}

/**
 * A sticker moved to a new spot on the surface (Move, or dragging it in the
 * view): it keeps its spin relative to upright, so it doesn't turn as it
 * crosses from a top onto a wall, and takes the size scale from Alt+scroll.
 */
export function movedSticker<S extends Pick<Sticker, 'position' | 'normal' | 'rotation' | 'width' | 'height'>>(
  sticker: S,
  hit: { position: [number, number, number]; normal: [number, number, number] },
  up: [number, number, number] | undefined,
  scale = 1,
): S {
  return {
    ...sticker,
    position: hit.position,
    normal: hit.normal,
    rotation: up ? rotationAfterMove(sticker, hit.normal, up) : sticker.rotation,
    ...scaledSize(sticker, scale),
  }
}

/**
 * Where and how big a stamp lands: the brush size on the image's aspect, and
 * the brush spin from upright on the surface it lands on.
 */
export function stampPlacement(
  brush: StickerBrush,
  hit: {
    normal: [number, number, number]
    up?: [number, number, number]
    /** The model's default edge (mm), used when the brush size is automatic. */
    size?: number
  },
  /** Image width / height. */
  aspect: number | null | undefined,
): Pick<Sticker, 'width' | 'height' | 'rotation' | 'noWrapBack'> {
  const size = clampBrushSize(brush.size ?? hit.size ?? 20)
  const upright = hit.up ? uprightRotation(hit.normal, hit.up) : 0
  return {
    ...sizeForAspect(size, aspect),
    rotation: upright + (wrapSpinDeg(brush.spinDeg) * Math.PI) / 180,
    noWrapBack: brush.wrapBack ? undefined : true,
  }
}
