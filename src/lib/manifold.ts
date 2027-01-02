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
    // A failed load (network blip fetching the WASM) must not stick for the
    // rest of the session: forget it so the next export tries again.
    manifoldPromise.catch(() => {
      manifoldPromise = null
    })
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
 * Where a mesh came from, which decides what a failure should tell the user:
 * their own model can be repaired in a mesh tool, but a part Spoolmark built
 * failing the check is a Spoolmark bug.
 */
export type MeshOrigin = 'model' | 'built'

function notSolidAdvice(origin: MeshOrigin): string {
  return origin === 'model'
    ? 'Try repairing the model in a mesh tool, then re-import.'
    : 'This is a Spoolmark bug, not a problem with your model: please report it with the project file.'
}

/**
 * Best-effort repair via Manifold merge, then require an oriented 2-manifold.
 * Returns a new BufferGeometry (caller should dispose the original if replaced).
 */
export async function ensureManifoldGeometry(
  geometry: THREE.BufferGeometry,
  label = 'mesh',
  origin: MeshOrigin = 'built',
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
        `. ${notSolidAdvice(origin)}`,
    )
  }

  try {
    const status = solid.status()
    if (status !== 'NoError') {
      throw new Error(`${label} failed Manifold check (${status}). ${notSolidAdvice(origin)}`)
    }
    if (solid.isEmpty()) {
      throw new Error(`${label} became empty after Manifold repair. ${notSolidAdvice(origin)}`)
    }
    const out = solid.getMesh()
    return { geometry: manifoldMeshToGeometry(out), merged }
  } finally {
    solid.delete()
  }
}

/**
 * Union several solids into one (e.g. a sticker group's copies of one
 * color). Overlaps are fused, so the part prints as one clean volume.
 * Inputs must already be manifold; they are not disposed.
 */
export async function unionManifoldGeometries(
  geometries: THREE.BufferGeometry[],
  label = 'mesh',
): Promise<THREE.BufferGeometry> {
  if (geometries.length === 0) throw new Error(`${label} has no parts to join`)
  if (geometries.length === 1) return geometries[0]!.clone()
  const { Mesh, Manifold } = await getManifold()
  const solids = []
  try {
    for (const g of geometries) {
      const mesh = geometryToManifoldMesh(Mesh, g)
      mesh.merge()
      solids.push(new Manifold(mesh))
    }
    const joined = Manifold.union(solids)
    try {
      if (joined.status() !== 'NoError') {
        throw new Error(
          `${label} failed Manifold check after joining (${joined.status()}). ${notSolidAdvice('built')}`,
        )
      }
      return manifoldMeshToGeometry(joined.getMesh())
    } finally {
      joined.delete()
    }
  } finally {
    for (const s of solids) s.delete()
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

/**
 * The user's own model for an export (3MF or GLB). Stickers Spoolmark builds must pass the
 * Manifold check (a failure there is our bug), but the model came from the
 * user and every target slicer repairs meshes on import: if it still isn't
 * watertight after the load-time repair, send it as-is and say so rather
 * than refusing the whole export.
 */
export async function prepareBasePart(
  baseGeometry: THREE.BufferGeometry,
  label: string,
): Promise<{ geometry: THREE.BufferGeometry; notWatertight: string | null }> {
  try {
    const { geometry } = await ensureManifoldGeometry(baseGeometry, label, 'model')
    return { geometry, notWatertight: null }
  } catch (err) {
    // Positions only, so indexedTriangles() welds shared corners.
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', baseGeometry.getAttribute('position').clone())
    if (baseGeometry.index) geometry.setIndex(baseGeometry.index.clone())
    return { geometry, notWatertight: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * The same solids with their overlaps given to the later one, as a slicer
 * reads parts of one object: for files that are loaded as separate solids.
 * One that isn't watertight is left as it is; one wholly covered is null.
 * Inputs are not disposed.
 */
export async function disjointGeometries(
  geometries: readonly THREE.BufferGeometry[],
): Promise<(THREE.BufferGeometry | null)[]> {
  const { Mesh, Manifold } = await getManifold()
  const solids = geometries.map((g) => {
    try {
      const mesh = geometryToManifoldMesh(Mesh, g)
      mesh.merge()
      return new Manifold(mesh)
    } catch {
      return null
    }
  })
  let later: InstanceType<typeof Manifold> | null = null
  const out: (THREE.BufferGeometry | null)[] = geometries.map(() => null)
  try {
    for (let i = solids.length - 1; i >= 0; i--) {
      const solid = solids[i]
      if (!solid) {
        out[i] = geometries[i]!.clone()
        continue
      }
      const cut: InstanceType<typeof Manifold> = later ? Manifold.difference(solid, later) : solid
      if (!cut.isEmpty()) out[i] = manifoldMeshToGeometry(cut.getMesh())
      if (cut !== solid) cut.delete()
      const joined: InstanceType<typeof Manifold> = later ? Manifold.union([later, solid]) : solid.translate(0, 0, 0)
      later?.delete()
      later = joined
    }
  } finally {
    later?.delete()
    for (const s of solids) s?.delete()
  }
  return out
}
