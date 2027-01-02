import { useEffect, useEffectEvent, useMemo, useRef, useState, type RefObject } from 'react'
import * as THREE from 'three'
import { addAfterEffect, invalidate, useThree } from '@react-three/fiber'
import type { Sticker } from '../types'
import {
  resized,
  scaleFactor,
  stickerHandleShape,
  turnAngle,
  turned,
  TURN_SNAP_DEG,
  type SurfacePoint,
} from '../lib/stickerHandles'

/** How far past the sticker's top edge the rotate knob sits (screen px). */
const STALK_PX = 28

export type StickerHandleEdits = {
  /** A drag is about to start: remember this state for undo. */
  onStart: () => void
  onChange: (id: string, patch: Partial<Sticker>) => void
}

type Screen = { x: number; y: number; back: boolean }

const SVG_NS = 'http://www.w3.org/2000/svg'

/** One sticker's outline, knob stalk and handles, not yet placed. */
function handleDrawing(): SVGGElement {
  const g = document.createElementNS(SVG_NS, 'g')
  const add = (tag: string, cls: string, title?: string) => {
    const el = document.createElementNS(SVG_NS, tag)
    el.setAttribute('class', cls)
    if (title) el.appendChild(document.createElementNS(SVG_NS, 'title')).textContent = title
    g.appendChild(el)
    return el
  }
  add('path', 'sticker-outline-back')
  add('path', 'sticker-outline')
  add('path', 'sticker-stalk')
  for (let i = 0; i < 4; i++) {
    const corner = add('circle', 'sticker-handle sticker-handle-scale off', 'Drag to resize')
    corner.setAttribute('data-corner', String(i))
    corner.setAttribute('r', '6')
  }
  add('circle', 'sticker-handle sticker-handle-turn off', `Drag to rotate (Shift: ${TURN_SNAP_DEG}° steps)`).setAttribute('r', '7')
  return g
}

/**
 * Keeps one selected sticker's handle drawing on it as the view turns, and
 * resizes or rotates it as a handle is dragged (the rest of the selection
 * follows by the same factor or angle). Goes inside the group that holds the
 * model, so its space is the model's.
 */
