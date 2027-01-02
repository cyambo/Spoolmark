/**
 * How the model was turned, moved and zoomed on screen, kept in the project so
 * it opens the way it was left. The camera never moves, so this is the model
 * group's transform. Absent means the default: the top view at 100%.
 */
import { clampScale } from './viewControls'

export type SavedView = {
  /** Model rotation as a unit quaternion [x, y, z, w]. */
  rotation: [number, number, number, number]
  /** Where the model was dragged to, in view units. */
  pan?: [number, number, number]
  /** Zoom factor; 1 = as opened. */
  zoom?: number
}

/** Farthest a saved view may put the model from the middle (the camera is 146 away). */
const PAN_MAX = 1000

const round = (v: number) => Math.round(v * 1e5) / 1e5 || 0

const numbers = (v: unknown, n: number): v is number[] =>
  Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x))

/** A view read from a file, or undefined when there is none worth keeping. */
export function parseSavedView(value: unknown): SavedView | undefined {
  if (typeof value !== 'object' || !value) return undefined
  const { rotation, pan, zoom } = value as Record<string, unknown>
  if (!numbers(rotation, 4)) return undefined
  const length = Math.hypot(...rotation)
  if (!(length > 0.5 && length < 2)) return undefined
  // A unit quaternion as written stays as written, so saving again changes nothing.
  const scale = Math.abs(length - 1) > 1e-4 ? 1 / length : 1
  const view: SavedView = { rotation: rotation.map((v) => round(v * scale)) as SavedView['rotation'] }
  if (numbers(pan, 3) && pan.some((v) => round(v) !== 0)) {
    view.pan = pan.map((v) => round(Math.max(-PAN_MAX, Math.min(PAN_MAX, v)))) as SavedView['pan']
  }
  if (typeof zoom === 'number' && Number.isFinite(zoom)) {
    const z = round(clampScale(zoom))
    if (z !== 1) view.zoom = z
  }
  return view
}

/** The same view, whichever of q and −q wrote the rotation. */
export function sameView(a: SavedView | undefined, b: SavedView | undefined): boolean {
  if (!a || !b) return a === b
  // Rounded for saving, a rotation is a little off unit length: divide that out,
  // or a view wouldn't even match itself.
  const inner = (p: SavedView, q: SavedView) => p.rotation.reduce((sum, v, i) => sum + v * q.rotation[i]!, 0)
  const dot = inner(a, b) / Math.sqrt(inner(a, a) * inner(b, b))
  return (
    Math.abs(dot) > 1 - 1e-6 &&
    (a.zoom ?? 1) === (b.zoom ?? 1) &&
    [0, 1, 2].every((i) => Math.abs((a.pan?.[i] ?? 0) - (b.pan?.[i] ?? 0)) < 1e-3)
  )
}
