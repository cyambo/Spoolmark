import assert from 'node:assert/strict'
import * as THREE from 'three'
import { assertManifold } from './manifold'
import { shellsByMix } from './projectedStickers'
import { cellSolid, projectStickerField, shellOffsets, wrapSideAngles } from './stickerProjection'
import { cellLiftsFor, STACK_GAP_MM } from './stickerStack'
import { RAISE_OVERSHOOT_MM } from './stickerFrame'
import { TEST_MODELS } from './testModels'

type V3 = [number, number, number]

/** STL-style (non-indexed, Z-up) copy of a three.js shape, as the app loads it. */
function asStl(geometry: THREE.BufferGeometry) {
  geometry.rotateX(Math.PI / 2)
  const g = geometry.index ? geometry.toNonIndexed() : geometry
  g.computeVertexNormals()
  return g
}

const R = 10
const cylinder = () => asStl(new THREE.CylinderGeometry(R, R, 40, 96, 8))

function wrapSticker(
  over: Partial<{ position: V3; normal: V3; rotation: number; width: number; height: number; noWrapBack: boolean }>,
) {
  return {
    position: [0, -R, 0] as V3,
    normal: [0, -1, 0] as V3,
    rotation: Math.PI / 2, // upright on a Z-up wall
    width: 20,
    height: 12,
    mapping: 'wrap' as const,
    mode: 'raise' as const,
    raiseMm: 0.4,
    ...over,
  }
}

/** Around a cylinder the wrap is an exact unroll: arc length = angle × radius. */
function testCylinderUnrollsExactly() {
  const field = projectStickerField(cylinder(), wrapSticker({ width: 40 }), 100, 30)
  assert.equal(field.coverage, 1)
  const cols = field.gridW + 1
  for (const hit of field.hits) {
    const r = Math.hypot(hit!.point.x, hit!.point.y)
    assert.ok(Math.abs(r - R) < 0.02, `off the surface: r = ${r}`)
  }
  const mid = 15
  for (const i of [0, 25, 75, 100]) {
    const hit = field.hits[mid * cols + i]!
    const arc = (i / field.gridW - 0.5) * 40
    const angle = Math.atan2(hit.point.x, -hit.point.y)
    assert.ok(Math.abs(angle * R - arc) < 0.05, `column ${i}: arc ${arc} but angle·R ${angle * R}`)
  }
  // Image top (row 0) is up, bottom row down.
  assert.ok(field.hits[50]!.point.z > 5.9)
  assert.ok(field.hits[30 * cols + 50]!.point.z < -5.9)
}

/** Wider than the way round: covers the back and laps over itself there. */
function testWideStickerWrapsAndLaps() {
  const width = 80 // circumference ≈ 62.8 mm
  const field = projectStickerField(cylinder(), wrapSticker({ width }), 200, 20)
  assert.equal(field.coverage, 1)
  const cols = field.gridW + 1
  // Both ends pass the back (180°).
  for (const i of [0, field.gridW]) {
    const hit = field.hits[10 * cols + i]!
    const angle = Math.abs(Math.atan2(hit.point.x, -hit.point.y))
    assert.ok(angle < Math.PI * 0.8, `end ${i} should have wrapped past the back (angle ${angle})`)
  }
  const layers = field.overlapLayer!
  let lapped = 0
  for (let gx = 0; gx < field.gridW; gx++) if (layers[10 * field.gridW + gx] > 0) lapped++
  const overlapMm = width - 2 * Math.PI * R
  const expected = (overlapMm / width) * field.gridW
  assert.ok(Math.abs(lapped - expected) <= 4, `lapped ${lapped} cells, expected ≈ ${expected.toFixed(1)}`)
  // Nothing near the front center laps.
  assert.equal(layers[10 * field.gridW + field.gridW / 2], 0)
  // One end lies wholly on top of the other, as vinyl would: the +x end.
  for (let gx = 0; gx < field.gridW; gx++) {
    const lap = layers[10 * field.gridW + gx]
    if (gx < field.gridW / 2) assert.equal(lap, 0, `-x end lifted at column ${gx}`)
    else if (gx >= field.gridW - lapped) assert.equal(lap, 1, `+x end not on top at column ${gx}`)
  }
}

