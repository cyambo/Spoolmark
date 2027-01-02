import { useEffect, useMemo, useRef } from 'react'
import { invalidate, useFrame, useThree } from '@react-three/fiber'
import { Html, Line } from '@react-three/drei'
import * as THREE from 'three'
import { distanceLabel } from '../lib/measure'
import { sliceOutline } from '../lib/sliceOutline'
import type { Vec3 } from '../lib/printOrientation'

/** Hide everything above `height` (mm along `up`, file coordinates): the layer preview. */
export function LayerClip({
  geometry,
  up,
  height,
}: {
  geometry: THREE.BufferGeometry
  up: Vec3
  height: number
}) {
  const anchor = useRef<THREE.Group>(null)
  const plane = useRef(new THREE.Plane())
  const get = useThree((state) => state.get)
  useEffect(
    () => () => {
      get().gl.clippingPlanes = []
      invalidate()
    },
    [get],
  )
  useEffect(() => invalidate(), [up, height])
  const triangles = useMemo(
    () => (geometry.index ? geometry.toNonIndexed() : geometry).getAttribute('position').array,
    [geometry],
  )
  // The layer's own outline, just under the cut so it isn't clipped away.
  const outline = useMemo(() => {
    const g = new THREE.BufferGeometry()
    const points = sliceOutline(triangles, up, height - 0.01)
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
    return g
  }, [triangles, up, height])
  useEffect(() => () => outline.dispose(), [outline])
  // The cut opens the model up: draw inside faces too, and put them back after.
  const opened = useRef(new Set<THREE.Material>())
  useEffect(() => {
    const materials = opened.current
    return () => {
      for (const m of materials) m.side = THREE.FrontSide
      materials.clear()
    }
  }, [])
  // Clipping is in world space, and the view turns the model: follow it.
  useFrame((state) => {
    const g = anchor.current
    if (!g) return
    plane.current.normal.set(-up[0], -up[1], -up[2]).normalize()
    plane.current.constant = height
    plane.current.applyMatrix4(g.matrixWorld)
    state.gl.clippingPlanes = [plane.current]
    g.parent?.traverse((node) => {
      const material = (node as THREE.Mesh).material
      if (!material || Array.isArray(material) || material.side !== THREE.FrontSide) return
      material.side = THREE.DoubleSide
      material.needsUpdate = true
      opened.current.add(material)
    })
  })
  return (
    <group ref={anchor}>
      <lineSegments geometry={outline} raycast={() => undefined}>
        <lineBasicMaterial color="#d9480f" />
      </lineSegments>
    </group>
  )
}

/** The points of a measurement and, between two, the distance. */
export function MeasureMarks({ points }: { points: readonly Vec3[] }) {
  const [a, b] = points
  const middle = a && b && (a.map((v, i) => (v + b[i]!) / 2) as Vec3)
  return (
    <>
      {points.map((p, i) => (
        <mesh key={i} position={p} raycast={() => undefined} renderOrder={1000}>
          <sphereGeometry args={[0.6, 12, 8]} />
          <meshBasicMaterial color="#d9480f" depthTest={false} />
        </mesh>
      ))}
      {a && b && middle && (
        <>
          <Line points={[a, b]} color="#d9480f" lineWidth={2} depthTest={false} renderOrder={999} />
          <Html position={middle} center>
            <span className="measure-label" role="status">
              {distanceLabel(a, b)}
            </span>
          </Html>
        </>
      )}
    </>
  )
}
