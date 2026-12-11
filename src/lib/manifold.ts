import * as THREE from 'three'
import Module from 'manifold-3d'
import type { ManifoldToplevel, Mesh as ManifoldMesh } from 'manifold-3d'

let manifoldPromise: Promise<ManifoldToplevel> | null = null

/** Load Manifold WASM once (browser via Vite asset URL, Node via package path). */
export async function getManifold(): Promise<ManifoldToplevel> {
  if (!manifoldPromise) {
    manifoldPromise = (async () => {
      const isNode =
        typeof process !== 'undefined' && Boolean(process.versions?.node) && typeof window === 'undefined'

      let wasm: ManifoldToplevel
      if (isNode) {
        wasm = await Module()
      } else {
        const { default: wasmUrl } = await import('manifold-3d/manifold.wasm?url')
        wasm = await Module({ locateFile: () => wasmUrl })
      }

      wasm.setup()
      return wasm
    })()
  }
  return manifoldPromise
}

function geometryToManifoldMesh(
  Mesh: ManifoldToplevel['Mesh'],
  geometry: THREE.BufferGeometry,
): ManifoldMesh {
  const posAttr = geometry.getAttribute('position')
  if (!posAttr || posAttr.itemSize < 3 || posAttr.count < 3) {
    throw new Error('Geometry has no triangle positions')
  }

  if (geometry.index) {
    const index = geometry.index
    const vertProperties = new Float32Array(posAttr.count * 3)
    for (let i = 0; i < posAttr.count; i++) {
      vertProperties[i * 3] = posAttr.getX(i)
      vertProperties[i * 3 + 1] = posAttr.getY(i)
      vertProperties[i * 3 + 2] = posAttr.getZ(i)
    }
    const triVerts = new Uint32Array(index.count)
    for (let i = 0; i < index.count; i++) triVerts[i] = index.getX(i)
    return new Mesh({ numProp: 3, vertProperties, triVerts })
  }

  // Non-indexed STL-style: three sequential verts per triangle.
  const vertProperties = new Float32Array(posAttr.count * 3)
  for (let i = 0; i < posAttr.count; i++) {
    vertProperties[i * 3] = posAttr.getX(i)
    vertProperties[i * 3 + 1] = posAttr.getY(i)
    vertProperties[i * 3 + 2] = posAttr.getZ(i)
  }
  const triVerts = new Uint32Array(posAttr.count)
  for (let i = 0; i < posAttr.count; i++) triVerts[i] = i
  return new Mesh({ numProp: 3, vertProperties, triVerts })
}

/** Indexed geometry from a Manifold mesh (shared vertices keep the solid closed). */
function manifoldMeshToGeometry(mesh: ManifoldMesh): THREE.BufferGeometry {
  const { numProp, vertProperties, triVerts } = mesh
  const count = vertProperties.length / numProp
  const positions = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    positions[i * 3] = vertProperties[i * numProp]
    positions[i * 3 + 1] = vertProperties[i * numProp + 1]
    positions[i * 3 + 2] = vertProperties[i * numProp + 2]
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(triVerts), 1))
  geo.computeVertexNormals()
  return geo
}

export type ManifoldEnsureResult = {
  geometry: THREE.BufferGeometry
  /** True when Mesh.merge() welded open edges. */
  merged: boolean
}

/**
 * Best-effort repair via Manifold merge, then require an oriented 2-manifold.
 * Returns a new BufferGeometry (caller should dispose the original if replaced).
 */
export async function ensureManifoldGeometry(
  geometry: THREE.BufferGeometry,
  label = 'mesh',
): Promise<ManifoldEnsureResult> {
  const { Mesh, Manifold } = await getManifold()
  const mesh = geometryToManifoldMesh(Mesh, geometry)
  const merged = mesh.merge()

  let solid
  try {
    solid = new Manifold(mesh)
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : ''
    throw new Error(
      `${label} is not a manifold/watertight solid` +
        (code ? ` (${code})` : '') +
        '. Try repairing the STL in a mesh tool, then re-import.',
    )
  }

  try {
    const status = solid.status()
    if (status !== 'NoError') {
      throw new Error(`${label} failed Manifold check (${status})`)
    }
    if (solid.isEmpty()) {
      throw new Error(`${label} became empty after Manifold repair`)
    }
    const out = solid.getMesh()
    return { geometry: manifoldMeshToGeometry(out), merged }
  } finally {
    solid.delete()
  }
}

/**
 * Check that a mesh is an oriented, watertight solid without replacing it.
 * Use for geometry that carries extra attributes (UVs) that a Manifold
 * round trip would drop. Throws with the same messages as ensureManifoldGeometry.
 */
export async function assertManifold(geometry: THREE.BufferGeometry, label = 'mesh'): Promise<void> {
  const { geometry: checked } = await ensureManifoldGeometry(geometry, label)
  checked.dispose()
}
