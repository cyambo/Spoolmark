/**
 * Color painted on the model itself. Triangles under the brush's edge are
 * split so the edge is clean, and each triangle then takes one filament, which
 * the 3MF writes as the slicer's own color painting. Splitting shares the new
 * points with the neighbors, so a watertight model stays watertight.
 */
import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { ModelDab } from '../types'
import { paintLookup } from './paintArea'

/** The finest and coarsest edge (mm) the brush's outline is split to. */
const EDGE_MIN_MM = 0.35
const EDGE_MAX_MM = 0.8
const MAX_PASSES = 20
/** Keeps face numbers in the mesh's own order (the library's types don't list it). */
const IN_ORDER = { indirect: true } as ConstructorParameters<typeof MeshBVH>[1]

export interface PaintedMesh {
  positions: Float32Array
  /** Three vertex numbers per triangle. */
  indices: Uint32Array
  /** Per triangle: the filament id painted on it, or undefined. */
  colors: (string | undefined)[]
}

/** About how many triangles a pattern may split a big model into. */
const PATTERN_TRIANGLES = 60_000

function surfaceArea(positions: readonly number[], indices: readonly number[]): number {
  const tri = new THREE.Triangle()
  let area = 0
  for (let t = 0; t < indices.length; t += 3) {
    tri.a.fromArray(positions as number[], indices[t]! * 3)
    tri.b.fromArray(positions as number[], indices[t + 1]! * 3)
    tri.c.fromArray(positions as number[], indices[t + 2]! * 3)
    area += tri.getArea()
  }
  return area
}

/** The mesh as shared vertices and triangles. */
function welded(geometry: THREE.BufferGeometry): { positions: number[]; indices: number[] } {
  const bare = new THREE.BufferGeometry()
  bare.setAttribute('position', geometry.getAttribute('position'))
  if (geometry.index) bare.setIndex(geometry.index)
  const source = geometry.index ? bare : mergeVertices(bare, 1e-5)
  const pos = source.getAttribute('position')
  const positions: number[] = []
  for (let i = 0; i < pos.count; i++) positions.push(pos.getX(i), pos.getY(i), pos.getZ(i))
  const index = source.getIndex()!
  const indices: number[] = []
  for (let i = 0; i < index.count; i++) indices.push(index.getX(i))
  return { positions, indices }
}

/** The steps that still mean something: paint of a filament since removed is left out. */
export function livePaint(
  dabs: readonly ModelDab[] | undefined,
  filaments: readonly { id: string }[],
): ModelDab[] {
  const ids = new Set(filaments.map((f) => f.id))
  const live = (dabs ?? []).filter((d) => d.erase || ids.has(d.filamentId!))
  return live.some((d) => !d.erase) ? live : []
}

