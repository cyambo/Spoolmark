import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { bedPlacement } from '../lib/modelScale'
import { bedHolePolygon, segmentOutside, type Pt } from '../lib/bedHole'
import { plateTabOffset, plateTabSize, type BedTabLabel } from '../lib/bedTab'
import type { Vec3 } from '../lib/printOrientation'
import type { ResolvedTheme } from '../hooks/useTheme'

export type BedProps = {
  /** Build plate width × depth (mm). */
  bed: [number, number]
  /** Printable height (mm). */
  height: number
  /** Direction (file coordinates) printed facing up; null = the file's +Z. */
  printUp: Vec3 | null
  /** The printer, model and nozzle written on the plate's front tab; null = no tab. */
  tab?: BedTabLabel | null
  theme: ResolvedTheme
}

/** Grid spacing on the plate (mm); every fifth line is drawn stronger. */
const GRID_MM = 10

const COLORS = {
  light: { plate: '#d4ccbd', grid: '#bdb3a2', major: '#a89d8a', box: '#8a8172', text: '#3d372f' },
  // Lighter than the dark background (#1b1916) so the plate stands out from it.
  dark: { plate: '#5d554a', grid: '#6e665a', major: '#82796b', box: '#a39886', text: '#e6ddcc' },
} as const
const OVER_COLOR = '#d9822b'

/** Never hit by clicks: the model and stickers under the pointer get them. */
const noRaycast = () => null

const tmpNormal = new THREE.Vector3()
const tmpOrigin = new THREE.Vector3()

/**
 * The chosen printer's build plate, to scale, under the model as the slicer
 * places it (centred, on the model's lowest point in its print orientation),
 * and its build volume as a thin wireframe box. Drawn in the model's file
 * coordinates (mm), inside the model's group. The box turns orange when the
 * model doesn't fit. Seen from under the bed, the plate has a hole the shape
 * of the model's footprint, so its underside (and stickers placed there)
 * shows; from above it is whole.
 */
export function PrinterBed({
  geometry,
  bed,
  height,
  printUp,
  tab = null,
  theme,
}: BedProps & { geometry: THREE.BufferGeometry }) {
  const [w, d] = bed
  const place = useMemo(() => bedPlacement(geometry, printUp), [geometry, printUp])
  const over =
    place.size[0] > w + 0.01 || place.size[1] > d + 0.01 || place.size[2] > height + 0.01
  const c = COLORS[theme]

  const hole = useMemo(
    () => bedHolePolygon(geometry, printUp, place.center, [w, d]),
    [geometry, printUp, place.center, w, d],
  )

  const grid = useMemo(() => {
    const minor: Pt[][] = []
    const major: Pt[][] = []
    for (let i = 0, x = 0; x <= w / 2 + 1e-6; i++, x = i * GRID_MM) {
      for (const sx of x === 0 ? [0] : [x, -x]) {
        ;(i % 5 === 0 ? major : minor).push([[sx, -d / 2], [sx, d / 2]])
      }
    }
    for (let i = 0, y = 0; y <= d / 2 + 1e-6; i++, y = i * GRID_MM) {
      for (const sy of y === 0 ? [0] : [y, -y]) {
        ;(i % 5 === 0 ? major : minor).push([[-w / 2, sy], [w / 2, sy]])
      }
    }
    const make = (lines: Pt[][], cut: boolean) => {
      const pts: number[] = []
      for (const [a, b] of lines) {
        for (const [p, q] of cut ? segmentOutside(a!, b!, hole) : [[a!, b!]]) {
          pts.push(p[0], p[1], 0, q[0], q[1], 0)
        }
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
      return g
    }
    return {
      minor: make(minor, false),
      major: make(major, false),
      minorCut: make(minor, true),
      majorCut: make(major, true),
    }
  }, [w, d, hole])
  useEffect(
    () => () => {
      for (const g of Object.values(grid)) g.dispose()
    },
    [grid],
  )

  // The plate seen from below: the hole cut out of it.
  const holedPlate = useMemo(() => {
    const s = new THREE.Shape([
      new THREE.Vector2(-w / 2, -d / 2),
      new THREE.Vector2(w / 2, -d / 2),
      new THREE.Vector2(w / 2, d / 2),
      new THREE.Vector2(-w / 2, d / 2),
    ])
    if (hole.length >= 3) s.holes.push(new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y))))
    return new THREE.ShapeGeometry(s)
  }, [w, d, hole])
  useEffect(() => () => holedPlate.dispose(), [holedPlate])

  // Show the whole plate from above and the holed one from below. The view
  // turns the model group, not the camera, so check each frame which side of
  // the plate the camera is on.
  const aboveRef = useRef<THREE.Group>(null)
  const belowRef = useRef<THREE.Group>(null)
  useFrame(({ camera }) => {
    const above = aboveRef.current
    const below = belowRef.current
    if (!above || !below) return
    tmpNormal.set(0, 0, 1).transformDirection(above.matrixWorld)
    tmpOrigin.setFromMatrixPosition(above.matrixWorld)
    const fromBelow = tmpNormal.dot(tmpOrigin.subVectors(camera.position, tmpOrigin)) < 0
    above.visible = !fromBelow
    below.visible = fromBelow
  })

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
        <group ref={aboveRef}>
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
        </group>
        <group ref={belowRef} visible={false}>
          <mesh geometry={holedPlate} position={[0, 0, -gap * 2]} raycast={noRaycast} receiveShadow>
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
          <lineSegments geometry={grid.minorCut} position={[0, 0, -gap]} raycast={noRaycast}>
            <lineBasicMaterial color={c.grid} />
          </lineSegments>
          <lineSegments geometry={grid.majorCut} position={[0, 0, -gap]} raycast={noRaycast}>
            <lineBasicMaterial color={c.major} />
          </lineSegments>
        </group>
        {tab && <PlateTab bed={bed} label={tab} color={c.plate} textColor={c.text} z={-gap * 2} />}
        <lineSegments geometry={box} position={[0, 0, -gap * 2]} raycast={noRaycast}>
          <lineBasicMaterial color={over ? OVER_COLOR : c.box} transparent opacity={over ? 1 : 0.8} />
        </lineSegments>
      </group>
    </group>
  )
}

