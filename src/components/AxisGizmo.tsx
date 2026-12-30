import { useEffect, useMemo, useRef, useLayoutEffect } from 'react'
import { gizmoTop } from '../lib/gizmoPlacement'
import type { RefObject } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { viewDirection } from '../lib/viewOrientation'
import type { ModelKind } from '../lib/loadModelGeometry'
import type { ResolvedTheme } from '../hooks/useTheme'

const AXES = [
  { label: 'X', color: '#d0473a', dir: new THREE.Vector3(1, 0, 0) },
  { label: 'Y', color: '#3f9a4a', dir: new THREE.Vector3(0, 1, 0) },
  { label: 'Z', color: '#3a6fd0', dir: new THREE.Vector3(0, 0, 1) },
] as const

const SHAFT = 0.78
const HEAD = 0.22
const LABEL_SIZE = 0.5

function labelTexture(text: string, color: string, textColor: string): THREE.CanvasTexture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = textColor
  ctx.font = `700 84px "IBM Plex Sans", system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, size / 2, size / 2 + 4)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function Axes({
  group,
  kind,
  textColor,
}: {
  group: RefObject<THREE.Group | null>
  kind: ModelKind
  textColor: string
}) {
  const root = useRef<THREE.Group>(null)
  const labels = useMemo(
    () => AXES.map((a) => labelTexture(a.label, a.color, textColor)),
    [textColor],
  )
  useEffect(() => () => labels.forEach((t) => t.dispose()), [labels])

  // Mirror the model's orientation every frame.
  useFrame(() => {
    if (root.current && group.current) root.current.quaternion.copy(group.current.quaternion)
  })

  // STL and 3MF are Z-up: the viewer stands them upright with the same turn about X.
  const fileRotation = kind === 'obj' ? 0 : -Math.PI / 2
  const up = new THREE.Vector3(0, 1, 0)

  return (
    <group ref={root}>
      <group rotation={[fileRotation, 0, 0]}>
        {AXES.map((a, i) => {
          const q = new THREE.Quaternion().setFromUnitVectors(up, a.dir)
          return (
            <group key={a.label} quaternion={q}>
              <mesh position={[0, SHAFT / 2, 0]}>
                <cylinderGeometry args={[0.035, 0.035, SHAFT, 12]} />
                <meshBasicMaterial color={a.color} />
              </mesh>
              <mesh position={[0, SHAFT + HEAD / 2, 0]}>
                <coneGeometry args={[0.09, HEAD, 16]} />
                <meshBasicMaterial color={a.color} />
              </mesh>
              <sprite position={[0, SHAFT + HEAD + 0.27, 0]} scale={[LABEL_SIZE, LABEL_SIZE, 1]}>
                <spriteMaterial map={labels[i]} depthTest={false} />
              </sprite>
            </group>
          )
        })}
      </group>
    </group>
  )
}

/**
 * Keeps the gizmo in the corner, lower only while a menu or the sticker bar
 * reaches into it.
 */
function useCornerUnlessBlocked() {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    const view = el?.parentElement
    if (!el || !view) return
    const place = () => {
      el.style.top = ''
      const corner = el.getBoundingClientRect()
      // Each menu title, not their row, which is as wide as the view once wrapped.
      const blockers = [...view.querySelectorAll('.menubar-entry, .sticker-bar')].map((b) =>
        b.getBoundingClientRect(),
      )
      const moved = gizmoTop(corner, blockers) - corner.top
      if (moved) el.style.top = `${el.offsetTop + moved}px`
    }
    // The stack of menus and bar changes height when the bar comes, goes or wraps.
    const resized = new ResizeObserver(place)
    resized.observe(view)
    const stack = view.querySelector('.viewer-top')
    if (stack) resized.observe(stack)
    place()
    return () => resized.disconnect()
  }, [])
  return ref
}

/**
 * X / Y / Z axes in the viewer's top-right corner. They turn with the model and show
 * the file's own axes (the printer's axes for STL and 3MF, where Z is up).
 */
export function AxisGizmo({
  group,
  kind,
  theme = 'light',
}: {
  group: RefObject<THREE.Group | null>
  kind: ModelKind
  /** In dark mode the letters take the 3D view's dark background color. */
  theme?: ResolvedTheme
}) {
  const camPos = useMemo(() => viewDirection().multiplyScalar(10), [])
  const box = useCornerUnlessBlocked()
  return (
    <div ref={box} className="axis-gizmo" aria-hidden="true">
      <Canvas
        orthographic
        camera={{ position: camPos.toArray(), zoom: 32, near: 0.1, far: 100 }}
        gl={{ antialias: true, alpha: true }}
        dpr={[1, 2]}
      >
        <Axes group={group} kind={kind} textColor={theme === 'dark' ? '#1b1916' : '#ffffff'} />
      </Canvas>
    </div>
  )
}
