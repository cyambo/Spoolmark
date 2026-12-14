import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import {
  applyDragRotation,
  cancelViewTween,
  orientationFacing,
  screenAxes,
  startViewTween,
  stepViewTween,
  VIEW_CAMERA_POSITION,
} from '../lib/viewOrientation'
import {
  clampScale,
  dragAction,
  wheelAction,
  wheelDelta,
  zoomFactor,
  type DragAction,
} from '../lib/viewControls'

const TOP = new THREE.Vector3(0, 1, 0)

/** Models open in the top view; the empty-state floor disc keeps the plain, unrotated view. */
function homeView(hasModel: boolean): THREE.Quaternion {
  return hasModel ? orientationFacing(TOP) : new THREE.Quaternion()
}

/**
 * Fixed camera: Blender-style navigation (see lib/viewControls) turns, pans (moves) and
 * zooms (scales) the model group. Does not move the camera.
 * The model starts in the top view, and snaps back to it (unit scale) whenever a new
 * model loads (`modelKey` changes). Each `resetToken` bump (Reset view) turns it there smoothly.
 * Also drives the smooth turns the view cube starts.
 */
export function ModelRotator({
  group,
  enabled = true,
  resetToken = 0,
  onModifierWheel,
  modelKey = null,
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
}) {
  const { gl, size, camera } = useThree()
  const drag = useRef<DragAction | null>(null)
  const last = useRef({ x: 0, y: 0 })
  const scale = useRef(1)
  const modifierWheel = useRef(onModifierWheel)
  useEffect(() => {
    modifierWheel.current = onModifierWheel
  }, [onModifierWheel])

  useFrame(() => {
    if (group.current) stepViewTween(group.current)
  })

  const hasModel = useRef(!!modelKey)

  // New model (and first mount): jump straight to the home view.
  useEffect(() => {
    scale.current = 1
    if (group.current) {
      cancelViewTween(group.current)
      group.current.scale.setScalar(1)
      group.current.position.set(0, 0, 0)
      group.current.quaternion.copy(homeView(!!modelKey))
    }
    hasModel.current = !!modelKey
  }, [modelKey, group])

  // Reset view: turn smoothly to the home view.
  useEffect(() => {
    if (resetToken === 0) return
    scale.current = 1
    if (group.current) {
      group.current.scale.setScalar(1)
      group.current.position.set(0, 0, 0)
      startViewTween(group.current, homeView(hasModel.current))
    }
  }, [resetToken, group])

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
    }

    /** Zoom about the centre of the view (positive delta = zoom out). */
    const zoom = (deltaPx: number) => {
      if (!group.current) return
      const next = clampScale(scale.current * zoomFactor(deltaPx))
      group.current.position.multiplyScalar(next / scale.current)
      scale.current = next
      group.current.scale.setScalar(next)
    }

    const turn = (dx: number, dy: number) => {
      if (!group.current) return
      cancelViewTween(group.current)
      applyDragRotation(group.current.quaternion, dx, dy)
    }

    const onPointerDown = (e: PointerEvent) => {
      if (!enabled) return
      const action = dragAction(e.button, e)
      if (!action) return
      // Let sticker placement clicks pass without starting a drag spin
      if ((e.target as HTMLElement)?.closest?.('[data-sticker-ui]')) return
      if (e.button === 1) e.preventDefault() // no autoscroll on middle click
      drag.current = action
      if (group.current) cancelViewTween(group.current)
      last.current = { x: e.clientX, y: e.clientY }
      if (action !== 'turn') el.style.cursor = action === 'pan' ? 'move' : 'ns-resize'
      el.setPointerCapture(e.pointerId)
    }

    const onPointerMove = (e: PointerEvent) => {
      if (!drag.current || !group.current || !enabled) return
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

    el.addEventListener('pointerdown', onPointerDown)
    el.addEventListener('pointermove', onPointerMove)
    el.addEventListener('pointerup', onPointerUp)
    el.addEventListener('pointercancel', onPointerUp)
    el.addEventListener('contextmenu', onContextMenu)
    el.addEventListener('wheel', onWheel, { passive: false })

    return () => {
      el.removeEventListener('pointerdown', onPointerDown)
      el.removeEventListener('pointermove', onPointerMove)
      el.removeEventListener('pointerup', onPointerUp)
      el.removeEventListener('pointercancel', onPointerUp)
      el.removeEventListener('contextmenu', onContextMenu)
      el.removeEventListener('wheel', onWheel)
    }
  }, [gl, camera, group, enabled, size])

  return null
}
