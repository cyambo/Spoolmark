/**
 * The outside of a model, as one surface. Many models are several bodies
 * pushed into each other (letters sunk into a plate, a handle into a mug).
 * The slicer prints their union, but in the mesh each body's surface runs on
 * inside the others, and nothing joins them where they meet: a sticker would
 * follow a wall into the plate, and stop at the foot of every letter.
 *
 * Stickers are laid on this surface instead. The model itself is shown and
 * exported as it was loaded.
 */
import * as THREE from 'three'
import { getManifold } from './manifold'
import { surfaceGraph, type SurfaceGraph } from './surfaceGraph'
import { ensureBoundsTree } from './boundsTree'

const surfaces = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>()

/** The surface stickers on `model` lie on: its outside, or the model itself when it is one body. */
export function stickerSurface(model: THREE.BufferGeometry): THREE.BufferGeometry {
  return surfaces.get(model) ?? model
}

/** The same surface for a scaled copy of the model. */
export function scaleStickerSurface(from: THREE.BufferGeometry, to: THREE.BufferGeometry, scale: number) {
  const surface = surfaces.get(from)
  if (surface) surfaces.set(to, surface.clone().scale(scale, scale, scale))
}

/** Dispose of a model, and of the surface kept for it. */
export function disposeModel(model: THREE.BufferGeometry) {
  surfaces.get(model)?.dispose()
  surfaces.delete(model)
  model.dispose()
}

/** Which body (set of faces joined over shared edges) each face belongs to. */
function facesByBody(graph: SurfaceGraph): number[][] {
  const seen = new Uint8Array(graph.faceCount)
  const bodies: number[][] = []
  for (let start = 0; start < graph.faceCount; start++) {
    if (seen[start]) continue
    seen[start] = 1
    const faces = [start]
    for (let i = 0; i < faces.length; i++) {
      for (let k = 0; k < 3; k++) {
        const g = graph.neighbor[faces[i]! * 3 + k]!
        if (g < 0 || seen[g]) continue
        seen[g] = 1
        faces.push(g)
      }
    }
    bodies.push(faces)
  }
  return bodies
}

/**
 * Work out the outside of a model with several bodies and keep it for
 * stickerSurface. Every body is turned to face outward and all are joined: a
 * sealed hollow (an inside-out body) goes under in the solid around it, where
 * no sticker can reach it anyway. A body that isn't watertight can't be
 * joined, and is kept beside the others as it is.
 */
export async function prepareStickerSurface(model: THREE.BufferGeometry): Promise<void> {
  if (surfaces.has(model)) return
  const graph = surfaceGraph(ensureBoundsTree(model))
  const bodies = facesByBody(graph)
  if (bodies.length < 2) return

  const { Mesh, Manifold } = await getManifold()
  const solids: InstanceType<typeof Manifold>[] = []
  const loose: number[] = []
  try {
    for (const faces of bodies) {
      const ids = new Map<number, number>()
      const verts: number[] = []
      const tris: number[] = []
      let volume = 0
      for (const f of faces) {
        const c = [0, 1, 2].map((k) => graph.corner[f * 3 + k]!)
        if (c[0] === c[1] || c[1] === c[2] || c[2] === c[0]) continue
        for (let k = 0; k < 3; k++) {
          let v = ids.get(c[k]!)
          if (v === undefined) {
            v = verts.length / 3
            ids.set(c[k]!, v)
            const o = f * 9 + k * 3
            verts.push(graph.cornerPos[o]!, graph.cornerPos[o + 1]!, graph.cornerPos[o + 2]!)
          }
          tris.push(v)
        }
        const [a, b, d] = tris.slice(-3).map((v) => verts.slice(v * 3, v * 3 + 3)) as [number[], number[], number[]]
        volume +=
          a[0]! * (b[1]! * d[2]! - b[2]! * d[1]!) +
          a[1]! * (b[2]! * d[0]! - b[0]! * d[2]!) +
          a[2]! * (b[0]! * d[1]! - b[1]! * d[0]!)
      }
      if (!tris.length) continue
      if (volume < 0) for (let i = 0; i < tris.length; i += 3) [tris[i], tris[i + 1]] = [tris[i + 1]!, tris[i]!]
      try {
        solids.push(
          new Manifold(
            new Mesh({ numProp: 3, vertProperties: Float32Array.from(verts), triVerts: Uint32Array.from(tris) }),
          ),
        )
      } catch {
        for (const v of tris) loose.push(verts[v * 3]!, verts[v * 3 + 1]!, verts[v * 3 + 2]!)
      }
    }
    if (solids.length < 2) return
    const joined = Manifold.union(solids)
    try {
      if (joined.status() !== 'NoError' || joined.isEmpty()) return
      const { triVerts, vertProperties, numProp } = joined.getMesh()
      const positions = new Float32Array(triVerts.length * 3 + loose.length)
      for (let i = 0; i < triVerts.length; i++) {
        for (let a = 0; a < 3; a++) positions[i * 3 + a] = vertProperties[triVerts[i]! * numProp + a]!
      }
      positions.set(loose, triVerts.length * 3)
      const surface = new THREE.BufferGeometry()
      surface.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      surface.computeVertexNormals()
      surfaces.set(model, surface)
    } finally {
      joined.delete()
    }
  } finally {
    for (const s of solids) s.delete()
  }
}