export function paintMesh(geometry: THREE.BufferGeometry, dabs: readonly ModelDab[]): PaintedMesh {
  const { positions, indices } = welded(geometry)
  // Fills are found on the unsplit mesh; each split triangle remembers its face.
  const source = new THREE.BufferGeometry()
  source.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  source.setIndex(indices.slice())
  const bvh = new MeshBVH(source, IN_ORDER)

  let tris = indices
  let faces = Array.from({ length: indices.length / 3 }, (_, i) => i)
  const brushes = dabs.filter((d) => d.fillDeg === undefined && !d.loopEdge && d.radiusMm !== undefined)

  const patterns = dabs.flatMap((d) => (d.pattern ? [d.pattern] : []))

  if (brushes.length || patterns.length) {
    const edge = brushes.length
      ? Math.max(EDGE_MIN_MM, Math.min(EDGE_MAX_MM, Math.min(...brushes.map((d) => d.radiusMm!)) / 6))
      : Infinity
    // A pattern splits the whole surface; on a big model, no finer than a
    // mesh the view can still turn.
    const patternEdge = patterns.length
      ? Math.max(Math.min(...patterns.map((p) => p.sizeMm)) / 8, Math.sqrt(surfaceArea(positions, indices) / PATTERN_TRIANGLES))
      : Infinity
    const spheres = brushes.map((d) => ({ center: new THREE.Vector3(...d.center), r: d.radiusMm! }))
    const tri = new THREE.Triangle()
    const near = new THREE.Vector3()
    const load = (v: THREE.Vector3, i: number) => v.set(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!)
    /** Whether a brush's outline runs across this triangle. */
    const onOutline = () =>
      spheres.some(({ center, r }) => {
        const { a, b, c } = tri
        // Wholly inside, or nowhere near: nothing to split.
        const r2 = r * r
        if (a.distanceToSquared(center) < r2 && b.distanceToSquared(center) < r2 && c.distanceToSquared(center) < r2) {
          return false
        }
        return tri.closestPointToPoint(center, near).distanceToSquared(center) < r2
      })
    const key = (a: number, b: number) => (a < b ? a * 67108864 + b : b * 67108864 + a)
    const addVertex = (a: number, b: number, t: number) => {
      const m = positions.length / 3
      for (let k = 0; k < 3; k++) positions.push(positions[a * 3 + k]! + (positions[b * 3 + k]! - positions[a * 3 + k]!) * t)
      return m
    }
    /** Split every triangle on the edges that got a new vertex. Neighbors share it, so no crack opens. */
    const split = (middles: Map<number, number>) => {
      const nextTris: number[] = []
      const nextFaces: number[] = []
      for (let t = 0; t < tris.length; t += 3) {
        const v = [tris[t]!, tris[t + 1]!, tris[t + 2]!]
        const m = [0, 1, 2].map((k) => middles.get(key(v[k]!, v[(k + 1) % 3]!)))
        const add = (a: number, b: number, c: number) => {
          nextTris.push(a, b, c)
          nextFaces.push(faces[t / 3]!)
        }
        const count = m.filter((x) => x !== undefined).length
        if (count === 0) add(v[0]!, v[1]!, v[2]!)
        else if (count === 3) {
          add(v[0]!, m[0]!, m[2]!)
          add(m[0]!, v[1]!, m[1]!)
          add(m[2]!, m[1]!, v[2]!)
          add(m[0]!, m[1]!, m[2]!)
        } else {
          // Turned so the split edge is a → b (one split), or so the unsplit one is c → a (two).
          const s = count === 1 ? m.findIndex((x) => x !== undefined) : (m.findIndex((x) => x === undefined) + 1) % 3
          const [a, b, c] = [v[s]!, v[(s + 1) % 3]!, v[(s + 2) % 3]!]
          const ab = m[s]!
          if (count === 1) {
            add(a, ab, c)
            add(ab, b, c)
          } else {
            const bc = m[(s + 1) % 3]!
            add(ab, b, bc)
            add(a, ab, bc)
            add(a, bc, c)
          }
        }
      }
      tris = nextTris
      faces = nextFaces
    }

    // First fine enough under the outline that a small dab can't slip between corners.
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      const middles = new Map<number, number>()
      for (let t = 0; t < tris.length; t += 3) {
        load(tri.a, tris[t]!)
        load(tri.b, tris[t + 1]!)
        load(tri.c, tris[t + 2]!)
        const long = [tri.a.distanceTo(tri.b), tri.b.distanceTo(tri.c), tri.c.distanceTo(tri.a)]
        const longest = Math.max(...long)
        const limit = longest > edge && onOutline() ? Math.min(edge, patternEdge) : patternEdge
        if (longest <= limit) continue
        for (let k = 0; k < 3; k++) {
          const a = tris[t + k]!
          const b = tris[t + ((k + 1) % 3)]!
          if (long[k]! > limit && !middles.has(key(a, b))) middles.set(key(a, b), addVertex(a, b, 0.5))
        }
      }
      if (!middles.size) break
      split(middles)
    }

    // Then cut each edge the color changes along exactly where it changes, for a clean outline.
    const look = paintLookup(dabs, bvh)
    const colorAt = (x: number, y: number, z: number, face: number) => {
      const i = look(x, y, z, face)
      return i >= 0 && !dabs[i]!.erase ? dabs[i]!.filamentId : undefined
    }
    const cuts = new Map<number, number>()
    const seen = new Set<number>()
    for (let t = 0; t < tris.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const a = tris[t + k]!
        const b = tris[t + ((k + 1) % 3)]!
        const id = key(a, b)
        if (seen.has(id)) continue
        seen.add(id)
        const along = (f: number) =>
          colorAt(
            positions[a * 3]! + (positions[b * 3]! - positions[a * 3]!) * f,
            positions[a * 3 + 1]! + (positions[b * 3 + 1]! - positions[a * 3 + 1]!) * f,
            positions[a * 3 + 2]! + (positions[b * 3 + 2]! - positions[a * 3 + 2]!) * f,
            faces[t / 3]!,
          )
        const from = along(0)
        if (along(1) === from) continue
        let lo = 0
        let hi = 1
        for (let i = 0; i < 8; i++) {
          const mid = (lo + hi) / 2
          if (along(mid) === from) lo = mid
          else hi = mid
        }
        const f = (lo + hi) / 2
        // Next to a corner, a cut only makes a sliver: the corner is the outline.
        if (f > 0.05 && f < 0.95) cuts.set(id, addVertex(a, b, f))
      }
    }
    if (cuts.size) split(cuts)
  }

  const at = paintLookup(dabs, bvh)
  const colors = new Array<string | undefined>(tris.length / 3)
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [tris[t]! * 3, tris[t + 1]! * 3, tris[t + 2]! * 3]
    const i = at(
      (positions[a]! + positions[b]! + positions[c]!) / 3,
      (positions[a + 1]! + positions[b + 1]! + positions[c + 1]!) / 3,
      (positions[a + 2]! + positions[b + 2]! + positions[c + 2]!) / 3,
      faces[t / 3],
    )
    colors[t / 3] = i >= 0 && !dabs[i]!.erase ? dabs[i]!.filamentId : undefined
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(tris), colors }
}

/** The painted mesh with a color per corner, for the view and the GLB. */
export function paintedGeometry(
  mesh: PaintedMesh,
  colorOf: (filamentId: string | undefined) => string,
): THREE.BufferGeometry {
  const positions = new Float32Array(mesh.indices.length * 3)
  const colors = new Float32Array(mesh.indices.length * 3)
  const color = new THREE.Color()
  for (let i = 0; i < mesh.indices.length; i++) {
    const v = mesh.indices[i]! * 3
    positions.set(mesh.positions.subarray(v, v + 3), i * 3)
    // Linear values, as vertex colors are read.
    color.set(colorOf(mesh.colors[Math.floor(i / 3)]))
    colors[i * 3] = color.r
    colors[i * 3 + 1] = color.g
    colors[i * 3 + 2] = color.b
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  return geometry
}

/** The 3MF triangle code for "paint this with filament `n`" (1-based), as Prusa, Orca and Bambu read it. */
export function paintCode(n: number): string {
  return n < 3 ? (n << 2).toString(16).toUpperCase() : `${(n - 3).toString(16).toUpperCase()}C`
}