/** Canvas pixels per mm of tab, capped so a big bed doesn't make a huge texture. */
const TAB_TEXTURE_WIDTH = 1024

/**
 * The trapezoidal tab on the plate's front edge (the slicer's front is -Y),
 * towards the right, the plate's colour, with the printer's name, model and
 * nozzle printed on it. The text reads from the front with the plate's back as up.
 */
function PlateTab({
  bed,
  label,
  color,
  textColor,
  z,
}: {
  bed: [number, number]
  label: BedTabLabel
  color: string
  textColor: string
  z: number
}) {
  const [w, d] = bed
  // On the front edge (-Y, the bottom in the top view), near the right
  // corner like the tabs on many real plates.
  const edge = d / 2
  const { width, depth } = plateTabSize(w, d)
  const x = plateTabOffset(w, width)
  // Narrower at the outer edge than at the plate, like a real plate's tab.
  const inset = depth * 0.5
  const outer = width - 2 * inset
  const textWidth = outer * 0.96
  const textDepth = depth * 0.86
  // The label is a new object each render: key the texture on its text.
  const { brand, model, nozzle } = label

  const shape = useMemo(() => {
    // Runs 1 mm under the plate's edge so no seam shows, rounded at the outer corners.
    const r = depth * 0.25
    const x0 = width / 2
    const x1 = outer / 2
    const y0 = -edge + 1
    const yb = -edge
    const y1 = -edge - depth
    // Unit vector along the slanted side, from the outer corner back toward the plate.
    const len = Math.hypot(x0 - x1, y1 - yb)
    const ux = (x0 - x1) / len
    const uy = (yb - y1) / len
    const s = new THREE.Shape()
    s.moveTo(-x0, y0)
    s.lineTo(-x0, yb)
    s.lineTo(-x1 - ux * r, y1 + uy * r)
    s.quadraticCurveTo(-x1, y1, -x1 + r, y1)
    s.lineTo(x1 - r, y1)
    s.quadraticCurveTo(x1, y1, x1 + ux * r, y1 + uy * r)
    s.lineTo(x0, yb)
    s.lineTo(x0, y0)
    s.closePath()
    return new THREE.ShapeGeometry(s, 8)
  }, [width, outer, depth, edge])
  useEffect(() => () => shape.dispose(), [shape])

  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = TAB_TEXTURE_WIDTH
    canvas.height = Math.round((TAB_TEXTURE_WIDTH * textDepth) / textWidth)
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 8
    drawTabText(canvas, { brand, model, nozzle }, textColor)
    return tex
  }, [textWidth, textDepth, brand, model, nozzle, textColor])
  useEffect(() => {
    // The UI font may still be loading the first time: draw again once it is.
    let live = true
    document.fonts?.ready.then(() => {
      if (!live) return
      drawTabText(texture.image as HTMLCanvasElement, { brand, model, nozzle }, textColor)
      texture.needsUpdate = true
    })
    return () => {
      live = false
      texture.dispose()
    }
  }, [texture, brand, model, nozzle, textColor])

  return (
    <group position={[x, 0, z]}>
      <mesh geometry={shape} raycast={noRaycast} receiveShadow>
        <meshStandardMaterial
          color={color}
          roughness={0.9}
          metalness={0}
          side={THREE.DoubleSide}
          polygonOffset
          polygonOffsetFactor={1}
          polygonOffsetUnits={1}
        />
      </mesh>
      <mesh position={[0, -edge - depth * 0.5, 0]} raycast={noRaycast}>
        <planeGeometry args={[textWidth, textDepth]} />
        <meshBasicMaterial map={texture} transparent depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  )
}

/**
 * Writes the tab's one line centred on a clear canvas: the maker in a regular
 * weight, the model in bold and the nozzle in a thin weight, shrunk together
 * to fit the width.
 */
function drawTabText(canvas: HTMLCanvasElement, label: BedTabLabel, color: string) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { width: cw, height: ch } = canvas
  ctx.clearRect(0, 0, cw, ch)
  const parts = [
    { text: label.brand, weight: 500 },
    { text: label.model, weight: 700 },
    { text: label.nozzle, weight: 300 },
  ].filter((p) => p.text)
  const font = (weight: number, px: number) => `${weight} ${px}px "Sora Variable", system-ui, sans-serif`
  const measure = (px: number) => {
    const widths = parts.map((p) => {
      ctx.font = font(p.weight, px)
      return ctx.measureText(p.text).width
    })
    // A space's width at the bold weight between each part.
    ctx.font = font(700, px)
    const space = ctx.measureText(' ').width
    return { widths, space, total: widths.reduce((a, w) => a + w, 0) + space * (parts.length - 1) }
  }
  // Most of the tab's height: the tab is only as deep as the line needs.
  let size = ch * 0.62
  let m = measure(size)
  if (m.total > cw * 0.98) {
    size *= (cw * 0.98) / m.total
    m = measure(size)
  }
  ctx.fillStyle = color
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  let x = (cw - m.total) / 2
  for (const [i, p] of parts.entries()) {
    ctx.font = font(p.weight, size)
    ctx.fillText(p.text, x, ch / 2)
    x += m.widths[i] + m.space
  }
}
