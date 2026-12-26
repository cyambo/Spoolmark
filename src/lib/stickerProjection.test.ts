import assert from 'node:assert/strict'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  buildProjectedPatch,
  buildProjectedShell,
  cellSolid,
  defaultCellMm,
  projectStickerField,
  stickerProjectionRes,
  projectionFrame,
} from './stickerProjection'
import { ensureBoundsTree } from './boundsTree'
import { TEST_MODELS } from './testModels'
import { twistedSpiralCylinder } from './sampleSpiral'

function cube() {
  const geometry = new THREE.BoxGeometry(20, 20, 20)
  geometry.computeVertexNormals()
  return geometry
}

function testFrontFaceCoverage() {
  const geometry = cube()
  const field = projectStickerField(
    geometry,
    {
      position: [0, 0, 10],
      normal: [0, 0, 1],
      rotation: 0,
      width: 8,
      height: 8,
      wrapDeg: 80,
    },
    8,
    8,
  )
  assert.ok(field.coverage > 0.95, `coverage ${field.coverage}`)
  const patch = buildProjectedPatch(field, 0.05)
  assert.ok(patch)
  patch!.computeBoundingBox()
  const size = new THREE.Vector3()
  patch!.boundingBox!.getSize(size)
  assert.ok(size.x > 6, `size.x ${size.x}`)
  assert.ok(size.y > 6, `size.y ${size.y}`)
  assert.ok(size.z < 1.2, `size.z ${size.z}`)
  geometry.dispose()
  patch!.dispose()
}

/** Planar rays stop at the facing face — they do not crawl onto a 90° neighbor. */
function testDropsOffCubeEdge() {
  const geometry = cube()
  const field = projectStickerField(
    geometry,
    {
      position: [9, 0, 10],
      normal: [0, 0, 1],
      rotation: 0,
      width: 8,
      height: 8,
      wrapDeg: 80,
    },
    10,
    10,
  )
  const hits = field.hits.filter((h): h is NonNullable<typeof h> => !!h)
  assert.ok(hits.length > 20, `hits ${hits.length}`)
  // Partial coverage: the overhang past x=10 misses the front face.
  assert.ok(field.coverage < 0.95, `coverage ${field.coverage}`)
  assert.ok(field.coverage > 0.35, `coverage ${field.coverage}`)
  for (const hit of hits) {
    // Stay on the +Z face — no side-face crawl (x ≈ ±10 with z < 10).
    assert.ok(hit.point.z > 9.6, `z ${hit.point.z}`)
    assert.ok(Math.abs(hit.point.x) <= 10.15, `x ${hit.point.x}`)
  }
  geometry.dispose()
}

function testWrapDegRejectsGrazingHits() {
  // Curved cylinder: tight wrapDeg must drop grazing flank samples that a
  // looser wrapDeg still keeps — this is the real angle cutoff, not a flat face.
  const radius = 20
  const geometry = plainCylinder(radius)
  // Chord wider than wrapDeg=30 can face: r*sin(30°)*2 ≈ 20, so width 30 forces flanks.
  const target = {
    position: [0, 0, radius] as [number, number, number],
    normal: [0, 0, 1] as [number, number, number],
    rotation: 0,
    width: 30,
    height: 12,
  }
  const tight = projectStickerField(geometry, { ...target, wrapDeg: 30 }, 24, 12)
  const loose = projectStickerField(geometry, { ...target, wrapDeg: 110 }, 24, 12)
  assert.ok(loose.coverage > tight.coverage + 0.08, `loose ${loose.coverage} vs tight ${tight.coverage}`)
  assert.ok(tight.coverage > 0.25, `tight still covers facing band ${tight.coverage}`)
  assert.ok(tight.coverage < 0.92, `tight must drop grazing flanks ${tight.coverage}`)
  assert.equal(tight.wrapDeg, 30)
  assert.equal(loose.wrapDeg, 110)
  geometry.dispose()
}

