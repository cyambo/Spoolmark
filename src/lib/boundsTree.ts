import type * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'

/** The geometry's search tree for rays and nearest points, built once and kept on it. */
export function ensureBoundsTree(geometry: THREE.BufferGeometry): MeshBVH {
  const tagged = geometry as THREE.BufferGeometry & { boundsTree?: MeshBVH }
  if (tagged.boundsTree) return tagged.boundsTree
  const bvh = new MeshBVH(geometry)
  tagged.boundsTree = bvh
  return bvh
}
