import { useEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { Canvas, invalidate, useFrame } from '@react-three/fiber'
import type { ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import {
  applyDragRotation,
  cancelViewTween,
  cubeRegion,
  orientationFacing,
  startViewTween,
  viewDirection,
} from '../lib/viewOrientation'
import { fileToDisplayDir, type ModelKind } from '../lib/loadModelGeometry'
import type { ResolvedTheme } from '../hooks/useTheme'

/** BoxGeometry material order: +X, -X, +Y, -Y, +Z, -Z. */
const FACE_LABELS = ['Right', 'Left', 'Top', 'Bottom', 'Front', 'Back'] as const
/** Turn the Top/Bottom labels so they read upright from the default tilted view. */
const FACE_LABEL_ROTATION = [0, 0, 0, 0, 0, 0]

const AXES = [
  { label: 'X', color: '#d0473a', file: [1, 0, 0] },
  { label: 'Y', color: '#3f9a4a', file: [0, 1, 0] },
  { label: 'Z', color: '#3a6fd0', file: [0, 0, 1] },
] as const

/** An axis runs from the cube's shared corner along an edge and a little past it. */
const SHAFT = 1.16
const HEAD = 0.16
const LABEL_SIZE = 0.26
/** The axes sit just outside the cube's edges, so the faces don't swallow them. */
const AXIS_OFFSET = 0.53

const BAND = 0.2
const CLICK_SLOP_PX = 4
const DRAG_SPEED = 0.014

function labelTexture(text: string, rotation: number): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#f4efe6'
  ctx.fillRect(0, 0, size, size)
  ctx.strokeStyle = '#d2c9b8'
  ctx.lineWidth = 6
  ctx.strokeRect(3, 3, size - 6, size - 6)
  ctx.fillStyle = '#1c1915'
  ctx.font = `600 ${text.length > 5 ? 50 : 58}px "Sora Variable", system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, size / 2, size / 2)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  tex.center.set(0.5, 0.5)
  tex.rotation = rotation
  return tex
}

function axisLabelTexture(text: string, color: string, textColor: string): THREE.CanvasTexture {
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

/**
 * The file's own X / Y / Z (the printer's axes for STL and 3MF, where Z is up),
 * starting at the cube corner from which all three run along an edge.
 */
function Axes({ kind, textColor }: { kind: ModelKind; textColor: string }) {
  const labels = useMemo(
    () => AXES.map((a) => axisLabelTexture(a.label, a.color, textColor)),
    [textColor],
  )
  useEffect(() => () => labels.forEach((t) => t.dispose()), [labels])

  const dirs = AXES.map((a) => new THREE.Vector3(...fileToDisplayDir([...a.file], kind)))
  const origin = dirs.reduce((sum, d) => sum.addScaledVector(d, -AXIS_OFFSET), new THREE.Vector3())
  const up = new THREE.Vector3(0, 1, 0)

  return (
    <group position={origin}>
      {AXES.map((a, i) => (
        <group key={a.label} quaternion={new THREE.Quaternion().setFromUnitVectors(up, dirs[i]!)}>
          <mesh position={[0, SHAFT / 2, 0]}>
            <cylinderGeometry args={[0.022, 0.022, SHAFT, 12]} />
            <meshBasicMaterial color={a.color} />
          </mesh>
          <mesh position={[0, SHAFT + HEAD / 2, 0]}>
            <coneGeometry args={[0.06, HEAD, 16]} />
            <meshBasicMaterial color={a.color} />
          </mesh>
          <sprite position={[0, SHAFT + HEAD + 0.13, 0]} scale={[LABEL_SIZE, LABEL_SIZE, 1]}>
            <spriteMaterial map={labels[i]} alphaTest={0.5} />
          </sprite>
        </group>
      ))}
    </group>
  )
}

/** Box covering one face center, edge strip or corner of the unit cube. */
function regionBox(dir: THREE.Vector3): { position: THREE.Vector3; size: THREE.Vector3 } {
  const inner = 1 - 2 * BAND
  const pad = 0.012
  const axis = (d: number) =>
    d === 0 ? { c: 0, s: inner } : { c: d * (0.5 - BAND / 2 + pad / 2), s: BAND + pad }
  const x = axis(dir.x)
  const y = axis(dir.y)
  const z = axis(dir.z)
  return {
    position: new THREE.Vector3(x.c, y.c, z.c),
    size: new THREE.Vector3(x.s, y.s, z.s),
  }
}

function CubeScene({
  group,
  kind,
  textColor,
  hover,
  onHover,
  onPress,
}: {
  group: RefObject<THREE.Group | null>
  kind: ModelKind
  textColor: string
  hover: THREE.Vector3 | null
  onHover: (dir: THREE.Vector3 | null) => void
  onPress: (dir: THREE.Vector3) => void
}) {
  const cube = useRef<THREE.Group>(null)
  const materials = useMemo(
    () =>
      FACE_LABELS.map(
        (label, i) =>
          new THREE.MeshStandardMaterial({
            map: labelTexture(label, FACE_LABEL_ROTATION[i]!),
            roughness: 0.85,
          }),
      ),
    [],
  )
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), [])

  useEffect(
    () => () => {
      for (const m of materials) {
        m.map?.dispose()
        m.dispose()
      }
      edges.dispose()
    },
    [materials, edges],
  )

  // Mirror the model's orientation on every frame drawn.
  useFrame(() => {
    if (cube.current && group.current) cube.current.quaternion.copy(group.current.quaternion)
  })

  const regionAt = (e: ThreeEvent<PointerEvent>) => {
    if (!cube.current || !e.face) return null
    const local = cube.current.worldToLocal(e.point.clone())
    return cubeRegion(local, e.face.normal, BAND)
  }

  const highlight = hover ? regionBox(hover) : null

  return (
    <group ref={cube}>
      <mesh
        material={materials}
        onPointerMove={(e) => {
          e.stopPropagation()
          const dir = regionAt(e)
          if (dir && (!hover || !dir.equals(hover))) onHover(dir)
        }}
        onPointerOut={() => onHover(null)}
        onPointerDown={(e) => {
          const dir = regionAt(e)
          if (dir) onPress(dir)
        }}
      >
        <boxGeometry args={[1, 1, 1]} />
      </mesh>
      <lineSegments geometry={edges}>
        <lineBasicMaterial color="#9b917f" />
      </lineSegments>
      <Axes kind={kind} textColor={textColor} />
      {highlight && (
        <mesh position={highlight.position} raycast={() => null}>
          <boxGeometry args={[highlight.size.x, highlight.size.y, highlight.size.z]} />
          <meshBasicMaterial color="#c45c26" transparent opacity={0.45} depthWrite={false} />
        </mesh>
      )}
    </group>
  )
}

/**
 * Orientation cube in the viewer's bottom-left corner, with the file's X / Y / Z
 * axes on it. It turns with the model: drag it to rotate the view, click a face,
 * edge or corner to look straight at it.
 */
export function ViewCube({
  group,
  kind,
  theme = 'light',
}: {
  group: RefObject<THREE.Group | null>
  kind: ModelKind
  /** In dark mode the axis letters take the 3D view's dark background color. */
  theme?: ResolvedTheme
}) {
  const [hover, setHover] = useState<THREE.Vector3 | null>(null)
  const pressed = useRef<THREE.Vector3 | null>(null)
  const drag = useRef<{ x: number; y: number; moved: number } | null>(null)
  const camPos = useMemo(() => viewDirection().multiplyScalar(10), [])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    // The cube mesh's own pointerdown (R3F) has already run and set `pressed`.
    drag.current = { x: e.clientX, y: e.clientY, moved: 0 }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (group.current) cancelViewTween(group.current)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || !group.current) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    d.x = e.clientX
    d.y = e.clientY
    d.moved += Math.abs(dx) + Math.abs(dy)
    if (d.moved > CLICK_SLOP_PX && hover) setHover(null)
    if (d.moved > CLICK_SLOP_PX) {
      applyDragRotation(group.current.quaternion, dx, dy, DRAG_SPEED)
      invalidate()
    }
  }

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    drag.current = null
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    if (d && d.moved <= CLICK_SLOP_PX && pressed.current && group.current) {
      startViewTween(group.current, orientationFacing(pressed.current))
      invalidate()
    }
    pressed.current = null
  }

  return (
    <div
      className="view-cube"
      title="Drag to rotate · click a face, edge or corner to snap the view"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <Canvas
        frameloop="demand"
        orthographic
        camera={{ position: camPos.toArray(), zoom: 64, near: 0.1, far: 100 }}
        gl={{ antialias: true, alpha: true }}
        dpr={[1, 2]}
        style={{ cursor: hover ? 'pointer' : 'grab' }}
      >
        <ambientLight intensity={1.6} />
        <directionalLight position={[3, 6, 8]} intensity={1.4} />
        <CubeScene
          group={group}
          kind={kind}
          textColor={theme === 'dark' ? '#1b1916' : '#ffffff'}
          hover={hover}
          onHover={(dir) => {
            if (!drag.current) setHover(dir)
          }}
          onPress={(dir) => {
            pressed.current = dir
          }}
        />
      </Canvas>
    </div>
  )
}
