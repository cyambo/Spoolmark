/**
 * The outside of a model, as one surface. Many models are several bodies
 * pushed into each other (letters sunk into a plate, a handle into a mug).
 * The slicer prints their union, but in the mesh each body's surface runs on
 * inside the others, and nothing joins them where they meet: a sticker would
 * follow a wall into the plate, and stop at the foot of every letter.
 *
 * And many are far finer than any sticker: a CAD export can have thousands of
 * slivers a few hundredths of a millimeter wide, each of which a sticker would
 * have to be laid over. What doesn't change the shape is left out.
 *
 * Stickers are laid on this surface instead. The model itself is shown and
 * exported as it was loaded, and `onModel` puts a sticker's points exactly on it.
 */
import * as THREE from 'three'
import { getManifold } from './manifold'
import { surfaceGraph, type SurfaceGraph } from './surfaceGraph'
import { ensureBoundsTree } from './boundsTree'

const surfaces = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>()
/** How far (mm) a surface may lie off its model, where it was simplified. */
const offBy = new WeakMap<THREE.BufferGeometry, number>()

/** A model with fewer faces is quick to lay a sticker on as it is. */
const FINE_FACES = 20_000
/**
 * How far simplifying may move the surface (mm): a twentieth of a thin layer.
 * Less for a small model, which may be one in inches, to be scaled up.
 */
const SIMPLIFY_MM = 0.01
const SIMPLIFY_SHARE = 1 / 5000
/** The simplified surface is used when it has at most this share of the faces: else there is nothing to gain. */
const WORTH_IT = 0.75
/** Collapses add up: a surface can end up a few times the tolerance off. */
const OFF_SLACK = 5

/** The surface stickers on `model` lie on: its outside, or the model itself when it is one body. */
export function stickerSurface(model: THREE.BufferGeometry): THREE.BufferGeometry {
  return surfaces.get(model) ?? model
}

/** The same surface for a scaled copy of the model. */
export function scaleStickerSurface(from: THREE.BufferGeometry, to: THREE.BufferGeometry, scale: number) {
  const surface = surfaces.get(from)
  if (!surface) return
  const scaled = surface.clone().scale(scale, scale, scale)
  surfaces.set(to, scaled)
  const off = offBy.get(surface)
  if (off) offBy.set(scaled, off * scale)
}

const _tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const

/**
 * For a surface that was simplified: the point of the model a point on it
 * stands for, and the way the model faces there. Null where the surface is the
 * model's own, or nothing of the model is as near and faces the same way.
 */
export function onModel(
  model: THREE.BufferGeometry,
  point: THREE.Vector3,
  facing: THREE.Vector3,
): { point: THREE.Vector3; face: number } | null {
  const off = offBy.get(stickerSurface(model))
  if (!off) return null
  const near = ensureBoundsTree(model).closestPointToPoint(point, undefined, 0, off)
  if (!near) return null
  const { index } = model
  const pos = model.getAttribute('position')
  for (let k = 0; k < 3; k++) {
    const v = near.faceIndex * 3 + k
    _tri[k]!.fromBufferAttribute(pos, index ? index.getX(v) : v)
  }
  const normal = THREE.Triangle.getNormal(..._tri, new THREE.Vector3())
  return normal.dot(facing) > SAME_WAY ? { point: near.point.clone(), face: near.faceIndex } : null
}

/** Cosine of how far simplifying may turn a face. By an edge the nearest point may be round the corner. */
const SAME_WAY = 0.7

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
 * Work out the surface stickers lie on and keep it for stickerSurface: the
 * outside of a model with several bodies, without needless detail. Every body is turned to face outward and all are joined: a
 * sealed hollow (an inside-out body) goes under in the solid around it, where
 * no sticker can reach it anyway. A body that isn't watertight can't be
 * joined, and is kept beside the others as it is.
 */
export async function prepareStickerSurface(model: THREE.BufferGeometry): Promise<void> {
  if (surfaces.has(model)) return
  const graph = surfaceGraph(ensureBoundsTree(model))
  const bodies = facesByBody(graph)
  const fine = graph.faceCount > FINE_FACES
  if (bodies.length < 2 && !fine) return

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
    if (!solids.length || (solids.length < 2 && !fine)) return
    const joined = Manifold.union(solids)
    let simple: typeof joined | null = null
    try {
      if (joined.status() !== 'NoError' || joined.isEmpty()) return
      let off = 0
      if (fine) {
        const { min, max } = joined.boundingBox()
        const size = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2])
        const tolerance = Math.min(SIMPLIFY_MM, size * SIMPLIFY_SHARE)
        simple = joined.simplify(tolerance)
        if (simple.status() === 'NoError' && simple.numTri() <= joined.numTri() * WORTH_IT) off = tolerance * OFF_SLACK
      }
      if (solids.length < 2 && !off) return
      const { triVerts, vertProperties, numProp } = (off ? simple! : joined).getMesh()
      const positions = new Float32Array(triVerts.length * 3 + loose.length)
      for (let i = 0; i < triVerts.length; i++) {
        for (let a = 0; a < 3; a++) positions[i * 3 + a] = vertProperties[triVerts[i]! * numProp + a]!
      }
      positions.set(loose, triVerts.length * 3)
      const surface = new THREE.BufferGeometry()
      surface.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      surface.computeVertexNormals()
      surfaces.set(model, surface)
      if (off) offBy.set(surface, off)
    } finally {
      simple?.delete()
      joined.delete()
    }
  } finally {
    for (const s of solids) s.delete()
  }
}