/** Laps print one layer up, every shell stays watertight. */
async function testLappedShellsAreManifoldAndClear() {
  const sticker = wrapSticker({ width: 80 })
  const field = projectStickerField(cylinder(), sticker, 120, 10)
  const lifts = cellLiftsFor(field, sticker, [])
  const lap = 0.4 + STACK_GAP_MM + RAISE_OVERSHOOT_MM
  let lifted = 0
  for (let i = 0; i < lifts.length; i++) {
    assert.ok(Math.abs(lifts[i] - field.overlapLayer![i] * lap) < 1e-6)
    if (lifts[i] > 0) lifted++
  }
  assert.ok(lifted > 0)
  const { inner, outer } = shellOffsets(sticker)
  const cells = new Int16Array(field.gridW * field.gridH)
  const parts = shellsByMix(field, cells, lifts, inner, outer)
  for (const [, geo] of parts) await assertManifold(geo, 'lapped wrap shell')
  // Lifted inner surface clears the lower lap's outer surface.
  assert.ok(inner + lap > outer, 'lap must sit on top of the lower layer')
}

/** Over a box edge the sticker folds onto the next face instead of stopping. */
function testFoldsOverBoxEdge() {
  const box = asStl(new THREE.BoxGeometry(30, 30, 30, 6, 6, 6))
  // On the front wall (y = −15), 4 mm below the top edge, 20 mm tall.
  const sticker = wrapSticker({ position: [0, -15, 11], normal: [0, -1, 0], width: 10, height: 20 })
  const field = projectStickerField(box, sticker, 10, 20)
  assert.equal(field.coverage, 1)
  const top = field.hits[5]!
  // Image top is 10 mm above center: 4 mm reach the edge, 6 mm continue on top.
  assert.ok(Math.abs(top.point.z - 15) < 1e-3, `top row on the top face (z ${top.point.z})`)
  assert.ok(Math.abs(top.point.y - -9) < 0.05, `6 mm over the edge (y ${top.point.y})`)
  assert.ok(top.normal.z > 0.99)
  let printed = 0
  for (let gy = 0; gy < field.gridH; gy++) for (let gx = 0; gx < field.gridW; gx++) if (cellSolid(field, gx, gy)) printed++
  assert.equal(printed, field.gridW * field.gridH, 'every cell prints, including the folded ones')
}

/** An open sheet: the wrap stops at the edge instead of failing. */
function testStopsAtOpenEdge() {
  const plane = asStl(new THREE.PlaneGeometry(20, 20, 10, 10))
  // asStl turned the plane to face −y.
  const sticker = wrapSticker({ position: [0, 0, 0], normal: [0, -1, 0], width: 30, height: 10 })
  const field = projectStickerField(plane, sticker, 30, 10)
  assert.ok(field.coverage > 0.6 && field.coverage < 0.75, `coverage ${field.coverage}`)
  const cols = field.gridW + 1
  assert.equal(field.hits[5 * cols + 0], null)
  assert.ok(field.hits[5 * cols + 15])
}

/** Non-developable surfaces still get a continuous, on-surface wrap. */
function testSphereStaysOnSurface() {
  const sphere = asStl(new THREE.SphereGeometry(15, 64, 48))
  const sticker = wrapSticker({ position: [0, -15, 0], width: 30, height: 30 })
  const field = projectStickerField(sphere, sticker, 40, 40)
  assert.equal(field.coverage, 1)
  for (const hit of field.hits) {
    const r = hit!.point.length()
    assert.ok(r > 14.8 && r < 15.01, `off the sphere: r = ${r}`)
  }
}

/**
 * Lathe poles: every triangle touching the pole has two coincident corners.
 * Walks used to get stuck there (and on STL slivers) and drop the rest of the
 * sticker.
 */
function testCrossesDegeneratePole() {
  const profile = [new THREE.Vector2(0, -20)]
  for (let i = 0; i <= 20; i++) profile.push(new THREE.Vector2(12 + 3 * Math.sin(i / 3), -20 + i * 2))
  profile.push(new THREE.Vector2(0, 20))
  const vase = asStl(new THREE.LatheGeometry(profile, 64))
  // asStl maps lathe y → z, so the bottom pole sits at z = −20.
  const sticker = wrapSticker({ position: [0.3, 0.2, -20], normal: [0, 0, -1], rotation: 0, width: 30, height: 30 })
  const field = projectStickerField(vase, sticker, 30, 30)
  assert.equal(field.coverage, 1, `coverage ${field.coverage}`)
}

