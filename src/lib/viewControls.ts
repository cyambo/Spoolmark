/**
 * Blender-style navigation for the 3D view: what each scroll and mouse drag does.
 *
 *   Scroll                 zoom
 *   Ctrl (⌘ on Mac)+scroll pan left / right
 *   Shift+scroll           pan up / down
 *   Ctrl+Alt+scroll        turn left / right
 *   Shift+Alt+scroll       tilt up / down
 *   Alt+scroll             resize the brush / moving sticker (Sticker mode; zoom otherwise)
 *   Trackpad pinch         zoom
 *
 *   Left or middle drag    turn
 *   Right drag, or Shift+middle drag   pan
 *   Ctrl+middle drag       zoom
 */

export type WheelAction = 'zoom' | 'panX' | 'panY' | 'turn' | 'tilt' | 'brush'
export type DragAction = 'turn' | 'pan' | 'zoom'

export interface WheelLike {
  deltaX: number
  deltaY: number
  deltaMode?: number
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
}

export const IS_MAC =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

/** Label of the key that pans sideways with scroll: ⌘ on a Mac, Ctrl elsewhere. */
export const PAN_MOD = IS_MAC ? '⌘' : 'Ctrl'

/**
 * Browsers report a trackpad pinch as a wheel event with ctrlKey set. On a Mac, Ctrl+scroll
 * is that pinch (⌘ is the pan key); elsewhere a pinch has small fractional pixel steps where
 * a mouse wheel with Ctrl held has whole ones.
 */
export function isPinch(e: WheelLike, mac = IS_MAC): boolean {
  if (!e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false
  if (mac) return true
  return (e.deltaMode ?? 0) === 0 && !Number.isInteger(e.deltaY) && Math.abs(e.deltaY) < 50
}

export function wheelAction(e: WheelLike, mac = IS_MAC): WheelAction {
  if (isPinch(e, mac)) return 'zoom'
  const ctrl = e.ctrlKey || e.metaKey
  if (e.altKey) {
    if (ctrl) return 'turn'
    if (e.shiftKey) return 'tilt'
    return 'brush'
  }
  if (ctrl) return 'panX'
  if (e.shiftKey) return 'panY'
  return 'zoom'
}

/** The wheel step: Shift+wheel arrives as deltaX in some browsers. In pixels. */
export function wheelDelta(e: WheelLike): number {
  const d = e.deltaY !== 0 ? e.deltaY : e.deltaX
  // Line / page modes (Firefox): roughly a line of text, a screen
  if (e.deltaMode === 1) return d * 16
  if (e.deltaMode === 2) return d * 400
  return d
}

export function dragAction(
  button: number,
  mods: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
): DragAction | null {
  if (button === 2) return 'pan'
  if (button === 1) {
    if (mods.shiftKey) return 'pan'
    if (mods.ctrlKey || mods.metaKey) return 'zoom'
    return 'turn'
  }
  if (button === 0) return 'turn'
  return null
}

export const MIN_VIEW_SCALE = 0.15
export const MAX_VIEW_SCALE = 8

/** Zoom factor for a wheel or vertical-drag step in pixels (positive = away / smaller). */
export function zoomFactor(deltaPx: number): number {
  return Math.exp(-deltaPx * 0.0012)
}

export function clampScale(s: number): number {
  return Math.min(MAX_VIEW_SCALE, Math.max(MIN_VIEW_SCALE, s))
}
