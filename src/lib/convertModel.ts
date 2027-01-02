/**
 * GLB and PLY models are turned into STL as they are opened, so everything
 * after (projects, exports) works as for any STL. Colors and textures are
 * left behind.
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js'
import { stlBytes } from './meshFiles'

export function isConvertibleModel(name: string): boolean {
  return /\.(glb|ply)$/i.test(name)
}

/** A GLB this wide (in its own units) wasn't written in meters. */
const LARGEST_METERS = 5

function triangles(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): number[] {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry
  const at = flat.getAttribute('position')
  const out: number[] = []
  const p = new THREE.Vector3()
  // A mirrored node turns faces inside out: wind those the other way.
  const order = matrix.determinant() < 0 ? [0, 2, 1] : [0, 1, 2]
  for (let i = 0; i + 2 < at.count; i += 3) {
    for (const k of order) {
      p.fromBufferAttribute(at, i + k).applyMatrix4(matrix)
      out.push(p.x, p.y, p.z)
    }
  }
  return out
}

async function glbTriangles(buffer: ArrayBuffer): Promise<number[]> {
  const gltf = await new GLTFLoader().parseAsync(buffer, '')
  gltf.scene.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(gltf.scene)
  const size = box.getSize(new THREE.Vector3())
  const toMm = Math.max(size.x, size.y, size.z) <= LARGEST_METERS ? 1000 : 1
  // glTF is +Y up; STL is +Z up.
  const upright = new THREE.Matrix4().makeRotationX(Math.PI / 2).scale(new THREE.Vector3(toMm, toMm, toMm))
  const out: number[] = []
  gltf.scene.traverse((node) => {
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh) return
    for (const v of triangles(mesh.geometry, upright.clone().multiply(mesh.matrixWorld))) out.push(v)
  })
  return out
}

/** The STL file a GLB or PLY file opens as. Throws when it holds no faces. */
export async function convertToStl(file: File): Promise<File> {
  const buffer = await file.arrayBuffer()
  let soup: number[]
  if (/\.glb$/i.test(file.name)) {
    soup = await glbTriangles(buffer)
  } else {
    const geometry = new PLYLoader().parse(buffer)
    // Without faces it is a point cloud, whose points aren't triangles.
    soup = geometry.index ? triangles(geometry, new THREE.Matrix4()) : []
  }
  if (soup.length < 9) throw new Error('No faces found in the file')
  const name = file.name.replace(/\.\w+$/, '.stl')
  return new File([stlBytes(new Float32Array(soup))], name, { type: 'model/stl' })
}