/**
 * A thin plate (a press-on nail, a fin): the wrap goes over the rim's face but
 * stops before folding round onto the back, where it used to crumple and lap.
 */
function testStopsAtThinRim() {
  const plate = asStl(new THREE.BoxGeometry(20, 1, 20, 20, 2, 20))
  // asStl turned the plate's 1 mm thickness to z: top face at z = 0.5.
  const sticker = wrapSticker({ position: [0, 0, 0.5], normal: [0, 0, 1], rotation: 0, width: 30, height: 30 })
  const field = projectStickerField(plate, sticker, 60, 60)
  for (const hit of field.hits) {
    if (hit) assert.ok(hit.normal.z > -0.5, `wrapped onto the back: n ${hit.normal.toArray()}`)
  }
  // The top is fully covered.
  const cols = field.gridW + 1
  assert.ok(field.hits[30 * cols + 30] && field.hits[11 * cols + 11] && field.hits[49 * cols + 49])
  // Only where the rim's square corners meet can the sheet lap itself.
  for (let gy = 0; gy < field.gridH; gy++) {
    for (let gx = 0; gx < field.gridW; gx++) {
      if (!field.overlapLayer![gy * field.gridW + gx]) continue
      const hit = field.hits[gy * cols + gx]!
      assert.ok(hit.normal.z < 0.5, `lap on the top face at ${gx},${gy}`)
    }
  }
}

/** "Don't wrap to back": a wide sticker stops at the cylinder's sides. */
function testNoWrapBackStopsAtSides() {
  const full = projectStickerField(cylinder(), wrapSticker({ width: 80 }), 160, 20)
  const sides = wrapSideAngles(full)
  assert.ok(sides.left >= 90 && sides.right >= 90, `sides ${JSON.stringify(sides)}`)
  assert.ok(sides.top < 40 && sides.bottom < 40, `sides ${JSON.stringify(sides)}`)

  const front = projectStickerField(cylinder(), wrapSticker({ width: 80, noWrapBack: true }), 160, 20)
  let kept = 0
  for (const hit of front.hits) {
    if (!hit) continue
    kept++
    assert.ok(hit.normal.y < 1e-3, `on the back: n ${hit.normal.toArray()}`)
  }
  // Half the circumference (≈ 31.4 mm) of the 80 mm sticker stays.
  const share = kept / front.hits.length
  assert.ok(share > 0.33 && share < 0.42, `kept ${share}`)
  const after = wrapSideAngles(front)
  assert.ok(after.left <= 90.5 && after.right <= 90.5)
}

/**
 * Folded down into a groove and up again, or run over a bump and back to
 * itself, a sheet has not been round anything: that is no lap. Lifting it as
 * one left blocks of the sticker standing off the model.
 */
function testFoldsAreNotLaps() {
  // A plate with a deep groove and, across it, a tall round bump.
  const plate = new THREE.PlaneGeometry(40, 40, 120, 120)
  const pos = plate.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const groove = Math.max(0, 1 - Math.abs(x - 3) / 1.2) * 5
    const bump = 4 * Math.exp(-((x + 5) ** 2 + (y - 2) ** 2) / 3)
    pos.setZ(i, bump - groove)
  }
  const g = plate.toNonIndexed()
  g.computeVertexNormals()
  const field = projectStickerField(
    g,
    wrapSticker({ position: [0, 0, 0], normal: [0, 0, 1], rotation: 0, width: 24, height: 24 }),
    96,
    96,
  )
  assert.ok(field.overlapLayer!.every((l) => l === 0), 'a fold was lifted as a lap')
  assert.ok(field.coverage > 0.9, `coverage ${field.coverage}`)
}

/**
 * A curved thin shell (a press-on nail): the sticker runs right to both side
 * rims, even placed off-center with "Don't wrap to back" on, where the far
 * side turns past 90° from the placement normal just before its rim. It used
 * to stop a grid cell short of every rim, and well short of the far one.
 */
