import assert from 'node:assert/strict'
import * as THREE from 'three'
import { bedHolePolygon, clipToRect, convexHull, growConvex, segmentOutside, type Pt } from './bedHole'

const area = (p: readonly Pt[]) =>
  p.reduce((s, a, i) => {
    const b = p[(i + 1) % p.length]!
    return s + a[0] * b[1] - b[0] * a[1]
  }, 0) / 2
const inside = (poly: readonly Pt[], [x, y]: Pt) =>
  poly.every((p, i) => {
    const q = poly[(i + 1) % poly.length]!
    return (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]) >= -1e-9
  })

// The hull drops inner and collinear points and runs counter-clockwise.
const square: Pt[] = [[0, 0], [1, 0], [2, 0], [2, 2], [0, 2], [1, 1]]
const hull = convexHull(square)
assert.equal(hull.length, 4)
assert.ok(Math.abs(area(hull) - 4) < 1e-9)

// Growing keeps it convex and adds about the margin all round.
const grown = growConvex(hull, 1)
assert.ok(area(grown) > 4 + 4 * 2 && area(grown) < 4 + 4 * 2 + Math.PI + 1e-9)
assert.ok(inside(grown, [-0.9, 1]) && !inside(grown, [-1.1, 1]))

// Clipping to the plate keeps only the part on it.
const clipped = clipToRect([[-10, -1], [10, -1], [10, 1], [-10, 1]], 5, 5)
assert.ok(Math.abs(area(clipped) - 20) < 1e-9)
assert.equal(clipToRect([[20, 20], [21, 20], [21, 21]], 5, 5).length, 0)

// A grid line through the hole is cut in two; one beside it is kept whole.
const box: Pt[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
const cut = segmentOutside([-5, 0], [5, 0], box)
assert.equal(cut.length, 2)
assert.deepEqual(cut[0]![1], [-1, 0])
assert.deepEqual(cut[1]![0], [1, 0])
assert.equal(segmentOutside([-5, 3], [5, 3], box).length, 1)
// A line that stops inside keeps only its outer part; one wholly inside goes.
assert.deepEqual(segmentOutside([-5, 0], [0, 0], box), [[[-5, 0], [-1, 0]]])
assert.equal(segmentOutside([-0.5, 0], [0.5, 0], box).length, 0)

// A 20 × 10 × 4 mm block on a 100 mm plate: the hole covers its footprint
// with a margin and stays on the plate.
const block = new THREE.BoxGeometry(20, 10, 4).toNonIndexed()
block.translate(30, 0, 2)
const hole = bedHolePolygon(block, null, [30, 0], [100, 100])
assert.ok(hole.length >= 4)
for (const p of [[-10, -5], [10, -5], [10, 5], [-10, 5]] as Pt[]) assert.ok(inside(hole, p))
assert.ok(!inside(hole, [0, 10]) && !inside(hole, [20, 0]))
// Printed on its side (+Y up) the footprint is 20 × 4.
const side = bedHolePolygon(block, [0, 1, 0], [30, -2], [100, 100])
assert.ok(inside(side, [9.5, 1.5]) && !inside(side, [0, 6]))
// Bigger than the plate: the hole stops at the plate's edge.
const big = bedHolePolygon(new THREE.BoxGeometry(300, 10, 4), null, [0, 0], [100, 100])
assert.ok(big.every(([x, y]) => Math.abs(x) < 50 && Math.abs(y) < 50))

console.log('bedHole: ok')
