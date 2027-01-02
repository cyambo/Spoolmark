import * as THREE from 'three'
import type { MeshBVH } from 'three-mesh-bvh'

/**
 * The direction a sticker placed at a point should face.
 *
 * The clicked facet alone is a poor guide on an organic mesh: on a brain scan
 * it is often 20° to 40° off the surface around it, which tilts the whole
 * projection, and the hover preview jumps as the pointer crosses facets. So
 * the surface under the sticker's middle is averaged. On a flat face (the spot
 * right around the click, or most of the patch, in one plane) the face's own
 * normal is kept exactly, so a click near a box's edge or beside a raised
 * detail isn't tipped toward it.
 */

/** Sample rings around the point, and samples per ring. */
const RINGS = [0.25, 0.5, 0.75, 1]
const PER_RING = 16
/** Normals this close (cos of about 2.5°) count as the same flat face. */
const FLAT_DOT = 0.999
/** This share of the patch in the clicked plane keeps that face's normal. */
const FLAT_SHARE = 0.5

/** Radius (mm) of the patch averaged for a sticker `sizeMm` across. */
export function normalRadiusMm(sizeMm: number): number {
  return Math.max(1, Math.min(8, sizeMm * 0.2))
}

export function placementNormal(
  bvh: MeshBVH,
  point: THREE.Vector3,
  faceNormal: THREE.Vector3,
  radiusMm: number,
): THREE.Vector3 {
  const facet = faceNormal.clone().normalize()
  const first = averageAround(bvh, point, facet, radiusMm)
  if (!first) return facet
  // Looking along a tilted facet favors faces tilted like it: look again along
  // the first answer.
  return averageAround(bvh, point, first, radiusMm) ?? first
}

/** The mean normal of the patch seen along `n`, or null to keep `n`. */
function averageAround(bvh: MeshBVH, point: THREE.Vector3, n: THREE.Vector3, radiusMm: number): THREE.Vector3 | null {
  const side = new THREE.Vector3(Math.abs(n.x) < 0.9 ? 1 : 0, Math.abs(n.x) < 0.9 ? 0 : 1, 0)
  const x = side.cross(n).normalize()
  const y = n.clone().cross(x)
  const ray = new THREE.Ray(new THREE.Vector3(), n.clone().negate())
  const sum = new THREE.Vector3()
  let samples = 0
  let flat = 0
  let middle = 0
  let middleFlat = 0
  for (const ring of RINGS) {
    for (let i = 0; i < PER_RING; i++) {
      const a = ((i + ring) / PER_RING) * Math.PI * 2
      ray.origin
        .copy(point)
        .addScaledVector(x, Math.cos(a) * ring * radiusMm)
        .addScaledVector(y, Math.sin(a) * ring * radiusMm)
        .addScaledVector(n, radiusMm)
      const hit = bvh.raycastFirst(ray, THREE.FrontSide, 0, radiusMm * 2)
      const normal = hit?.face?.normal
      if (!normal || normal.dot(n) < 0.1) continue
      samples++
      if (ring === RINGS[0]) middle++
      if (normal.dot(n) >= FLAT_DOT) {
        flat++
        if (ring === RINGS[0]) middleFlat++
      }
      sum.add(normal)
    }
  }
  // Samples that miss (over a hole or past an edge) say nothing either way.
  const flatMiddle = middle >= PER_RING / 4 && middleFlat === middle
  if (samples < 3 || flatMiddle || flat >= samples * FLAT_SHARE || sum.lengthSq() < 1e-6) return null
  return sum.normalize()
}
