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

function manifoldMeshToGeometry(mesh: ManifoldMesh): THREE.BufferGeometry {
  const { numProp, vertProperties, triVerts } = mesh
  const positions = new Float32Array((triVerts.length / 3) * 9)
  let o = 0
  for (let t = 0; t < triVerts.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const vi = triVerts[t + k]
      const base = vi * numProp
      positions[o++] = vertProperties[base]
      positions[o++] = vertProperties[base + 1]
      positions[o++] = vertProperties[base + 2]
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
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
