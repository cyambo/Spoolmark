import assert from 'node:assert/strict'
import * as THREE from 'three'
import { assertManifold, getManifold } from './manifold'
import { shellsByMix } from './projectedStickers'
import { cellSolid, projectStickerField, shellOffsets, wrapSideAngles } from './stickerProjection'
import { cellLiftsFor, STACK_GAP_MM } from './stickerStack'
import { RAISE_OVERSHOOT_MM } from './stickerFrame'
import { tornShare, wrapOverlapLayers } from './stickerWrap'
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

/** A hole drilled in a curved wall is spanned too, and the wall past it keeps its sticker. */
async function testBridgesHoleInCurvedWall() {
  const { Manifold } = await getManifold()
  const tube = Manifold.cylinder(40, 15, 15, 128, true).subtract(Manifold.cylinder(42, 11, 11, 128, true))
  // A 10 mm hole through the front wall (-y).
  const drill = Manifold.cylinder(12, 5, 5, 96).rotate([90, 0, 0]).translate([0, -8, 0])
  const mesh = tube.subtract(drill).getMesh()
  const pos = new Float32Array(mesh.triVerts.length * 3)
  mesh.triVerts.forEach((v, i) => pos.set(mesh.vertProperties.subarray(v * mesh.numProp, v * mesh.numProp + 3), i * 3))
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geometry.computeVertexNormals()
  // Centered 9 mm of arc to the side of the hole, 24 mm wide: reaches past it.
  const a = 9 / 15
  const sticker = wrapSticker({
    position: [15 * Math.sin(a), -15 * Math.cos(a), 0],
    normal: [Math.sin(a), -Math.cos(a), 0],
    width: 24,
    height: 20,
  })
  const field = projectStickerField(geometry, sticker, 96, 80)
  const points = field.hits.flatMap((h) => (h ? [h.point] : []))
  for (const p of points) assert.ok(Math.abs(Math.hypot(p.x, p.y) - 15) < 0.05, `off the outer wall at ${p.x}, ${p.y}, ${p.z}`)
  // Past the hole, above and below it.
  for (const z of [-8, 8]) {
    assert.ok(points.some((p) => p.x < -1.5 && Math.abs(p.z - z) < 1), `nothing past the hole at z = ${z}`)
  }
}

