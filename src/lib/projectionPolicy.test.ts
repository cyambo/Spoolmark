import assert from 'node:assert/strict'
import {
  cornerFacingMin,
  nearPlaneLimit,
  ridgeAllowance,
  selectSurfaceBandDepth,
  surfaceDepthLimit,
} from './projectionPolicy'

function testSurfaceBandHelpers() {
  assert.ok(surfaceDepthLimit(10) > 10)
  assert.ok(ridgeAllowance(1) >= 2.5)
  assert.ok(nearPlaneLimit(10) >= 1.35)
  assert.ok(cornerFacingMin(110) > 0.5)
}

/** Smooth groove depths stay continuous — no false bimodal cut. */
function testGrooveDepthsStayContinuous() {
  const depths: number[] = []
  for (let i = 0; i < 40; i++) depths.push(0.2 + (i / 39) * 8)
  const band = selectSurfaceBandDepth(depths)
  assert.equal(band.bimodal, false)
  assert.ok(band.maxSurface > 6, `maxSurface ${band.maxSurface}`)
}

/** Near wall + far cabin interior must cut at the gap. */
function testBimodalHollowCutsFarWall() {
  const depths = [
    ...Array.from({ length: 30 }, () => 0.4 + Math.random() * 0.8),
    ...Array.from({ length: 12 }, () => 18 + Math.random() * 4),
  ].sort((a, b) => a - b)
  const band = selectSurfaceBandDepth(depths)
  assert.equal(band.bimodal, true)
  assert.ok(band.maxSurface < 4, `maxSurface ${band.maxSurface}`)
}

/** Majority of rays through a window — median sits in the far cluster. */
function testBimodalWhenMedianIsFar() {
  const depths = [
    ...Array.from({ length: 40 }, () => 0),
    ...Array.from({ length: 50 }, (_, i) => 19 + (i / 49) * 6),
  ]
  const band = selectSurfaceBandDepth(depths)
  assert.equal(band.bimodal, true)
  assert.ok(band.maxSurface < 2, `maxSurface ${band.maxSurface}`)
  assert.ok(band.p50 > 10, `expected far median ${band.p50}`)
}

/** Huge sticker on a convoluted mesh: shallow band + long deep tail. */
function testLongTailClampOnHugeFootprint() {
  const depths = [
    ...Array.from({ length: 20 }, () => 0),
    ...Array.from({ length: 10 }, (_, i) => 5 + i * 0.3),
    ...Array.from({ length: 10 }, (_, i) => 18 + i * 1.5),
  ].sort((a, b) => a - b)
  const band = selectSurfaceBandDepth(depths)
  assert.ok(band.maxSurface < 12, `maxSurface ${band.maxSurface}`)
  assert.ok(band.p90 - band.p50 > 10, 'expected long tail')
}

/** Flat tray with a few right-angle wall hits must clamp. */
function testFlatTrayClampsWallHits() {
  const depths = [
    ...Array.from({ length: 40 }, () => 0.2 + Math.random() * 0.6),
    6.5,
    8.2,
    9.1,
  ].sort((a, b) => a - b)
  const band = selectSurfaceBandDepth(depths)
  assert.ok(band.maxSurface < 3.5, `maxSurface ${band.maxSurface}`)
}

/** Brain-like: many ridge zeros + continuous sulcus climb must NOT flat-tray clamp. */
function testBrainRidgeHistogramKeepsSulcusDepth() {
  const depths = [
    ...Array.from({ length: 55 }, () => 0),
    ...Array.from({ length: 25 }, (_, i) => 0.4 + i * 0.3),
    ...Array.from({ length: 20 }, (_, i) => 8 + i * 0.25),
  ].sort((a, b) => a - b)
  const band = selectSurfaceBandDepth(depths)
  assert.ok(band.p50 < 1.6, `expected low p50 got ${band.p50}`)
  assert.ok(
    band.maxSurface > 6,
    `brain sulcus depth starved by flat-tray clamp ${band.maxSurface}`,
  )
}

const tests: [string, () => void][] = [
  ['surfaceBandHelpers', testSurfaceBandHelpers],
  ['grooveDepthsStayContinuous', testGrooveDepthsStayContinuous],
  ['bimodalHollowCutsFarWall', testBimodalHollowCutsFarWall],
  ['bimodalWhenMedianIsFar', testBimodalWhenMedianIsFar],
  ['longTailClampOnHugeFootprint', testLongTailClampOnHugeFootprint],
  ['flatTrayClampsWallHits', testFlatTrayClampsWallHits],
  ['brainRidgeHistogramKeepsSulcusDepth', testBrainRidgeHistogramKeepsSulcusDepth],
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
