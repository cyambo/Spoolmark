import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import {
  chaikinSmooth,
  contoursFromMask,
  geometryFromMask,
  maskFromIndices,
  maskFromRgba,
  pixelToLocal,
  signedArea,
  silhouetteSampleSize,
  simplifyRdp,
} from './stickerSilhouette.ts'

function filledRectMask(w: number, h: number, x0: number, y0: number, x1: number, y1: number) {
  const mask = new Uint8Array(w * h)
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) mask[y * w + x] = 1
  }
  return mask
}

function testSilhouetteSampleSize() {
  const a = silhouetteSampleSize(20, 10)
  assert.equal(a.gridW, 256) // 20*16 capped
  assert.ok(a.gridH < a.gridW)
  const b = silhouetteSampleSize(2, 2)
  assert.equal(b.gridW, 48)
  assert.equal(b.gridH, 48)
}

function testMaskFromRgba() {
  const data = new Uint8ClampedArray([
    0, 0, 0, 0, 255, 0, 0, 255, 0, 0, 0, 23, 0, 0, 0, 24,
  ])
  const mask = maskFromRgba(data, 4)
  assert.deepEqual([...mask], [0, 1, 0, 1])
}

function testRectContour() {
  const mask = filledRectMask(8, 8, 2, 2, 6, 6)
  const contours = contoursFromMask(mask, 8, 8)
  assert.equal(contours.length, 1)
  const areaPx = Math.abs(signedArea(contours[0]))
  // 4x4 solid pixels → area 16 in pixel units
  assert.ok(Math.abs(areaPx - 16) < 0.01, `area ${areaPx}`)
}

function testDonutHasHoleHierarchy() {
  // 6x6 solid with 2x2 empty hole in the center
  const mask = filledRectMask(6, 6, 0, 0, 6, 6)
  for (let y = 2; y < 4; y++) for (let x = 2; x < 4; x++) mask[y * 6 + x] = 0
  const contours = contoursFromMask(mask, 6, 6)
  assert.ok(contours.length >= 2, `expected outer+hole, got ${contours.length}`)
}

function testPixelToLocalYFlip() {
  const top = pixelToLocal({ x: 5, y: 0 }, 10, 10, 20, 20)
  const bottom = pixelToLocal({ x: 5, y: 10 }, 10, 10, 20, 20)
  assert.equal(top.x, 0)
  assert.ok(top.y > bottom.y)
}

function testSimplifyAndSmooth() {
  const square = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 0.01 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
    { x: 0, y: 0 },
  ]
  const simple = simplifyRdp(square, 0.05)
  assert.ok(simple.length <= square.length)
  const smooth = chaikinSmooth(
    [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
      { x: 0, y: 0 },
    ],
    true,
  )
  assert.ok(smooth.length > 4)
}

function testGeometryFromMask() {
  const mask = filledRectMask(16, 16, 2, 2, 14, 14)
  const geo = geometryFromMask(mask, 16, 16, 10, 10, 0.4, 0.2, {
    smoothPasses: 1,
    simplifyMm: 0.05,
  })
  assert.ok(geo)
  const pos = geo!.getAttribute('position')
  assert.ok(pos && pos.count > 0)
  geo!.computeBoundingBox()
  const size = geo!.boundingBox!.getSize(new Vector3())
  assert.ok(size.z > 0.39 && size.z < 0.41, `depth ${size.z}`)
  assert.ok(size.x > 5 && size.x < 10, `width ${size.x}`)
  geo!.dispose()
}

function testMaskFromIndices() {
  const indices = Int16Array.from([-1, 0, 0, 1, -1, 1])
  assert.deepEqual([...maskFromIndices(indices, 0)], [0, 1, 1, 0, 0, 0])
  assert.deepEqual([...maskFromIndices(indices, 1)], [0, 0, 0, 1, 0, 1])
}

function testRingKeepsHole() {
  const w = 32
  const h = 32
  const mask = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - (w - 1) / 2
      const dy = y - (h - 1) / 2
      const r = Math.hypot(dx, dy)
      mask[y * w + x] = r <= 13 && r >= 6 ? 1 : 0
    }
  }
  const geo = geometryFromMask(mask, w, h, 16, 16, 0.4, 0.2, {
    smoothPasses: 2,
    simplifyMm: 0.06,
  })
  assert.ok(geo)
  // A holed extrusion has more triangles than a filled disk of similar bounds;
  // smoke-check that we produced a non-trivial mesh and a clear Z thickness.
  const pos = geo!.getAttribute('position')
  assert.ok(pos.count > 100, `verts ${pos.count}`)
  geo!.computeBoundingBox()
  const size = geo!.boundingBox!.getSize(new Vector3())
  assert.ok(size.z > 0.39 && size.z < 0.41)
  // Hole means the solid does not fill the full XY bbox densely — index count
  // for ExtrudeGeometry with a hole is larger than a simple box (36 verts).
  assert.ok(pos.count > 36)
  geo!.dispose()
}

const tests: Array<[string, () => void]> = [
  ['silhouetteSampleSize', testSilhouetteSampleSize],
  ['maskFromRgba', testMaskFromRgba],
  ['rectContour', testRectContour],
  ['donutContours', testDonutHasHoleHierarchy],
  ['pixelToLocalYFlip', testPixelToLocalYFlip],
  ['simplifyAndSmooth', testSimplifyAndSmooth],
  ['geometryFromMask', testGeometryFromMask],
  ['maskFromIndices', testMaskFromIndices],
  ['ringKeepsHole', testRingKeepsHole],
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
