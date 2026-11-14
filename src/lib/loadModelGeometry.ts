import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export type ModelKind = 'stl' | 'obj'

export function detectModelKind(name: string | null | undefined): ModelKind | null {
  if (!name) return null
  const lower = name.toLowerCase()
  if (lower.endsWith('.stl')) return 'stl'
  if (lower.endsWith('.obj')) return 'obj'
  return null
}

export function isSupportedModelFile(file: File): boolean {
  return detectModelKind(file.name) != null
}

/**
 * Load an STL or OBJ from a blob/object URL into a single BufferGeometry.
 * OBJ groups with multiple meshes are merged.
 */
export async function loadModelGeometry(
  url: string,
  kind: ModelKind,
): Promise<THREE.BufferGeometry> {
  if (kind === 'obj') {
    const loader = new OBJLoader()
    const group = await loader.loadAsync(url)
    const geos: THREE.BufferGeometry[] = []
    group.updateMatrixWorld(true)
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh || !mesh.geometry) return
      const g = mesh.geometry.clone()
      g.applyMatrix4(mesh.matrixWorld)
      if (!g.getAttribute('position')) return
      // OBJ may lack normals; mergeGeometries wants consistent attributes.
      if (!g.getAttribute('normal')) g.computeVertexNormals()
      // Drop UVs so merge stays consistent across meshes.
      g.deleteAttribute('uv')
      g.deleteAttribute('uv2')
      geos.push(g)
    })
    if (!geos.length) throw new Error('OBJ has no mesh geometry')
    const merged = mergeGeometries(geos, false)
    for (const g of geos) g.dispose()
    if (!merged) throw new Error('Could not merge OBJ meshes')
    return merged
  }

  const loader = new STLLoader()
  return loader.loadAsync(url)
}

/** Center + normalize long axis to ~80 (same prep as live viewer). */
export function prepareModelGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geometry.clone()
  g.computeVertexNormals()
  g.center()
  g.computeBoundingBox()
  const size = new THREE.Vector3()
  g.boundingBox!.getSize(size)
  const maxDim = Math.max(size.x, size.y, size.z) || 1
  const scale = 80 / maxDim
  g.scale(scale, scale, scale)
  g.computeBoundingBox()
  return g
}