function testShellHasVolume() {
  const geometry = cube()
  const field = projectStickerField(
    geometry,
    {
      position: [0, 0, 10],
      normal: [0, 0, 1],
      rotation: 0,
      width: 8,
      height: 6,
      wrapDeg: 80,
    },
    8,
    6,
  )
  const shell = buildProjectedShell(field, 0.02, 0.4)
  assert.ok(shell)
  assert.ok((shell!.getAttribute('position')?.count ?? 0) > 24)
  geometry.dispose()
  shell!.dispose()
}

function testSpiralStaysOnSurface() {
  const geometry = twistedSpiralCylinder()
  // Place on the +Z flank of the fluted cylinder (axis = Y).
  const field = projectStickerField(
    geometry,
    {
      position: [0, 0, 10],
      normal: [0, 0, 1],
      rotation: 0,
      width: 10,
      height: 10,
      wrapDeg: 80,
    },
    12,
    12,
  )
  assert.ok(field.coverage > 0.7, `spiral coverage ${field.coverage}`)
  for (const hit of field.hits) {
    if (!hit) continue
    // Tube lives in XZ around Y; radial distance from Y axis should stay near the flutes.
    const r = Math.hypot(hit.point.x, hit.point.z)
    assert.ok(r > 4 && r < 14, `radius ${r}`)
  }
  geometry.dispose()
}

/** Plain Y-axis cylinder — the case where planar DecalGeometry collapses to a thin ring. */
function plainCylinder(radius = 20, height = 40, radial = 48, heightSegs = 24) {
  const geometry = new THREE.CylinderGeometry(radius, radius, height, radial, heightSegs, true)
  geometry.computeVertexNormals()
  return geometry
}

function testSquareWrapsOnCylinder() {
  const radius = 20
  const geometry = plainCylinder(radius)
  const field = projectStickerField(
    geometry,
    {
      position: [0, 0, radius],
      normal: [0, 0, 1],
      rotation: 0,
      width: 12,
      height: 12,
      wrapDeg: 80,
    },
    16,
    16,
  )
  assert.ok(field.coverage > 0.85, `cylinder coverage ${field.coverage}`)

  const patch = buildProjectedPatch(field, 0.04)
  assert.ok(patch)
  patch!.computeBoundingBox()
  const size = new THREE.Vector3()
  patch!.boundingBox!.getSize(size)

  // Square sticker: axial (Y) and wrap (X chord) extents should both stay near 12,
  // not collapse into a thin ring (tiny width or height).
  assert.ok(size.y > 10, `axial size.y ${size.y}`)
  assert.ok(size.x > 9, `wrap size.x ${size.x}`)
  const aspect = size.y / Math.max(size.x, 1e-6)
  assert.ok(aspect > 0.7 && aspect < 1.4, `aspect ${aspect}`)

  for (const hit of field.hits) {
    if (!hit) continue
    const r = Math.hypot(hit.point.x, hit.point.z)
    assert.ok(Math.abs(r - radius) < 0.35, `radius ${r}`)
  }

  geometry.dispose()
  patch!.dispose()
}

function testHollowCylinderDoesNotRingInnerWall() {
  const outer = 20
  const inner = 16
  const height = 36
  const outerShell = plainCylinder(outer, height, 48, 20)
  const innerShell = plainCylinder(inner, height, 48, 20)
  // Negative X scale flips winding so recomputed normals face inward.
  innerShell.scale(-1, 1, 1)
  innerShell.computeVertexNormals()

  const merged = mergeGeometries([outerShell, innerShell], false)
  outerShell.dispose()
  innerShell.dispose()
  assert.ok(merged)
  merged!.computeVertexNormals()

  const field = projectStickerField(
    merged!,
    {
      position: [0, 0, outer],
      normal: [0, 0, 1],
      rotation: 0,
      width: 14,
      height: 14,
      wrapDeg: 80,
    },
    16,
    16,
  )
  const hits = field.hits.filter((h): h is NonNullable<typeof h> => !!h)
  assert.ok(hits.length > 40, `hits ${hits.length}`)
  for (const hit of hits) {
    const r = Math.hypot(hit.point.x, hit.point.z)
    // Stay on the outer wall — a planar decal box would also grab the inner wall (ring).
    assert.ok(r > (outer + inner) / 2, `leaked to inner wall r=${r}`)
  }
  merged!.dispose()
}

