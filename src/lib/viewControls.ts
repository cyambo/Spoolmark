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
 *
 * Numpad (Blender's view keys, see numpadAction):
 *   1 / 3 / 7              front / right / top view (Ctrl: back / left / bottom)
 *   9                      the opposite side of the current view
 *   4 / 6, 8 / 2           orbit left / right, up / down 15°
 *   Shift+4 / Shift+6      roll left / right 15°
 *   Ctrl+4 / 6 / 8 / 2     pan left / right / up / down
 *   + / -                  zoom in / out
 *   .                      frame the model (center, normal size; keeps the angle)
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

/** Low enough to zoom out to a big printer's whole bed under a small model. */
export const MIN_VIEW_SCALE = 0.04
export const MAX_VIEW_SCALE = 8

/** Zoom factor for a wheel or vertical-drag step in pixels (positive = away / smaller). */
export function zoomFactor(deltaPx: number): number {
  return Math.exp(-deltaPx * 0.0012)
}

export function clampScale(s: number): number {
  return Math.min(MAX_VIEW_SCALE, Math.max(MIN_VIEW_SCALE, s))
}

/** A numpad view key, Blender-style. Directions are the way the view (camera) moves. */
export type NumpadAction =
  | { kind: 'view'; dir: [number, number, number] }
  | { kind: 'opposite' }
  | { kind: 'orbit'; dx: -1 | 0 | 1; dy: -1 | 0 | 1 }
  | { kind: 'roll'; dir: -1 | 1 }
  | { kind: 'pan'; dx: -1 | 0 | 1; dy: -1 | 0 | 1 }
  | { kind: 'zoom'; dir: -1 | 1 }
  | { kind: 'frame' }

export interface KeyLike {
  code: string
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
}

/**
 * The view action for a numpad key, or null. Uses `code` so the top-row digits stay free
 * and Num Lock does not matter. dx / dy: +1 = right / up.
 */
export function numpadAction(e: KeyLike): NumpadAction | null {
  if (!e.code.startsWith('Numpad') || e.altKey) return null
  const ctrl = e.ctrlKey || e.metaKey
  const k = e.code.slice('Numpad'.length)
  switch (k) {
    case '1':
      return e.shiftKey ? null : { kind: 'view', dir: [0, 0, ctrl ? -1 : 1] }
    case '3':
      return e.shiftKey ? null : { kind: 'view', dir: [ctrl ? -1 : 1, 0, 0] }
    case '7':
      return e.shiftKey ? null : { kind: 'view', dir: [0, ctrl ? -1 : 1, 0] }
    case '9':
      return ctrl || e.shiftKey ? null : { kind: 'opposite' }
    case '4':
    case '6': {
      const d = k === '4' ? -1 : 1
      if (ctrl) return { kind: 'pan', dx: d, dy: 0 }
      if (e.shiftKey) return { kind: 'roll', dir: d }
      return { kind: 'orbit', dx: d, dy: 0 }
    }
    case '8':
    case '2': {
      if (e.shiftKey) return null
      const d = k === '8' ? 1 : -1
      return ctrl ? { kind: 'pan', dx: 0, dy: d } : { kind: 'orbit', dx: 0, dy: d }
    }
    case 'Add':
      return { kind: 'zoom', dir: 1 }
    case 'Subtract':
      return { kind: 'zoom', dir: -1 }
    case 'Decimal':
      return ctrl || e.shiftKey ? null : { kind: 'frame' }
    default:
      return null
  }
}

/** Numpad orbit and roll step, as in Blender. */
export const NUMPAD_STEP_RAD = Math.PI / 12
/** Numpad pan step, in screen pixels. */
export const NUMPAD_PAN_PX = 40
/** Numpad zoom step, as a wheel delta in pixels. */
export const NUMPAD_ZOOM_PX = 150
