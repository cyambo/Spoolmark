import { useMemo } from 'react'
import * as THREE from 'three'
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js'
import { LOGO_PATH } from '../lib/brandLogo'

/** Height of the logo in scene units (sized to leave room for the hint below it). */
const SIZE = 26
const DEPTH = 5

/**
 * The Spoolmark logo as a solid, lying on the top face of the empty scene
 * before a model is loaded, so it reads upright in the top view the scene
 * opens in. Built from the same outline as the sidebar logo.
 */
export function EmptySceneLogo({ color }: { color: string }) {
  const geometry = useMemo(() => {
    const svg = new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${LOGO_PATH}"/></svg>`)
    const shapes = svg.paths.flatMap((p) => SVGLoader.createShapes(p))
    const geo = new THREE.ExtrudeGeometry(shapes, {
      depth: DEPTH,
      bevelEnabled: true,
      bevelThickness: 1,
      bevelSize: 1,
      bevelSegments: 2,
      curveSegments: 24,
    })
    geo.computeBoundingBox()
    const box = geo.boundingBox!
    const scale = SIZE / (box.max.y - box.min.y)
    // SVG y runs down; turn it over (a 180° turn about x, which keeps faces outward) and centre it.
    geo.center()
    geo.scale(scale, -scale, -scale)
    geo.computeVertexNormals()
    return geo
  }, [])

  return (
    // Face up (+Y), with the logo's top toward the back (-Z): screen-up in the top view.
    <mesh geometry={geometry} rotation={[-Math.PI / 2, 0, 0]} castShadow receiveShadow>
      <meshStandardMaterial color={color} roughness={0.6} />
    </mesh>
  )
}
