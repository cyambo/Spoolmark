import * as THREE from 'three'

export const SPIRAL_RADIUS = 8
export const SPIRAL_HEIGHT = 34
export const SPIRAL_AMP = 2.2
export const SPIRAL_LOBES = 3
export const SPIRAL_TURNS = 1.5

export function spiralRadius(theta: number, v: number, radius = SPIRAL_RADIUS, amp = SPIRAL_AMP) {
  return radius + amp * Math.cos(SPIRAL_LOBES * theta - 2 * Math.PI * SPIRAL_TURNS * v)
}

/** Helically fluted cylinder — a twisted spiral column. */
export function twistedSpiralCylinder(
  radialSegs = 64,
  heightSegs = 48,
): THREE.BufferGeometry {
  const positions: number[] = []
  const indices: number[] = []
  const cols = radialSegs + 1

  for (let j = 0; j <= heightSegs; j++) {
    const v = j / heightSegs
    const y = (v - 0.5) * SPIRAL_HEIGHT
    for (let i = 0; i <= radialSegs; i++) {
      const theta = (i / radialSegs) * Math.PI * 2
      const r = spiralRadius(theta, v)
      positions.push(r * Math.cos(theta), y, r * Math.sin(theta))
    }
  }

  for (let j = 0; j < heightSegs; j++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = j * cols + i
      const b = a + 1
      const c = a + cols + 1
      const d = a + cols
      indices.push(a, d, c, a, c, b)
    }
  }

  const bottomCenter = positions.length / 3
  positions.push(0, -SPIRAL_HEIGHT / 2, 0)
  for (let i = 0; i < radialSegs; i++) {
    indices.push(bottomCenter, i + 1, i)
  }

  const topCenter = positions.length / 3
  positions.push(0, SPIRAL_HEIGHT / 2, 0)
  const topRow = heightSegs * cols
  for (let i = 0; i < radialSegs; i++) {
    indices.push(topCenter, topRow + i, topRow + i + 1)
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  return geometry
}