function testReachesRimOfCurvedShell() {
  const R = 8
  const T = 0.8
  const from = (15 * Math.PI) / 180
  const to = (165 * Math.PI) / 180
  const shape = new THREE.Shape()
  shape.absarc(0, 0, R, from, to, false)
  shape.absarc(0, 0, R - T, to, from, true)
  shape.closePath()
  const nail = new THREE.ExtrudeGeometry(shape, { depth: 16, bevelEnabled: false, curveSegments: 96 })
  nail.computeVertexNormals()
  const at = (60 * Math.PI) / 180
  const normal: V3 = [Math.cos(at), Math.sin(at), 0]
  const cell = 0.4
  for (const noWrapBack of [true, false]) {
    const sticker = wrapSticker({
      position: [R * normal[0], R * normal[1], 8],
      normal,
      width: 30,
      height: 12,
      noWrapBack,
    })
    const field = projectStickerField(nail, sticker, 75, 30)
    let lo = Infinity
    let hi = -Infinity
    for (const hit of field.hits) {
      if (!hit) continue
      const radial = new THREE.Vector3(hit.point.x, hit.point.y, 0).normalize()
      assert.ok(hit.normal.dot(radial) > -0.5, `on the underside: ${hit.point.toArray()}`)
      if (Math.hypot(hit.point.x, hit.point.y) < R - 0.05) continue
      const angle = Math.atan2(hit.point.y, hit.point.x)
      lo = Math.min(lo, angle)
      hi = Math.max(hi, angle)
    }
    const shortOf = (a: number) => (a * R).toFixed(2)
    assert.ok((lo - from) * R < cell / 2, `noWrapBack ${noWrapBack}: ${shortOf(lo - from)} mm short of the near rim`)
    assert.ok((to - hi) * R < cell / 2, `noWrapBack ${noWrapBack}: ${shortOf(to - hi)} mm short of the far rim`)
  }
}


/**
 * Inside a box (a tray): a sticker bigger than the floor climbs the walls,
 * and in each inside corner the sheet coming up from the floor and the one
 * coming round from the next wall used to meet on the same wall, both on the
 * model, and print as specks of both. Each spot gets one of them.
 */
function testInsideCornerDoesNotDoubleUp() {
  // The inside of a 20 mm box: flip the winding so the faces look inwards.
  const box = asStl(new THREE.BoxGeometry(20, 20, 20, 40, 40, 40))
  const pos = box.getAttribute('position')
  for (let i = 0; i < pos.count; i += 3) {
    const x = pos.getX(i + 1), y = pos.getY(i + 1), z = pos.getZ(i + 1)
    pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2))
    pos.setXYZ(i + 2, x, y, z)
  }
  box.computeVertexNormals()
  const sticker = wrapSticker({ position: [2, 1, -10], normal: [0, 0, 1], rotation: 0.3, width: 44, height: 44 })
  const field = projectStickerField(box, sticker, 88, 88)
  const cols = field.gridW + 1
  // Each cell drawn on the wall it lies on, in 0.1 mm dots: a dot drawn twice
  // is where two parts of the image share a spot. (There is no way round a
  // tray, so a second layer would be as wrong.) A crease may be squeezed
  // small, but it is one layer still.
  const DOTS = 200
  const drawn = new Map<string, Uint8Array>()
  let onFloor = 0
  let lone = 0
  let doubled = 0
  for (let gy = 0; gy < field.gridH; gy++) {
    for (let gx = 0; gx < field.gridW; gx++) {
      if (!cellSolid(field, gx, gy)) continue
      const at = [gy * cols + gx, gy * cols + gx + 1, (gy + 1) * cols + gx + 1, (gy + 1) * cols + gx].map((k) => field.hits[k]!)
      const n = new THREE.Vector3()
      for (const h of at) n.add(h.normal)
      if (n.normalize().z > 0.9) onFloor++
      // The wall all four corners lie on; one bent over an edge is on none.
      const flat = [0, 1, 2].flatMap((axis) => [-10, 10].map((side) => ({ axis, side })))
        .find(({ axis, side }) => at.every((h) => Math.abs(h.point.getComponent(axis) - side) < 1e-3))
      if (!flat) continue
      const q = at.map((h) => [0, 1, 2].filter((a) => a !== flat.axis).map((a) => (h.point.getComponent(a) + 10) * (DOTS / 20)))
      const key = `${flat.axis},${flat.side}`
      if (!drawn.has(key)) drawn.set(key, new Uint8Array(DOTS * DOTS))
      const dots = drawn.get(key)!
      const [xs, ys] = [q.map((p) => p[0]!), q.map((p) => p[1]!)]
      for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(DOTS, Math.max(...ys)); y++) {
        for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(DOTS, Math.max(...xs)); x++) {
          let inside = false
          for (let k = 0; k < 4; k++) {
            const [[ax, ay], [bx, by]] = [q[k]!, q[(k + 1) % 4]!] as [[number, number], [number, number]]
            if (ay > y + 0.5 !== by > y + 0.5 && x + 0.5 < ax + ((y + 0.5 - ay) / (by - ay)) * (bx - ax)) inside = !inside
          }
          if (!inside) continue
          if (dots[y * DOTS + x]) doubled++
          else lone++
          dots[y * DOTS + x] = 1
        }
      }
    }
  }
  // The whole floor (20 × 20 mm of 0.5 mm cells) is still covered.
  assert.ok(onFloor >= 0.95 * 40 * 40, `floor cells ${onFloor}`)
  // No two parts of the image share a spot. Cells have straight sides, so in a
  // crease neighbors lie a hair over each other; two sheets on one wall would
  // come to several times that.
  assert.ok(doubled < 0.006 * lone, `${doubled} of ${lone} dots lie on another part of the sticker`)
  // The slack goes into creases in the four corners, rather than leaving gaps.
  assert.ok(field.coverage > 0.95, `gaps in the corners: coverage ${field.coverage}`)
}