export function StickerHandles({
  geometry,
  sticker,
  layer,
  onStart,
  onChange,
}: StickerHandleEdits & {
  geometry: THREE.BufferGeometry
  sticker: Sticker
  layer: RefObject<SVGSVGElement | null>
}) {
  const group = useRef<THREE.Group>(null)
  const [drawing] = useState(handleDrawing)
  const camera = useThree((s) => s.camera)
  const canvas = useThree((s) => s.gl.domElement)

  const { position, normal, rotation, width, height, mapping, wrapDeg, noWrapBack, mode, raiseMm, insetMm } =
    sticker
  const shape = useMemo(
    () =>
      stickerHandleShape(geometry, {
        position,
        normal,
        rotation,
        width,
        height,
        mapping,
        wrapDeg,
        noWrapBack,
        mode,
        raiseMm,
        insetMm,
      }),
    [geometry, position, normal, rotation, width, height, mapping, wrapDeg, noWrapBack, mode, raiseMm, insetMm],
  )

  /** A model point in the view's pixels, and whether its surface faces away. */
  const toScreen = (p: SurfacePoint): Screen => {
    const model = group.current!.matrixWorld
    const world = p.point.clone().applyMatrix4(model)
    const facing = p.normal.clone().transformDirection(model).dot(camera.position.clone().sub(world))
    const ndc = world.project(camera)
    return {
      x: ((ndc.x + 1) / 2) * canvas.clientWidth,
      y: ((1 - ndc.y) / 2) * canvas.clientHeight,
      back: facing < 0,
    }
  }

  const draw = useEffectEvent(() => {
    const svg = drawing
    if (!svg.isConnected || !group.current) return
    group.current.updateWorldMatrix(true, false)
    const points = shape.outline.map((p) => p && toScreen(p))
    let front = ''
    let back = ''
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length]
      if (!a || !b) return
      const line = `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`
      if (a.back || b.back) back += line
      else front += line
    })
    svg.querySelector('.sticker-outline')!.setAttribute('d', front)
    svg.querySelector('.sticker-outline-back')!.setAttribute('d', back)
    const place = (el: Element, at: { x: number; y: number; back: boolean } | null) => {
      el.classList.toggle('off', !at)
      if (!at) return
      el.classList.toggle('back', at.back)
      el.setAttribute('cx', at.x.toFixed(1))
      el.setAttribute('cy', at.y.toFixed(1))
    }
    svg.querySelectorAll('.sticker-handle-scale').forEach((el, i) => {
      const corner = shape.corners[i]
      place(el, corner ? toScreen(corner) : null)
    })
    let knob: Screen | null = null
    let stalk = ''
    if (shape.top) {
      const at = toScreen(shape.top.at)
      const below = toScreen(shape.top.below)
      const dx = at.x - below.x
      const dy = at.y - below.y
      const length = Math.hypot(dx, dy)
      knob = {
        x: at.x + (length > 0.5 ? dx / length : 0) * STALK_PX,
        y: at.y + (length > 0.5 ? dy / length : -1) * STALK_PX,
        back: at.back,
      }
      stalk = `M${at.x.toFixed(1)} ${at.y.toFixed(1)}L${knob.x.toFixed(1)} ${knob.y.toFixed(1)}`
    }
    svg.querySelector('.sticker-stalk')!.setAttribute('d', stalk)
    place(svg.querySelector('.sticker-handle-turn')!, knob)
  })

  // After each frame the view draws, so the handles turn with the model.
  useEffect(() => {
    layer.current?.appendChild(drawing)
    const stop = addAfterEffect(() => draw())
    return () => {
      stop()
      drawing.remove()
    }
  }, [layer, drawing])
  useEffect(() => invalidate(), [shape])

  const startDrag = useEffectEvent((e: PointerEvent) => {
    const handle = (e.target as Element).closest('.sticker-handle')
    if (!handle || e.button !== 0 || !group.current) return
    e.preventDefault()
    e.stopPropagation()
    const el = handle as SVGElement
    const turning = el.classList.contains('sticker-handle-turn')
    const start = { id: sticker.id, width: sticker.width, height: sticker.height, rotation: sticker.rotation }
    const at = (ev: PointerEvent) => {
      const rect = canvas.getBoundingClientRect()
      return { x: ev.clientX - rect.left, y: ev.clientY - rect.top }
    }
    /** The pointer's ray in model coordinates. */
    const ray = (p: { x: number; y: number }) => {
      const ndc = new THREE.Vector2((p.x / canvas.clientWidth) * 2 - 1, 1 - (p.y / canvas.clientHeight) * 2)
      const caster = new THREE.Raycaster()
      caster.setFromCamera(ndc, camera)
      return caster.ray.applyMatrix4(group.current!.matrixWorld.clone().invert())
    }
    const from = at(e)
    const fromRay = ray(from)
    const centerPoint = new THREE.Vector3(...sticker.position)
    const centerNormal = new THREE.Vector3(...sticker.normal)
    const center = toScreen({ point: centerPoint, normal: centerNormal })

    el.setPointerCapture(e.pointerId)
    onStart()
    const move = (ev: PointerEvent) => {
      const to = at(ev)
      if (turning) {
        let by = turnAngle(centerPoint, centerNormal, fromRay, ray(to))
        // Seen edge on: go by the angle round the center on screen.
        if (by === null) {
          by =
            Math.atan2(from.y - center.y, from.x - center.x) - Math.atan2(to.y - center.y, to.x - center.x)
        }
        onChange(start.id, { rotation: turned(start.rotation, by, ev.shiftKey) })
      } else {
        onChange(start.id, resized(start.width, start.height, scaleFactor(center, from, to)))
      }
    }
    const end = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('lostpointercapture', end)
      window.removeEventListener('keydown', onKey, true)
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      // Esc ends the drag only, not whatever else Esc does on the page.
      ev.stopPropagation()
      end()
      el.releasePointerCapture(e.pointerId)
      onChange(
        start.id,
        turning ? { rotation: start.rotation } : { width: start.width, height: start.height },
      )
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('lostpointercapture', end)
    window.addEventListener('keydown', onKey, true)
  })

  useEffect(() => {
    const svg = drawing
    const down = (e: PointerEvent) => startDrag(e)
    // The wheel over a handle zooms the view, as it does beside it.
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      canvas.dispatchEvent(new WheelEvent('wheel', e))
    }
    svg.addEventListener('pointerdown', down)
    svg.addEventListener('wheel', wheel, { passive: false })
    return () => {
      svg.removeEventListener('pointerdown', down)
      svg.removeEventListener('wheel', wheel)
    }
  }, [drawing, canvas])

  return <group ref={group} />
}
