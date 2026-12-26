import assert from 'node:assert/strict'
import * as THREE from 'three'
import { ensureBoundsTree } from './boundsTree'
import { LocalSurface } from './localSurface'
import { surfaceGraph } from './surfaceGraph'

type P3 = [number, number, number]
const corner = (s: LocalSurface, f: number, k: number) => new THREE.Vector3().fromArray(s.cornerPos, f * 9 + k * 3)

/** Same area as the faces it is cut from, facing the same way, joined edge to edge and small near the point. */
function check(name: string, geometry: THREE.BufferGeometry, face: number, at: P3, reach: number, size: number, most: number) {
  const graph = surfaceGraph(ensureBoundsTree(geometry))
  const s = new LocalSurface(graph, face, at, reach, size)
  // Go everywhere there is to go: it is cut up on the way.
  const seen = new Set([s.start])
  for (const f of seen) {
    for (let k = 0; k < 3; k++) if (s.across(f, k) >= 0) seen.add(s.across(f, k))
  }
  const count = s.source.length
  assert.equal(seen.size, count, `${name}: pieces that can't be reached`)
  assert.ok(count <= most, `${name}: ${count} pieces`)
  const point = new THREE.Vector3(...at)
  const areas = new Map<number, number>()
  const tri = new THREE.Triangle()
  const near = new THREE.Vector3()
  for (let f = 0; f < count; f++) {
    tri.set(corner(s, f, 0), corner(s, f, 1), corner(s, f, 2))
    const from = s.source[f]!
    areas.set(from, (areas.get(from) ?? 0) + tri.getArea())
    const whole = new THREE.Triangle(...([0, 1, 2].map((k) => new THREE.Vector3().fromArray(graph.cornerPos, from * 9 + k * 3)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]))
    const facing = tri.getNormal(new THREE.Vector3()).dot(whole.getNormal(new THREE.Vector3()))
    assert.ok(facing > 0.99, `${name}: a piece is turned (${facing})`)
    if (tri.closestPointToPoint(point, near).distanceTo(point) < reach / 2) {
      const longest = Math.max(tri.a.distanceTo(tri.b), tri.b.distanceTo(tri.c), tri.c.distanceTo(tri.a))
      assert.ok(longest <= size * 1.5, `${name}: a ${longest.toFixed(2)} mm edge near the point`)
    }
    for (let k = 0; k < 3; k++) {
      const g = s.across(f, k)
      if (g < 0) {
        // Only where the surface was not followed any further.
        const mid = corner(s, f, k).add(corner(s, f, (k + 1) % 3)).multiplyScalar(0.5)
        assert.ok(mid.distanceTo(point) > reach * 0.99, `${name}: an open edge ${mid.distanceTo(point).toFixed(2)} mm away`)
        continue
      }
      const ends = [s.corner[f * 3 + k]!, s.corner[f * 3 + ((k + 1) % 3)]!]
      const shared = [0, 1, 2].map((j) => s.corner[g * 3 + j]!).filter((id) => ends.includes(id))
      assert.equal(shared.length, 2, `${name}: neighbors that don't share the edge`)
    }
  }
  for (const [from, area] of areas) {
    const c = [0, 1, 2].map((k) => new THREE.Vector3().fromArray(graph.cornerPos, from * 9 + k * 3))
    const whole = new THREE.Triangle(c[0]!, c[1]!, c[2]!).getArea()
    assert.ok(Math.abs(area - whole) < 1e-3 * whole + 1e-6, `${name}: face ${from} has ${area} of ${whole}`)
  }
}

const faceAt = (g: THREE.BufferGeometry, from: P3, to: P3) => {
  const o = new THREE.Vector3(...from)
  const hit = ensureBoundsTree(g).raycastFirst(new THREE.Ray(o, new THREE.Vector3(...to).sub(o).normalize()), THREE.FrontSide)!
  return { face: hit.faceIndex!, at: hit.point.toArray() as P3 }
}

const block = new THREE.BoxGeometry(300, 200, 150)
const onBlock = faceAt(block, [140, 90, 200], [139, 88, 0])
check('huge block', block, onBlock.face, onBlock.at, 15, 2, 4000)

// Needles 80 mm long and 0.26 mm wide: about two pieces for each 2 mm of each.
const pen = new THREE.CylinderGeometry(4, 4, 80, 96)
const onPen = faceAt(pen, [30, 3, 1], [0, 3, 0])
check('pen', pen, onPen.face, onPen.at, 15, 2, 12000)

const ball = new THREE.SphereGeometry(20, 64, 48)
const onBall = faceAt(ball, [50, 20, 10], [0, 0, 0])
const graph = surfaceGraph(ensureBoundsTree(ball))
const small = new LocalSurface(graph, onBall.face, onBall.at, 10, 4)
assert.equal(small.source.length, 1, 'nothing is cut up before it is asked for')
assert.ok(small.whole(small.start) && [0, 1, 2].every((k) => small.whole(small.across(small.start, k))), 'small triangles are used as they are')
console.log('ok - big triangles are split where a sticker goes')