/**
 * A tray: with "Don't wrap to back" a sticker bigger than the floor climbs the
 * walls and stops at the rim, instead of going over it and down the outside.
 * Without it, it still goes over. A low ridge is draped over either way.
 */
function testStopsAtRimOfHollow() {
  // Floor at z = 2, walls 3 mm thick up to z = 10, ground outside at z = 0.
  const tray = new THREE.PlaneGeometry(40, 40, 160, 160)
  const pos = tray.getAttribute('position')
  const wall = (x: number, y: number) => {
    const r = Math.max(Math.abs(x), Math.abs(y))
    return r <= 12 + 1e-6 ? 2 : r <= 15 + 1e-6 ? 10 : 0
  }
  for (let i = 0; i < pos.count; i++) pos.setZ(i, wall(pos.getX(i), pos.getY(i)))
  const g = tray.toNonIndexed()
  g.computeVertexNormals()
  const sticker = (noWrapBack: boolean) =>
    wrapSticker({ position: [0, 0, 2], normal: [0, 0, 1], rotation: 0, width: 50, height: 50, noWrapBack })
  const inside = projectStickerField(g, sticker(true), 100, 100)
  let climbed = 0
  for (const hit of inside.hits) {
    if (!hit) continue
    const r = Math.max(Math.abs(hit.point.x), Math.abs(hit.point.y))
    assert.ok(r < 12.3, `over the rim at ${hit.point.toArray().map((v) => v.toFixed(2))}`)
    if (hit.point.z > 9) climbed++
  }
  assert.ok(climbed > 0, 'should climb the walls to the rim')
  const over = projectStickerField(g, sticker(false), 100, 100)
  assert.ok(
    over.hits.some((hit) => hit && Math.max(Math.abs(hit.point.x), Math.abs(hit.point.y)) > 15),
    'without "Don\'t wrap to back" the sticker goes over the rim',
  )

  // A 2 mm high, 6 mm wide ridge across a plate is still draped over, back to the plate beyond.
  const plate = new THREE.PlaneGeometry(40, 20, 160, 80)
  const pp = plate.getAttribute('position')
  for (let i = 0; i < pp.count; i++) pp.setZ(i, Math.abs(pp.getX(i) - 7) < 3 ? 2 : 0)
  const pg = plate.toNonIndexed()
  pg.computeVertexNormals()
  const ridge = projectStickerField(
    pg,
    wrapSticker({ position: [0, 0, 0], normal: [0, 0, 1], rotation: 0, width: 30, height: 10, noWrapBack: true }),
    75,
    25,
  )
  assert.ok(ridge.hits.some((hit) => hit && hit.point.x > 11 && hit.point.z < 0.1), 'stopped at a low ridge')
}

/**
 * Over ribs the wrap goes down one rib wall, across the gap and up the next
 * (a concave fold, not a rim), clicked mid-rib or right on a rib's edge.
 */
