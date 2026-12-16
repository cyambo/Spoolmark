import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { bedPlacement } from '../lib/modelScale'
import type { Vec3 } from '../lib/printOrientation'
import type { ResolvedTheme } from '../hooks/useTheme'

export type BedProps = {
  /** Build plate width × depth (mm). */
  bed: [number, number]
  /** Printable height (mm). */
  height: number
  /** Direction (file coordinates) printed facing up; null = the file's +Z. */
  printUp: Vec3 | null
  theme: ResolvedTheme
}

/** Grid spacing on the plate (mm); every fifth line is drawn stronger. */
const GRID_MM = 10

const COLORS = {
  light: { plate: '#d4ccbd', grid: '#bdb3a2', major: '#a89d8a', box: '#8a8172' },
  dark: { plate: '#2e2a25', grid: '#3b3630', major: '#4a443c', box: '#7d7366' },
} as const
const OVER_COLOR = '#d9822b'

/** Never hit by clicks: the model and stickers under the pointer get them. */
const noRaycast = () => null

/**
 * The chosen printer's build plate, to scale, under the model as the slicer
 * places it (centred, on the model's lowest point in its print orientation),
 * and its build volume as a thin wireframe box. Drawn in the model's file
 * coordinates (mm), inside the model's group. The box turns orange when the
 * model doesn't fit.
 */
export function PrinterBed({
  geometry,
  bed,
  height,
  printUp,
  theme,
}: BedProps & { geometry: THREE.BufferGeometry }) {
  const [w, d] = bed
  const place = useMemo(() => bedPlacement(geometry, printUp), [geometry, printUp])
  const over =
    place.size[0] > w + 0.01 || place.size[1] > d + 0.01 || place.size[2] > height + 0.01
  const c = COLORS[theme]

  const grid = useMemo(() => {
    const minor: number[] = []
    const major: number[] = []
    for (let i = 0, x = 0; x <= w / 2 + 1e-6; i++, x = i * GRID_MM) {
      for (const sx of x === 0 ? [0] : [x, -x]) {
        ;(i % 5 === 0 ? major : minor).push(sx, -d / 2, 0, sx, d / 2, 0)
      }
    }
    for (let i = 0, y = 0; y <= d / 2 + 1e-6; i++, y = i * GRID_MM) {
      for (const sy of y === 0 ? [0] : [y, -y]) {
        ;(i % 5 === 0 ? major : minor).push(-w / 2, sy, 0, w / 2, sy, 0)
      }
    }
    const make = (pts: number[]) => {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
      return g
    }
    return { minor: make(minor), major: make(major) }
  }, [w, d])
  useEffect(
    () => () => {
      grid.minor.dispose()
      grid.major.dispose()
    },
    [grid],
  )

  const box = useMemo(() => {
    const b = new THREE.BoxGeometry(w, d, height)
    b.translate(0, 0, height / 2)
    const edges = new THREE.EdgesGeometry(b)
    b.dispose()
    return edges
  }, [w, d, height])
  useEffect(() => () => box.dispose(), [box])

  // A hair under the model's lowest point so its underside doesn't flicker.
  const gap = Math.max(0.05, Math.max(...place.size) * 0.002)

  return (
    <group quaternion={place.rotation}>
      <group position={[place.center[0], place.center[1], place.floorZ]}>
        <mesh position={[0, 0, -gap * 2]} raycast={noRaycast} receiveShadow>
          <planeGeometry args={[w, d]} />
          <meshStandardMaterial
            color={c.plate}
            roughness={0.9}
            metalness={0}
            side={THREE.DoubleSide}
            polygonOffset
            polygonOffsetFactor={1}
            polygonOffsetUnits={1}
          />
        </mesh>
        <lineSegments geometry={grid.minor} position={[0, 0, -gap]} raycast={noRaycast}>
          <lineBasicMaterial color={c.grid} />
        </lineSegments>
        <lineSegments geometry={grid.major} position={[0, 0, -gap]} raycast={noRaycast}>
          <lineBasicMaterial color={c.major} />
        </lineSegments>
        <lineSegments geometry={box} position={[0, 0, -gap * 2]} raycast={noRaycast}>
          <lineBasicMaterial color={over ? OVER_COLOR : c.box} transparent opacity={over ? 1 : 0.8} />
        </lineSegments>
      </group>
    </group>
  )
}