/**
 * Deep grooves (brain sulci style): projector must reach valley floors, not only ridges.
 * Built as a wavy heightfield so the test stays self-contained.
 */
function wavyGroovePlate() {
  const width = 48
  const depth = 28
  const segW = 56
  const segD = 32
  const positions: number[] = []
  const indices: number[] = []
  for (let j = 0; j <= segD; j++) {
    for (let i = 0; i <= segW; i++) {
      const u = i / segW
      const v = j / segD
      const x = (u - 0.5) * width
      const z = (v - 0.5) * depth
      // Parallel grooves ~8 units peak-to-trough.
      const y = 4 * Math.cos(u * Math.PI * 5)
      positions.push(x, y, z)
    }
  }
  for (let j = 0; j < segD; j++) {
    for (let i = 0; i < segW; i++) {
      const a = j * (segW + 1) + i
      const b = a + 1
      const c = a + (segW + 1)
      const d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function testCoversDeepGrooves() {
  const geometry = wavyGroovePlate()
  const field = projectStickerField(
    geometry,
    {
      position: [0, 4, 0],
      normal: [0, 1, 0],
      rotation: 0,
      width: 28,
      height: 14,
      wrapDeg: 120,
    },
    36,
    18,
  )
  assert.ok(field.coverage > 0.8, `groove coverage ${field.coverage}`)
  const ys = field.hits.filter((h): h is NonNullable<typeof h> => !!h).map((h) => h.point.y)
  // Must reach into groove floors, not only the ridge tops (~+4).
  assert.ok(Math.min(...ys) < -2.5, `min y ${Math.min(...ys)}`)
  assert.ok(Math.max(...ys) > 2, `max y ${Math.max(...ys)}`)
  const patch = buildProjectedPatch(field, 0.04)
  assert.ok(patch)
  assert.ok((patch!.getIndex()?.count ?? 0) / 3 > 400)
  geometry.dispose()
  patch!.dispose()
}

/** Dense grid on a fine sphere — ray/triangle cracks must not leave interior pinholes. */
function testNoInteriorPinholesOnSphere() {
  const geometry = new THREE.SphereGeometry(18, 64, 48)
  geometry.computeVertexNormals()
  const field = projectStickerField(
    geometry,
    {
      position: [0, 0, 18],
      normal: [0, 0, 1],
      rotation: 0,
      width: 14,
      height: 14,
      wrapDeg: 70,
    },
    32,
    32,
  )
  assert.ok(field.coverage > 0.92, `coverage ${field.coverage}`)

  const cols = field.gridW + 1
  let pinholes = 0
  for (let j = 1; j < field.gridH; j++) {
    for (let i = 1; i < field.gridW; i++) {
      if (field.hits[j * cols + i]) continue
      const neighbors = [
        field.hits[j * cols + (i - 1)],
        field.hits[j * cols + (i + 1)],
        field.hits[(j - 1) * cols + i],
        field.hits[(j + 1) * cols + i],
      ].filter(Boolean).length
      if (neighbors >= 3) pinholes += 1
    }
  }
  assert.equal(pinholes, 0, `interior pinholes ${pinholes}`)

  const patch = buildProjectedPatch(field, 0.04)
  assert.ok(patch)
  // Nearly full sticker: dropped quads from corner misses would leave a sparse mesh.
  const tris = (patch!.getIndex()?.count ?? 0) / 3
  assert.ok(tris > field.gridW * field.gridH * 1.7, `tris ${tris}`)
  geometry.dispose()
  patch!.dispose()
}

/** Faceted cylinder: ray cracks at triangle edges must still fill the square. */
function testFacetedCylinderHasNoPinholes() {
  const geometry = new THREE.CylinderGeometry(20, 20, 40, 24, 12, true)
  geometry.computeVertexNormals()
  const field = projectStickerField(
    geometry,
    {
      position: [0, 0, 20],
      normal: [0, 0, 1],
      rotation: 0,
      width: 14,
      height: 14,
      wrapDeg: 80,
    },
    28,
    28,
  )
  const cols = field.gridW + 1
  let pinholes = 0
  for (let j = 1; j < field.gridH; j++) {
    for (let i = 1; i < field.gridW; i++) {
      if (field.hits[j * cols + i]) continue
      const neighbors = [
        field.hits[j * cols + (i - 1)],
        field.hits[j * cols + (i + 1)],
        field.hits[(j - 1) * cols + i],
        field.hits[(j + 1) * cols + i],
      ].filter(Boolean).length
      if (neighbors >= 3) pinholes += 1
    }
  }
  assert.equal(pinholes, 0, `cylinder pinholes ${pinholes}`)
  assert.ok(field.coverage > 0.9, `coverage ${field.coverage}`)
  geometry.dispose()
}

function testDoesNotCapTorusHole() {
  const geometry = new THREE.TorusGeometry(10, 3.2, 24, 48)
  geometry.computeVertexNormals()
  const field = projectStickerField(
    geometry,
    {
      position: [13.2, 0, 0],
      normal: [1, 0, 0],
      rotation: 0,
      width: 28,
      height: 18,
      wrapDeg: 140,
    },
    24,
    16,
  )
  const hits = field.hits.filter((h): h is NonNullable<typeof h> => !!h)
  assert.ok(hits.length > 20, `hits ${hits.length}`)
  assert.ok(Math.min(...hits.map((h) => h.point.x)) > 0, 'should stay on outer tube')

  const patch = buildProjectedPatch(field, 0.04)
  assert.ok(patch)
  const pos = patch!.getAttribute('position')!
  let holeVerts = 0
  for (let i = 0; i < pos.count; i++) {
    const radial = Math.hypot(pos.getX(i), pos.getY(i))
    if (radial < 6.5 && Math.abs(pos.getZ(i)) < 1.5) holeVerts += 1
  }
  assert.equal(holeVerts, 0, `membraned torus hole with ${holeVerts} verts`)
  geometry.dispose()
  patch!.dispose()
}

/** STL-style (non-indexed, Z-up) copy of a three.js shape, as the app loads it. */
function asStl(geometry: THREE.BufferGeometry) {
  geometry.rotateX(Math.PI / 2)
  const g = geometry.index ? geometry.toNonIndexed() : geometry
  g.computeVertexNormals()
  return g
}

/**
 * Torus knot: rows past the upper strand's silhouette used to land on the
 * strand behind it (≈13 mm deeper) and stay "connected" through the big
 * groove-depth allowance — a detached island in preview and print.
 */
function testKnotDoesNotPaintStrandBehind() {
  const geometry = asStl(new THREE.TorusKnotGeometry(16, 6, 256, 48))
  const sticker = {
    position: [2.5457, -12.8897, 15.1677] as [number, number, number],
    normal: [-0.3415, -0.8708, 0.3537] as [number, number, number],
    rotation: -0.837,
    width: 16,
    height: 16,
  }
  const field = projectStickerField(geometry, sticker, 40, 40)
  const frame = projectionFrame(sticker)
  let kept = 0
  let deepest = 0
  for (const hit of field.hits) {
    if (!hit) continue
    kept++
    deepest = Math.max(deepest, frame.origin.dot(frame.z) - hit.point.dot(frame.z))
  }
  assert.ok(deepest < 10, `far strand painted (deepest hit ${deepest.toFixed(1)} mm)`)
  assert.ok(kept / field.hits.length > 0.6, `near strand lost coverage ${kept / field.hits.length}`)
}

/**
 * The preview patch draws exactly the cells the shell prints. Three-corner
 * edge cells used to get a lone triangle, which turned into long spikes on
 * the steep lower bulge of a vase.
 */
function testPreviewPatchMatchesPrintedCells() {
  const profile: THREE.Vector2[] = [new THREE.Vector2(0, -22)]
  for (let i = 0; i <= 60; i++) {
    const t = i / 60
    profile.push(new THREE.Vector2(10 + 8 * Math.sin(t * Math.PI * 1.6) + 4 * t, t * 44 - 22))
  }
  profile.push(new THREE.Vector2(0, 22))
  const geometry = asStl(new THREE.LatheGeometry(profile, 128))
  const sticker = {
    position: [0, -15.7556, 1.3748] as [number, number, number],
    normal: [0.02, -0.8153, 0.5787] as [number, number, number],
    rotation: 0.0424,
    width: 24,
    height: 24,
  }
  const field = projectStickerField(geometry, sticker, 60, 60)
  const cols = field.gridW + 1
  let printed = 0
  let threeCorner = 0
  for (let gy = 0; gy < field.gridH; gy++) {
    for (let gx = 0; gx < field.gridW; gx++) {
      if (cellSolid(field, gx, gy)) printed++
      const corners = [
        field.hits[gy * cols + gx],
        field.hits[gy * cols + gx + 1],
        field.hits[(gy + 1) * cols + gx],
        field.hits[(gy + 1) * cols + gx + 1],
      ].filter(Boolean).length
      if (corners === 3) threeCorner++
    }
  }
  assert.ok(threeCorner > 0, 'fixture should have ragged three-corner edge cells')
  const patch = buildProjectedPatch(field, 0.42, undefined, { offsetMode: 'normal' })
  assert.ok(patch)
  assert.equal(patch!.index!.count / 3, printed * 2)
}

/** New stickers start at half a nozzle line; a 0.2 mm sticker grid reaches 76 mm before the cap. */
function testDefaultDetailIsHalfANozzleLine() {
  assert.equal(defaultCellMm(0.4), 0.2)
  assert.equal(defaultCellMm(0.6), 0.3)
  assert.equal(defaultCellMm(0.2), 0.1)
  assert.equal(stickerProjectionRes({ width: 20, height: 10, cellMm: 0.2 }).gridW, 100)
  assert.equal(stickerProjectionRes({ width: 76, height: 10, cellMm: 0.2 }).gridW, 380)
}

/** A solid cut from x, y points and 30 mm deep, centered on z. */
function extruded(points: [number, number][], hole?: [number, number][]) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))
  if (hole) shape.holes.push(new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y))))
  const g = new THREE.ExtrudeGeometry(shape, { depth: 30, bevelEnabled: false }).translate(0, 0, -15)
  g.computeVertexNormals()
  return g
}

