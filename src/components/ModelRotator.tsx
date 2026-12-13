import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import {
  applyDragRotation,
  cancelViewTween,
  orientationFacing,
  startViewTween,
  stepViewTween,
} from '../lib/viewOrientation'

const TOP = new THREE.Vector3(0, 1, 0)

/** Models open in the top view; the empty-state floor disc keeps the plain, unrotated view. */
function homeView(hasModel: boolean): THREE.Quaternion {
  return hasModel ? orientationFacing(TOP) : new THREE.Quaternion()
}

/**
 * Fixed camera: drag rotates the model group (trackball-ish).
 * Wheel scales the model. Does not move the camera.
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
   * ⌘ / Ctrl / Alt + scroll (and trackpad pinch). Return true to take the event
   * instead of scaling the model (sticker mode resizes its brush).
   */
  onModifierWheel?: (deltaY: number) => boolean
  /** Changes when a different model loads. */
  modelKey?: string | null
}) {
  const { gl, size } = useThree()
  const dragging = useRef(false)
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
      startViewTween(group.current, homeView(hasModel.current))
    }
  }, [resetToken, group])

  useEffect(() => {
    const el = gl.domElement

    const onPointerDown = (e: PointerEvent) => {
      if (!enabled || e.button !== 0) return
      // Let sticker placement clicks pass without starting a drag spin
      if ((e.target as HTMLElement)?.closest?.('[data-sticker-ui]')) return
      dragging.current = true
      if (group.current) cancelViewTween(group.current)
      last.current = { x: e.clientX, y: e.clientY }
      el.setPointerCapture(e.pointerId)
    }

    const onPointerMove = (e: PointerEvent) => {
      if (!dragging.current || !group.current || !enabled) return
      const dx = e.clientX - last.current.x
      const dy = e.clientY - last.current.y
      last.current = { x: e.clientX, y: e.clientY }

      applyDragRotation(group.current.quaternion, dx, dy)
    }

    const onPointerUp = (e: PointerEvent) => {
      dragging.current = false
      try {
        el.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
    }

    const onWheel = (e: WheelEvent) => {
      if ((e.metaKey || e.ctrlKey || e.altKey) && modifierWheel.current?.(e.deltaY)) {
        e.preventDefault()
        return
      }
      if (!group.current || !enabled) return
      e.preventDefault()
      const factor = Math.exp(-e.deltaY * 0.0012)
      scale.current = Math.min(8, Math.max(0.15, scale.current * factor))
      group.current.scale.setScalar(scale.current)
    }

    el.addEventListener('pointerdown', onPointerDown)
    el.addEventListener('pointermove', onPointerMove)
    el.addEventListener('pointerup', onPointerUp)
    el.addEventListener('pointercancel', onPointerUp)
    el.addEventListener('wheel', onWheel, { passive: false })

    return () => {
      el.removeEventListener('pointerdown', onPointerDown)
      el.removeEventListener('pointermove', onPointerMove)
      el.removeEventListener('pointerup', onPointerUp)
      el.removeEventListener('pointercancel', onPointerUp)
      el.removeEventListener('wheel', onWheel)
    }
  }, [gl, group, enabled, size])

  return null
}