/** A hole in a flat face is bridged, not wrapped into: the plate past it keeps its sticker. */
async function testBridgesHoleInFlatFace() {
  const shape = new THREE.Shape().moveTo(-30, -30).lineTo(30, -30).lineTo(30, 30).lineTo(-30, 30).closePath()
  shape.holes.push(new THREE.Path().absarc(0, 0, 8, 0, Math.PI * 2, true))
  const plate = new THREE.ExtrudeGeometry(shape, { depth: 5, bevelEnabled: false, curveSegments: 64 })
  plate.computeVertexNormals()
  for (const noWrapBack of [false, true]) {
    const sticker = wrapSticker({ position: [12, 0, 5], normal: [0, 0, 1], rotation: 0, width: 24, height: 24, noWrapBack })
    const field = projectStickerField(plate, sticker, 96, 96)
    const points = field.hits.flatMap((h) => (h ? [h.point] : []))
    for (const p of points) {
      assert.ok(Math.abs(p.z - 5) < 0.01, `went into the hole: z = ${p.z}`)
      assert.ok(Math.hypot(p.x, p.y) > 7.95, `over the air at ${p.x}, ${p.y}`)
    }
    // The plate beside and beyond the hole is still covered, out to x = 0.
    for (const y of [-11, 11]) {
      assert.ok(points.some((p) => p.x < 0.5 && Math.abs(p.y - y) < 0.5), `nothing at x = 0, y = ${y}`)
    }
    // The sticker's edge follows the rim, and still makes a watertight solid.
    assert.ok(points.filter((p) => Math.hypot(p.x, p.y) < 8.03).length > 20, 'edge stops short of the rim')
    const cells = new Int16Array(field.gridW * field.gridH)
    const { inner, outer } = shellOffsets(sticker)
    const parts = shellsByMix(field, cells, cellLiftsFor(field, sticker, []), inner, outer)
    for (const [, geo] of parts) await assertManifold(geo, 'wrap shell round a hole')
    // Only the half disk over the hole is missing (≈ 100 of 576 mm²).
    assert.ok(field.coverage > 0.8 && field.coverage < 0.85, `coverage ${field.coverage}`)
  }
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
 * Where a wrap bunches up on a tight rim, cells a few apart land on the same
 * spot facing the same way without going round anything. That is a crumple,
 * not a lap: lifting it left blocks of the sticker standing off the model.
 */
function testCrumpleIsNotALap() {
  // One row of 16 cells that runs out 8 cells and folds flat back on itself.
  const gridW = 16
  const gridH = 1
  const cell = 0.5
  const up = new THREE.Vector3(0, 0, 1)
  const hits: { point: THREE.Vector3; normal: THREE.Vector3; u: number; v: number }[] = []
  for (let j = 0; j <= gridH; j++) {
    for (let i = 0; i <= gridW; i++) {
      const x = (i <= 8 ? i : 16 - i) * cell
      hits.push({ point: new THREE.Vector3(x, j * cell, 0), normal: up, u: i / gridW, v: j / gridH })
    }
  }
  const layers = wrapOverlapLayers(hits, gridW, gridH, gridW * cell, gridH * cell)
  assert.ok(layers.every((l) => l === 0), `crumple lifted: ${[...layers].join(',')}`)

  // The same row bent once round a cylinder does lap (the normal turns 360°).
  const ring = 12
  const round: typeof hits = []
  for (let j = 0; j <= gridH; j++) {
    for (let i = 0; i <= gridW; i++) {
      const a = (i / ring) * Math.PI * 2
      const n = new THREE.Vector3(Math.sin(a), 0, Math.cos(a))
      round.push({ point: n.clone().multiplyScalar(2).setY(j * cell), normal: n, u: i / gridW, v: j / gridH })
    }
  }
  const lapped = wrapOverlapLayers(round, gridW, gridH, gridW * cell, gridH * cell)
  assert.ok(lapped.some((l) => l > 0), 'a real lap round a cylinder was not lifted')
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
 * model, and print as specks of both. The part laid first stays.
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
  type Cell = { gx: number; gy: number; c: THREE.Vector3; n: THREE.Vector3 }
  const cells: Cell[] = []
  let onFloor = 0
  for (let gy = 0; gy < field.gridH; gy++) {
    for (let gx = 0; gx < field.gridW; gx++) {
      if (!cellSolid(field, gx, gy)) continue
      const corners = [gy * cols + gx, gy * cols + gx + 1, (gy + 1) * cols + gx, (gy + 1) * cols + gx + 1]
      const c = new THREE.Vector3()
      const n = new THREE.Vector3()
      for (const k of corners) {
        c.add(field.hits[k]!.point)
        n.add(field.hits[k]!.normal)
      }
      c.multiplyScalar(0.25)
      n.normalize()
      if (n.z > 0.9) onFloor++
      cells.push({ gx, gy, c, n })
    }
  }
  // The whole floor (20 × 20 mm of 0.5 mm cells) is still covered.
  assert.ok(onFloor >= 0.95 * 40 * 40, `floor cells ${onFloor}`)
  // No two parts of the image share a spot.
  const key = (v: THREE.Vector3) => `${Math.round(v.x / 0.5)},${Math.round(v.y / 0.5)},${Math.round(v.z / 0.5)}`
  const at = new Map<string, Cell[]>()
  for (const cell of cells) {
    const k = key(cell.c)
    const list = at.get(k)
    if (list) list.push(cell)
    else at.set(k, [cell])
  }
  let doubled = 0
  for (const list of at.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!
        const b = list[j]!
        if (Math.abs(a.gx - b.gx) <= 3 && Math.abs(a.gy - b.gy) <= 3) continue
        // A lap lifted onto the layer below is fine; two sheets on one layer are not.
        if (field.overlapLayer![a.gy * field.gridW + a.gx] !== field.overlapLayer![b.gy * field.gridW + b.gx]) continue
        if (a.n.dot(b.n) > 0.5 && a.c.distanceTo(b.c) < 0.3) doubled++
      }
    }
  }
  assert.equal(doubled, 0, `${doubled} cells lie on another part of the sticker`)
  assert.ok(field.crumpled, 'expected the corners to crumple')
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

/** A bumpy sheet: columns walked on their own drift apart on it. */
function testBumpySurfaceDoesNotTear() {
  const plane = new THREE.PlaneGeometry(60, 60, 240, 240)
  const pos = plane.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    pos.setZ(i, 2.5 * Math.sin(pos.getX(i) * 0.8) * Math.sin(pos.getY(i) * 0.8))
  }
  const geometry = plane.toNonIndexed()
  const sticker = wrapSticker({ position: [0, 0, 0], normal: [0, 0, 1], rotation: 0, width: 30, height: 30 })
  const field = projectStickerField(geometry, sticker, 60, 60)
  const xs = Array.from({ length: 61 }, (_, i) => i / 2 - 15)
  const hits = field.hits.map((h) => (h ? { point: h.point } : null))
  // Some of it has to stretch; walked column by column, over a third was torn.
  assert.ok(tornShare(hits, xs, xs) < 0.2, `torn share ${tornShare(hits, xs, xs)}`)
  assert.ok(field.coverage > 0.9, `coverage ${field.coverage}`)
}

const tests: [string, () => void | Promise<void>][] = [
  ['bumpySurfaceDoesNotTear', testBumpySurfaceDoesNotTear],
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
  ['crumpleIsNotALap', testCrumpleIsNotALap],
  ['insideCornerDoesNotDoubleUp', testInsideCornerDoesNotDoubleUp],
  ['stopsAtRimOfHollow', testStopsAtRimOfHollow],
  ['reachesRimOfCurvedShell', testReachesRimOfCurvedShell],
  ['bridgesHoleInFlatFace', testBridgesHoleInFlatFace],
  ['bridgesHoleInCurvedWall', testBridgesHoleInCurvedWall],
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