/** Edge cut-off says how steep a face may be and still get color, not what a steep face cuts off. */
function testSteepWallStillJoins() {
  const step = extruded([[-20, -5], [20, -5], [20, 0], [3, 0], [3, 3], [-20, 3]])
  for (const wrapDeg of [50, 110]) {
    const field = projectStickerField(
      step,
      { position: [0, 3, 0], normal: [0, 1, 0], rotation: 0, width: 16, height: 16, wrapDeg },
      40,
      40,
    )
    const lower = field.hits.filter((h) => h && h.point.x > 3.01 && Math.abs(h.point.y) < 0.01).length
    assert.ok(lower > 300, `cut-off ${wrapDeg}: ${lower} samples on the lower step`)
  }
}

/** The floor under an eave is seen beside it, but is a different place on the part. */
function testDoesNotPaintBelowAnEave() {
  // A roof 2 mm thick reaching 6 mm out over the base it stands on.
  const eave = extruded([[-20, 0], [20, 0], [20, 4], [0, 4], [0, 9], [6, 9], [6, 11], [-20, 11]])
  const field = projectStickerField(
    eave,
    { position: [3, 11, 0], normal: [0, 1, 0], rotation: 0, width: 16, height: 16 },
    40,
    40,
  )
  for (const h of field.hits) assert.ok(!h || h.point.y > 8.99, `painted the base at ${h?.point.toArray()}`)
}

