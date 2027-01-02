import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { repairMesh, type MeshRepairReport } from './meshRepair'
import { parse3mf, type ThreeMfImportInfo } from './load3mf'
import { finiteTriangles } from './finiteTriangles'
import { isConvertibleModel } from './convertModel'

export type ModelKind = 'stl' | 'obj' | '3mf'

export function detectModelKind(name: string | null | undefined): ModelKind | null {
  if (!name) return null
  const lower = name.toLowerCase()
  if (lower.endsWith('.stl')) return 'stl'
  if (lower.endsWith('.obj')) return 'obj'
  if (lower.endsWith('.3mf')) return '3mf'
  return null
}

/** A model that opens: one of the kinds, or a GLB or PLY turned into STL. */
export function isSupportedModelFile(file: File): boolean {
  return detectModelKind(file.name) != null || isConvertibleModel(file.name)
}

/** Model file extension, for building export / project file names. */
export const MODEL_EXTENSION = /\.(stl|obj|3mf)$/i

/** A model file name without its extension. */
export function modelBaseName(name: string | null | undefined, fallback: string): string {
  return (name ?? fallback).replace(MODEL_EXTENSION, '')
}

/** Non-indexed BufferGeometry from a 3MF archive (all printable items merged). */
export function geometryFrom3mf(bytes: Uint8Array): THREE.BufferGeometry {
  const mesh = parse3mf(bytes)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
  geometry.computeVertexNormals()
  geometry.userData.threeMf = {
    itemCount: mesh.itemCount,
    skippedVolumes: mesh.skippedVolumes,
    paintedTriangles: mesh.paintedTriangles,
    colourCount: mesh.colourCount,
    textured: mesh.textured,
    filamentCount: mesh.filamentCount,
  } satisfies ThreeMfImportInfo
  return geometry
}

/**
 * Load an STL, OBJ or 3MF from a blob/object URL into a single BufferGeometry.
 * OBJ groups with multiple meshes are merged, and so are 3MF build items.
 */
export async function loadModelGeometry(
  url: string,
  kind: ModelKind,
): Promise<THREE.BufferGeometry> {
  if (kind === '3mf') {
    const response = await fetch(url)
    if (!response.ok) throw new Error('Could not read the 3MF file')
    return geometryFrom3mf(new Uint8Array(await response.arrayBuffer()))
  }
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
  let stl: THREE.BufferGeometry
  try {
    stl = await loader.loadAsync(url)
  } catch (err) {
    // What an empty or cut-short file throws ("Offset is outside the bounds
    // of the DataView") says nothing to the person who picked it.
    if (err instanceof RangeError) throw new Error('not a complete STL file (it is empty or cut short)')
    throw err
  }
  if (!finiteTriangles(stl).kept) throw new Error('the STL has no usable triangles')
  return stl
}

/**
 * Model geometry in its own file coordinates (millimeters). Sticker placement,
 * projection and export all work in this space, so printed size and position
 * match the uploaded file. The mesh gets a light repair (welds, flipped faces,
 * small holes — see meshRepair.ts) and normals are recomputed.
 */
export function prepareModelGeometry(geometry: THREE.BufferGeometry): {
  geometry: THREE.BufferGeometry
  repair: MeshRepairReport
} {
  const clean = finiteTriangles(geometry)
  const { geometry: repaired, report } = repairMesh(clean.geometry)
  report.removedTriangles += clean.dropped
  const g = repaired ?? clean.geometry.clone()
  g.computeVertexNormals()
  g.computeBoundingBox()
  return { geometry: g, repair: report }
}

/** Long-axis size the viewer scales every model to (display only). */
export const VIEW_SIZE = 80

export type ModelDisplayTransform = {
  /** Rotation about X applied before centering (STL and 3MF are Z-up, the viewer is Y-up). */
  rotationX: number
  scale: number
  position: [number, number, number]
}

/** A direction in file coordinates, turned into the viewer's display space (Y up). */
export function fileToDisplayDir(
  dir: [number, number, number],
  kind: ModelKind,
): [number, number, number] {
  // The same turn about X as modelDisplayTransform: Z-up files stand upright.
  if (kind === 'obj') return [dir[0], dir[1], dir[2]]
  return [dir[0], dir[2], -dir[1]]
}

/**
 * View-only transform: turn Z-up STLs and 3MFs upright, center, and fit to VIEW_SIZE.
 * Never applied to the geometry itself.
 */
export function modelDisplayTransform(
  geometry: THREE.BufferGeometry,
  kind: ModelKind,
): ModelDisplayTransform {
  const rotationX = kind === 'obj' ? 0 : -Math.PI / 2
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const box = geometry.boundingBox!.clone()
  box.applyMatrix4(new THREE.Matrix4().makeRotationX(rotationX))
  const size = new THREE.Vector3()
  const center = new THREE.Vector3()
  box.getSize(size)
  box.getCenter(center)
  const maxDim = Math.max(size.x, size.y, size.z) || 1
  const scale = VIEW_SIZE / maxDim
  return {
    rotationX,
    scale,
    position: [-center.x * scale, -center.y * scale, -center.z * scale],
  }
}

/** Default sticker edge (mm) for a model: 30 mm, smaller on small models. */
export function defaultStickerSize(geometry: THREE.BufferGeometry | null): number {
  if (!geometry) return 20
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const size = new THREE.Vector3()
  geometry.boundingBox!.getSize(size)
  const maxDim = Math.max(size.x, size.y, size.z)
  if (!(maxDim > 0)) return 20
  return Math.max(2, Math.min(30, Math.round(maxDim * 0.4)))
}
