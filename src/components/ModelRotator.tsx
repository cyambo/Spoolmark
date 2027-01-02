import { useEffect, useEffectEvent, useRef } from 'react'
import { parseSavedView, sameView, type SavedView } from '../lib/savedView'
import type { RefObject } from 'react'
import { invalidate, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import {
  applyDragRotation,
  cancelViewTween,
  fitZoom,
  homeOrientation,
  numpadTurn,
  oppositeView,
  orientationFacing,
  orientationStanding,
  screenAxes,
  startViewTween,
  stepViewTween,
  VIEW_CAMERA_POSITION,
  viewTweenTarget,
} from '../lib/viewOrientation'
import {
  clampScale,
  dragAction,
  numpadAction,
  NUMPAD_PAN_PX,
  NUMPAD_STEP_RAD,
  NUMPAD_ZOOM_PX,
  wheelAction,
  wheelDelta,
  zoomFactor,
  type DragAction,
} from '../lib/viewControls'

const TOP = new THREE.Vector3(0, 1, 0)

/** How long the view has to be still before it is noted. */
const VIEW_SETTLE_MS = 300

/** Typing in a field, or a modal (help, imported filament) has the keyboard. */
function keyboardBusy(target: EventTarget | null): boolean {
  if (typeof document !== 'undefined' && document.querySelector('dialog[open]')) return true
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

/** The empty-state logo lies on the top face, so the empty scene is seen from above. */
function homeView(hasModel: boolean): THREE.Quaternion {
  return hasModel ? homeOrientation() : orientationFacing(TOP)
}

/**
 * Fixed camera: Blender-style navigation (see lib/viewControls) turns, pans (moves) and
 * zooms (scales) the model group. Does not move the camera.
 * A new model starts in the home view, zoomed to fit (`fit`), and snaps back to it
 * whenever another loads (`modelKey` changes). Each `resetToken` bump (Reset view)
 * turns it there smoothly.
 * Also drives the smooth turns the view cube starts, and Blender's numpad view keys.
 *
 * The 3D views draw only when asked, and React asks only for its own changes:
 * whatever moves the group by hand calls invalidate(), which redraws both the
 * model and the view cube.
 */
export function ModelRotator({
  group,
  enabled = true,
  resetToken = 0,
  onModifierWheel,
  modelKey = null,
  fit = null,
  standUp = null,
  openView = null,
  onViewChange,
  spin,
  dragClaim,
}: {
  group: RefObject<THREE.Group | null>
  enabled?: boolean
  resetToken?: number
  /**
   * Alt + scroll. Return true to take the event instead of zooming
   * (sticker mode resizes its brush).
   */
  onModifierWheel?: (deltaY: number) => boolean
  /** Changes when a different model loads. */
  modelKey?: string | null
  /** The loaded model's points in the group's space; null while it loads. */
  fit?: readonly THREE.Vector3[] | null
  /** Each new token jumps to a project's saved view. */
  openView?: { view: SavedView; token: number } | null
  /** Told where the view ends up, shortly after it stops changing (a model only). */
  onViewChange?: (view: SavedView | undefined) => void
  /**
   * Each new token turns the view smoothly so `up` (display space) is up on
   * screen: the model as it sits on the bed.
   */
  standUp?: { up: [number, number, number]; token: number } | null
  /**
   * The model's rotation on the bed (degrees) about `up` (display space). A
   * change turns the model by the difference, so the bed, which is drawn
   * around the model, stays where it was on screen.
   */
  spin?: { up: [number, number, number]; deg: number }
  /**
   * True while something in the scene (dragging a sticker) has taken the
   * press. This handler sees the press before the scene's own handlers, so it
   * starts a turn, then drops it at the first move once the claim is set.
   */
  dragClaim?: { current: boolean }
}) {
  const { gl, size, camera } = useThree()
  const drag = useRef<DragAction | null>(null)
  const last = useRef({ x: 0, y: 0 })
  const scale = useRef(1)
  // The zoom that fits the model in the home view, and whether the view has
  // been chosen since the model loaded (then a late fit must leave it alone).
  const fitted = useRef(1)
  const viewTaken = useRef(false)
  const aspect = size.width / Math.max(1, size.height)
  const modifierWheel = useRef(onModifierWheel)
  useEffect(() => {
    modifierWheel.current = onModifierWheel
  }, [onModifierWheel])

  // Every change of view draws a frame, whatever made it: watch the group there.
  const seenView = useRef('')
  const viewTimer = useRef(0)
  const tellView = useRef(onViewChange)
  useEffect(() => {
    tellView.current = onViewChange
  }, [onViewChange])
  useEffect(() => () => window.clearTimeout(viewTimer.current), [])

  useFrame(() => {
    const g = group.current
    if (!g) return
    // Each step of a turn asks for the next frame.
    if (stepViewTween(g)) invalidate()
    if (!modelKey) return
    const now = `${g.quaternion.toArray()} ${g.position.toArray()} ${g.scale.x}`
    if (now === seenView.current) return
    seenView.current = now
    window.clearTimeout(viewTimer.current)
    viewTimer.current = window.setTimeout(() => {
      const view = parseSavedView({
        rotation: g.quaternion.toArray().slice(0, 4),
        pan: g.position.toArray(),
        zoom: g.scale.x,
      })
      const home = parseSavedView({
        rotation: homeView(true).toArray().slice(0, 4),
        zoom: fitted.current,
      })
      tellView.current?.(sameView(view, home) ? undefined : view)
    }, VIEW_SETTLE_MS)
  })

  // New model (and first mount): jump straight to the home view.
  useEffect(() => {
    scale.current = 1
    fitted.current = 1
    viewTaken.current = false
    if (group.current) {
      cancelViewTween(group.current)
      group.current.scale.setScalar(1)
      group.current.position.set(0, 0, 0)
      group.current.quaternion.copy(homeView(!!modelKey))
      invalidate()
    }
  }, [modelKey, group])

  // The model has loaded: zoom to fit it, unless the view has been chosen meanwhile.
  const fitNow = useEffectEvent((points: readonly THREE.Vector3[]) => {
    fitted.current = fitZoom(points, homeOrientation(), aspect)
    const g = group.current
    if (viewTaken.current || !g) return
    scale.current = fitted.current
    g.scale.setScalar(scale.current)
    invalidate()
  })
  useEffect(() => {
    if (fit) fitNow(fit)
  }, [fit])

  // Reset view: turn smoothly to the home view.
  useEffect(() => {
    if (resetToken === 0) return
    scale.current = fitted.current
    if (group.current) {
      group.current.scale.setScalar(scale.current)
      group.current.position.set(0, 0, 0)
      startViewTween(group.current, homeView(!!modelKey))
      invalidate()
    }
    // Only the token turns the view.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [resetToken, group])

  // A project's saved view, after the model it came with has taken the default.
  const openToken = openView?.token ?? 0
  const openTarget = useRef(openView?.view)
  useEffect(() => {
    openTarget.current = openView?.view
  })
  useEffect(() => {
    const view = openTarget.current
    const g = group.current
    if (!openToken || !view || !g) return
    cancelViewTween(g)
    viewTaken.current = true
    scale.current = view.zoom ?? 1
    g.scale.setScalar(scale.current)
    g.position.fromArray(view.pan ?? [0, 0, 0])
    g.quaternion.fromArray(view.rotation)
    invalidate()
  }, [openToken, group])

  // Only a new token turns the view; the direction is read when it arrives.
  const standToken = standUp?.token ?? 0
  const standDir = useRef(standUp?.up ?? null)
  useEffect(() => {
    standDir.current = standUp?.up ?? null
  })
  useEffect(() => {
    const up = standDir.current
    if (!standToken || !up || !group.current) return
    startViewTween(group.current, orientationStanding(new THREE.Vector3(...up)), 420)
    invalidate()
  }, [standToken, group])

  // A new model starts at its own rotation, in the home view: only record it.
  const spinDeg = spin?.deg ?? 0
  const spinUp = useRef(spin?.up)
  useEffect(() => {
    spinUp.current = spin?.up
  })
  const lastSpin = useRef({ key: modelKey, deg: spinDeg })
  useEffect(() => {
    const last = lastSpin.current
    lastSpin.current = { key: modelKey, deg: spinDeg }
    const up = spinUp.current
    if (last.key !== modelKey || last.deg === spinDeg || !up || !group.current) return
    cancelViewTween(group.current)
    group.current.quaternion.multiply(
      new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(...up).normalize(),
        THREE.MathUtils.degToRad(spinDeg - last.deg),
      ),
    )
    invalidate()
  }, [spinDeg, modelKey, group])

  useEffect(() => {
    const el = gl.domElement
    const cam = camera as THREE.PerspectiveCamera

    /** World units per screen pixel at the model's depth. */
    const worldPerPx = () => {
      const dist = new THREE.Vector3(...VIEW_CAMERA_POSITION).length()
      return (2 * dist * Math.tan(THREE.MathUtils.degToRad((cam.fov ?? 35) / 2))) / size.height
    }
    const { right, up } = screenAxes()

    /** Slide the model across the screen by (dx, dy) pixels (+x right, +y down). */
    const pan = (dx: number, dy: number) => {
      if (!group.current) return
      const k = worldPerPx()
      group.current.position.addScaledVector(right, dx * k).addScaledVector(up, -dy * k)
      invalidate()
    }

    /** Zoom about the center of the view (positive delta = zoom out). */
    const zoom = (deltaPx: number) => {
      if (!group.current) return
      const next = clampScale(scale.current * zoomFactor(deltaPx))
      group.current.position.multiplyScalar(next / scale.current)
      scale.current = next
      group.current.scale.setScalar(next)
      invalidate()
    }

    const turn = (dx: number, dy: number) => {
      if (!group.current) return
      cancelViewTween(group.current)
      applyDragRotation(group.current.quaternion, dx, dy)
      invalidate()
    }

    const onPointerDown = (e: PointerEvent) => {
      if (!enabled) return
      const action = dragAction(e.button, e)
      if (!action) return
      // Let sticker placement clicks pass without starting a drag spin
      if ((e.target as HTMLElement)?.closest?.('[data-sticker-ui]')) return
      if (e.button === 1) e.preventDefault() // no autoscroll on middle click
      drag.current = action
      viewTaken.current = true
      if (group.current) cancelViewTween(group.current)
      last.current = { x: e.clientX, y: e.clientY }
      if (action !== 'turn') el.style.cursor = action === 'pan' ? 'move' : 'ns-resize'
      el.setPointerCapture(e.pointerId)
    }

    const onPointerMove = (e: PointerEvent) => {
      if (!drag.current || !group.current || !enabled) return
      if (dragClaim?.current) {
        drag.current = null
        el.style.cursor = ''
        return
      }
      const dx = e.clientX - last.current.x
      const dy = e.clientY - last.current.y
      last.current = { x: e.clientX, y: e.clientY }

      if (drag.current === 'pan') pan(dx, dy)
      else if (drag.current === 'zoom') zoom(dy * 4)
      else turn(dx, dy)
    }

    const onPointerUp = (e: PointerEvent) => {
      if (!drag.current) return
      drag.current = null
      el.style.cursor = ''
      try {
        el.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
    }

    // Right-drag pans: keep the browser menu out of the way
    const onContextMenu = (e: MouseEvent) => e.preventDefault()

    const onWheel = (e: WheelEvent) => {
      const action = wheelAction(e)
      const d = wheelDelta(e)
      if (action === 'brush' && modifierWheel.current?.(d)) {
        e.preventDefault()
        return
      }
      if (!group.current || !enabled) return
      e.preventDefault()
      viewTaken.current = true
      switch (action) {
        case 'panX':
          pan(-d * 0.5, 0)
          break
        case 'panY':
          pan(0, -d * 0.5)
          break
        case 'turn':
          turn(d * 0.5, 0)
          break
        case 'tilt':
          turn(0, d * 0.5)
          break
        default:
          zoom(d)
      }
    }

    // Blender's numpad view keys (see numpadAction).
    const onKeyDown = (e: KeyboardEvent) => {
      if (!enabled || !group.current || keyboardBusy(e.target)) return
      const action = numpadAction(e)
      if (!action) return
      e.preventDefault()
      viewTaken.current = true
      const g = group.current
      switch (action.kind) {
        case 'view':
          startViewTween(g, orientationFacing(new THREE.Vector3(...action.dir)))
          break
        case 'opposite':
          startViewTween(g, oppositeView(viewTweenTarget(g)))
          break
        case 'orbit':
          startViewTween(
            g,
            numpadTurn(viewTweenTarget(g), { orbitX: action.dx, orbitY: action.dy }, NUMPAD_STEP_RAD),
            160,
          )
          break
        case 'roll':
          startViewTween(g, numpadTurn(viewTweenTarget(g), { roll: action.dir }, NUMPAD_STEP_RAD), 160)
          break
        case 'pan':
          // The view moves one way, so the model slides the other.
          pan(-action.dx * NUMPAD_PAN_PX, action.dy * NUMPAD_PAN_PX)
          break
        case 'zoom':
          zoom(-action.dir * NUMPAD_ZOOM_PX)
          break
        case 'frame':
          scale.current = fitted.current
          g.scale.setScalar(scale.current)
          g.position.set(0, 0, 0)
          break
      }
      invalidate()
    }

    el.addEventListener('pointerdown', onPointerDown)
    el.addEventListener('pointermove', onPointerMove)
    el.addEventListener('pointerup', onPointerUp)
    el.addEventListener('pointercancel', onPointerUp)
    el.addEventListener('contextmenu', onContextMenu)
    el.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('keydown', onKeyDown)

    return () => {
      el.removeEventListener('pointerdown', onPointerDown)
      el.removeEventListener('pointermove', onPointerMove)
      el.removeEventListener('pointerup', onPointerUp)
      el.removeEventListener('pointercancel', onPointerUp)
      el.removeEventListener('contextmenu', onContextMenu)
      el.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [gl, camera, group, enabled, size, dragClaim])

  return null
}
