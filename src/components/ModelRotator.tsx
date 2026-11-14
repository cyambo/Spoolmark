import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'

/**
 * Fixed camera: drag rotates the model group (trackball-ish).
 * Wheel scales the model. Does not move the camera.
 * `resetToken` bumps restore identity rotation + unit scale.
 */
export function ModelRotator({
  group,
  enabled = true,
  resetToken = 0,
}: {
  group: RefObject<THREE.Group | null>
  enabled?: boolean
  resetToken?: number
}) {
  const { gl, size } = useThree()
  const dragging = useRef(false)
  const last = useRef({ x: 0, y: 0 })
  const scale = useRef(1)

  useEffect(() => {
    scale.current = 1
    if (group.current) {
      group.current.quaternion.identity()
      group.current.scale.setScalar(1)
    }
  }, [resetToken, group])

  useEffect(() => {
    const el = gl.domElement

    const onPointerDown = (e: PointerEvent) => {
      if (!enabled || e.button !== 0) return
      // Let sticker placement clicks pass without starting a drag spin
      if ((e.target as HTMLElement)?.closest?.('[data-sticker-ui]')) return
      dragging.current = true
      last.current = { x: e.clientX, y: e.clientY }
      el.setPointerCapture(e.pointerId)
    }

    const onPointerMove = (e: PointerEvent) => {
      if (!dragging.current || !group.current || !enabled) return
      const dx = e.clientX - last.current.x
      const dy = e.clientY - last.current.y
      last.current = { x: e.clientX, y: e.clientY }

      const rotY = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        dx * 0.008,
      )
      const rotX = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(1, 0, 0),
        dy * 0.008,
      )
      group.current.quaternion.premultiply(rotY).premultiply(rotX)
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