function testFollowsRibs() {
  const ribbed = TEST_MODELS.find((m) => m.name === 'ribbed_block')!.build()
  // Rib tops at z = 7.5, 0.8 mm wide every 1.6 mm (x = 0 is a rib's edge).
  for (const x of [0.4, 0]) {
    const field = projectStickerField(
      ribbed,
      wrapSticker({ position: [x, 0, 7.5], normal: [0, 0, 1], rotation: 0, width: 12, height: 12 }),
      30,
      30,
    )
    assert.ok(field.coverage > 0.8, `clicked at x = ${x}: coverage ${field.coverage.toFixed(2)}`)
    const zs = field.hits.filter(Boolean).map((h) => h!.point.z)
    assert.ok(Math.min(...zs) < 6.1, 'reaches down into the gaps')
  }
}

/**
 * A molding with a small lip under it (a boat's gunwale): as thin as a plate,
 * but the lip is a step, not the plate's other side. The wrap goes on below.
 */
function testCrossesLipOfMolding() {
  const shape = new THREE.Shape(
    [[0, 0], [10, 0], [10, 17], [10.6, 17], [10.6, 20], [0, 20]].map(([x, y]) => new THREE.Vector2(x, y)),
  )
  const g = new THREE.ExtrudeGeometry(shape, { depth: 30, bevelEnabled: false })
  g.computeVertexNormals()
  for (const noWrapBack of [true, false]) {
    const at = wrapSticker({ position: [10.6, 18.5, 15], normal: [1, 0, 0], rotation: 0, width: 8, height: 8, noWrapBack })
    const field = projectStickerField(g, at, 40, 40)
    const below = field.hits.filter((h) => h && h.point.x < 10.01 && h.point.y < 16.9).length
    assert.ok(below > 200, `noWrapBack ${noWrapBack}: ${below} samples below the lip`)
    assert.ok(field.coverage > 0.95, `noWrapBack ${noWrapBack}: coverage ${field.coverage}`)
  }
}

/** How a flat side is cut into triangles says nothing about the model, so nothing about the sticker either. */
function testTriangulationDoesNotMatter() {
  const covered = [1, 4, 20].map((n) => {
    const box = new THREE.BoxGeometry(40, 30, 20, n, n, n)
    const at = wrapSticker({ position: [18, 13, 10], normal: [0, 0, 1], rotation: 0.4, width: 12, height: 12 })
    return projectStickerField(box, at, 60, 60).coverage
  })
  assert.ok(Math.min(...covered) > 0.85, `coverage ${covered}`)
  assert.ok(Math.max(...covered) - Math.min(...covered) < 0.04, `coverage ${covered}`)
}

const tests: [string, () => void | Promise<void>][] = [
  ['followsRibs', testFollowsRibs],
  ['cylinderUnrollsExactly', testCylinderUnrollsExactly],
  ['wideStickerWrapsAndLaps', testWideStickerWrapsAndLaps],
  ['lappedShellsAreManifoldAndClear', testLappedShellsAreManifoldAndClear],
  ['foldsOverBoxEdge', testFoldsOverBoxEdge],
  ['stopsAtOpenEdge', testStopsAtOpenEdge],
  ['sphereStaysOnSurface', testSphereStaysOnSurface],
  ['crossesDegeneratePole', testCrossesDegeneratePole],
  ['stopsAtThinRim', testStopsAtThinRim],
  ['noWrapBackStopsAtSides', testNoWrapBackStopsAtSides],
  ['foldsAreNotLaps', testFoldsAreNotLaps],
  ['insideCornerDoesNotDoubleUp', testInsideCornerDoesNotDoubleUp],
  ['stopsAtRimOfHollow', testStopsAtRimOfHollow],
  ['reachesRimOfCurvedShell', testReachesRimOfCurvedShell],
  ['crossesLipOfMolding', testCrossesLipOfMolding],
  ['triangulationDoesNotMatter', testTriangulationDoesNotMatter],
]

let failed = 0
for (const [name, fn] of tests) {
  try {
    await fn()
    console.log(`ok - ${name}`)
  } catch (err) {
    failed++
    console.error(`fail - ${name}`)
    console.error(err)
  }
}
if (failed) {
  console.error(`${failed} failed`)
  process.exit(1)
}
console.log(`All ${tests.length} passed`)
