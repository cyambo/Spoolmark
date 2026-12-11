import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { parse3mf } from './import3mf'

export type ModelKind = 'stl' | 'obj' | '3mf'

/** File extensions the model picker accepts. */
export const MODEL_FILE_ACCEPT = '.stl,.obj,.3mf,model/stl,model/obj,model/3mf,text/plain'

/** Model filename without its .stl / .obj / .3mf extension. */
export function modelBaseName(name: string | null | undefined, fallback = 'model'): string {
  return (name ?? fallback).replace(/\.(stl|obj|3mf)$/i, '') || fallback
}

export function detectModelKind(name: string | null | undefined): ModelKind | null {
  if (!name) return null
  const lower = name.toLowerCase()
  if (lower.endsWith('.stl')) return 'stl'
  if (lower.endsWith('.obj')) return 'obj'
  if (lower.endsWith('.3mf')) return '3mf'
  return null
}

export function isSupportedModelFile(file: File): boolean {
  return detectModelKind(file.name) != null
}

/**
 * Load an STL, OBJ or 3MF from a blob/object URL into a single BufferGeometry.
 * OBJ groups with multiple meshes, and every object in a 3MF build, are merged.
 */
export async function loadModelGeometry(
  url: string,
  kind: ModelKind,
): Promise<THREE.BufferGeometry> {
  if (kind === '3mf') {
    const res = await fetch(url)
    if (!res.ok) throw new Error('Could not read 3MF file')
    return parse3mf(await res.arrayBuffer())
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
  return loader.loadAsync(url)
}

/**
 * Model geometry in its own file coordinates (millimetres). Sticker placement,
 * projection and export all work in this space, so printed size and position
 * match the uploaded file. Only normals are recomputed.
 */
export function prepareModelGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geometry.clone()
  g.computeVertexNormals()
  g.computeBoundingBox()
  return g
}

/** Long-axis size the viewer scales every model to (display only). */
export const VIEW_SIZE = 80

export type ModelDisplayTransform = {
  /** Rotation about X applied before centering (STL and 3MF are Z-up, the viewer is Y-up). */
  rotationX: number
  scale: number
  position: [number, number, number]
}

/**
 * View-only transform: turn Z-up STL / 3MF models upright, center, and fit to VIEW_SIZE.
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

/** Default sticker edge (mm) for a model: 20 mm, smaller on small models. */
export function defaultStickerSize(geometry: THREE.BufferGeometry | null): number {
  if (!geometry) return 20
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const size = new THREE.Vector3()
  geometry.boundingBox!.getSize(size)
  const maxDim = Math.max(size.x, size.y, size.z)
  if (!(maxDim > 0)) return 20
  return Math.max(2, Math.min(20, Math.round(maxDim * 0.3)))
}

/**
 * Before project version 2, models were centered and scaled to an 80 mm long
 * axis and stickers were stored in that space. Returns the map back to file
 * coordinates: file = stored / scale + center.
 */
export function legacyNormalizedFrame(geometry: THREE.BufferGeometry): {
  center: THREE.Vector3
  scale: number
} {
  const g = geometry.clone()
  g.computeBoundingBox()
  const center = new THREE.Vector3()
  const size = new THREE.Vector3()
  g.boundingBox!.getCenter(center)
  g.boundingBox!.getSize(size)
  g.dispose()
  const maxDim = Math.max(size.x, size.y, size.z) || 1
  return { center, scale: 80 / maxDim }
}
