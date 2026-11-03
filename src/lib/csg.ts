import * as THREE from 'three'
import { ADDITION, SUBTRACTION, Brush, Evaluator } from 'three-bvh-csg'

const evaluator = new Evaluator()
evaluator.useGroups = false
evaluator.attributes = ['position', 'normal']

function toBrush(geometry: THREE.BufferGeometry, matrix?: THREE.Matrix4): Brush {
  const prepared = geometry.index ? geometry.toNonIndexed() : geometry.clone()
  if (!prepared.getAttribute('normal')) prepared.computeVertexNormals()
  const brush = new Brush(prepared)
  if (matrix) {
    brush.applyMatrix4(matrix)
  }
  brush.updateMatrixWorld(true)
  return brush
}

function evaluate(
  a: THREE.BufferGeometry,
  b: THREE.BufferGeometry,
  operation: typeof ADDITION | typeof SUBTRACTION,
  bMatrix?: THREE.Matrix4,
): THREE.BufferGeometry {
  const brushA = toBrush(a)
  const brushB = toBrush(b, bMatrix)
  try {
    const result = evaluator.evaluate(brushA, brushB, operation)
    const geometry = result.geometry.clone()
    geometry.computeVertexNormals()
    geometry.computeBoundingBox()
    return geometry
  } finally {
    brushA.geometry.dispose()
    brushB.geometry.dispose()
  }
}

export function csgSubtract(
  a: THREE.BufferGeometry,
  b: THREE.BufferGeometry,
  bMatrix?: THREE.Matrix4,
): THREE.BufferGeometry {
  return evaluate(a, b, SUBTRACTION, bMatrix)
}

export function csgUnion(
  a: THREE.BufferGeometry,
  b: THREE.BufferGeometry,
  bMatrix?: THREE.Matrix4,
): THREE.BufferGeometry {
  return evaluate(a, b, ADDITION, bMatrix)
}