/** Put on the back wall of a hollow, seen through its opening: it stays in there. */
function testClickInsideAHollowStaysInside() {
  const box = extruded(
    [[-10, -10], [10, -10], [10, 10], [-10, 10]],
    [[-8, -8], [8, -8], [8, 8], [-8, 8]],
  )
  const field = projectStickerField(
    box,
    { position: [0, -8, 0], normal: [0, 1, 0], rotation: 0, width: 24, height: 24 },
    40,
    40,
  )
  assert.ok(field.coverage > 0.4, `coverage ${field.coverage}`)
  for (const h of field.hits) assert.ok(!h || Math.abs(h.point.y + 8) < 0.01, `left the floor: ${h?.point.toArray()}`)
}

/**
 * Down a hole in a thin plate, round its wall and out at the bottom past the
 * hole: a wrap must not end up on the underside. There it would take the place
 * of the plate's first layer, which holds it to the bed.
 */
function testStaysOnTopOfAPlateWithHoles() {
  const plate = TEST_MODELS.find((m) => m.name === 'thin_plate')!.build()
  plate.computeBoundingBox()
  const { min } = plate.boundingBox!
  const bvh = ensureBoundsTree(plate)
  for (const [x, y] of [[20.1, -2.6], [-9.7, 6.2], [-10.1, 6.4], [21, 1.8], [-20.3, -5.9]]) {
    const hit = bvh.raycastFirst(new THREE.Ray(new THREE.Vector3(x, y, 50), new THREE.Vector3(0, 0, -1)), THREE.FrontSide)!
    for (const noWrapBack of [true, false]) {
      for (let rotation = 0; rotation < 6; rotation += 1.5) {
        const field = projectStickerField(
          plate,
          { position: hit.point.toArray(), normal: [0, 0, 1], rotation, width: 20, height: 20, mapping: 'wrap', noWrapBack } as Parameters<typeof projectStickerField>[1],
          50,
          50,
        )
        const w = field.gridW + 1
        for (let j = 0; j < field.gridH; j++) {
          for (let i = 0; i < field.gridW; i++) {
            const [a, b, c, d] = [0, 1, w, w + 1].map((o) => field.hits[j * w + i + o]?.point)
            const flat = a && b && c && d && [a, b, c, d].every((p) => p.z < min.z + 1e-3)
            // Cells squeezed onto the rim itself have no area below it.
            assert.ok(!flat || a.distanceTo(d) < 0.2, `click ${x}, ${y}: a cell on the underside`)
          }
        }
      }
    }
  }
}

const tests: [string, () => void][] = [
  ['staysOnTopOfAPlateWithHoles', testStaysOnTopOfAPlateWithHoles],
  ['steepWallStillJoins', testSteepWallStillJoins],
  ['doesNotPaintBelowAnEave', testDoesNotPaintBelowAnEave],
  ['clickInsideAHollowStaysInside', testClickInsideAHollowStaysInside],
  ['defaultDetailIsHalfANozzleLine', testDefaultDetailIsHalfANozzleLine],
  ['frontFaceCoverage', testFrontFaceCoverage],
  ['dropsOffCubeEdge', testDropsOffCubeEdge],
  ['wrapDegRejectsGrazingHits', testWrapDegRejectsGrazingHits],
  ['shellHasVolume', testShellHasVolume],
  ['spiralStaysOnSurface', testSpiralStaysOnSurface],
  ['squareWrapsOnCylinder', testSquareWrapsOnCylinder],
  ['hollowCylinderDoesNotRingInnerWall', testHollowCylinderDoesNotRingInnerWall],
  ['coversDeepGrooves', testCoversDeepGrooves],
  ['noInteriorPinholesOnSphere', testNoInteriorPinholesOnSphere],
  ['facetedCylinderHasNoPinholes', testFacetedCylinderHasNoPinholes],
  ['doesNotCapTorusHole', testDoesNotCapTorusHole],
  ['knotDoesNotPaintStrandBehind', testKnotDoesNotPaintStrandBehind],
  ['previewPatchMatchesPrintedCells', testPreviewPatchMatchesPrintedCells],
]

let failed = 0
for (const [name, fn] of tests) {
  try {
    fn()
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
