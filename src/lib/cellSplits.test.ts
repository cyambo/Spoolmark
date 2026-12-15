/**
 * Smooth colour edges: one-cell staircases between two colours are cut along
 * the diagonal, square corners and outlines are not, and the cut shells are
 * still closed solids that cover exactly the printed cells.
 */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { assertManifold } from './manifold'
import { shellsByMix } from './projectedStickers'
import { cellSplits, CUT_EMPTY, DIAG_NONE, triangleAt, triangleMix } from './cellSplits'
import { projectStickerField } from './stickerProjection'

/** Mix grid from rows of characters ('.' = not printed, digits = mix). */
function grid(rows: string[]) {
  const gridH = rows.length
  const gridW = rows[0]!.length
  const mix = new Int16Array(gridW * gridH)
  rows.forEach((row, y) => [...row].forEach((ch, x) => (mix[y * gridW + x] = ch === '.' ? -1 : Number(ch))))
  return { gridW, gridH, mix }
}

function cutCells(rows: string[], lifts?: Float32Array) {
  const { gridW, gridH, mix } = grid(rows)
  const splits = cellSplits(gridW, gridH, mix, lifts)
  const cut: string[] = []
  for (let i = 0; i < mix.length; i++) if (splits.from[i] !== -1) cut.push(`${i % gridW},${Math.floor(i / gridW)}`)
  return { splits, cut, mix, gridW, gridH }
}

function testDiagonalStaircaseIsCut() {
  // 0 above-left of a 45° edge, 1 below-right.
  const { splits, cut, mix, gridW } = cutCells([
    '000011',
    '000111',
    '001111',
    '011111',
    '111111',
  ])
  // Every inner step of the 1 side is cut toward the 0 side (higher mix cuts).
  for (const c of ['3,1', '2,2', '1,3']) assert.ok(cut.includes(c), `step ${c} not cut`)
  for (const c of cut) {
    const [x, y] = c.split(',').map(Number)
    const i = y! * gridW + x!
    assert.equal(mix[i], 1, `${c}: only the higher mix cuts`)
    // The cut half is the top-left one and prints in 0.
    assert.equal(triangleAt(splits.diag[i]!, 0.1, 0.1), splits.cut[i])
    assert.equal(triangleMix(splits, mix, i, splits.cut[i]!), 0)
    assert.equal(triangleMix(splits, mix, i, 1 - splits.cut[i]!), 1)
  }
}

function testSquareCornersAndOutlinesStay() {
  // A square block: its corners are not a staircase.
  assert.deepEqual(
    cutCells(['00000', '01110', '01110', '01110', '00000']).cut,
    [],
    'square block corners were cut',
  )
  // A square-cornered outline keeps its corners.
  assert.deepEqual(cutCells(['.....', '.111.', '.111.', '.....']).cut, [], 'outline corners were cut')
  // A lone cell and a one-cell line are left whole.
  assert.deepEqual(cutCells(['000', '010', '000']).cut, [])
  assert.deepEqual(cutCells(['00000', '11111', '00000']).cut, [])
}

function testOutlineStepsLoseTheirEmptyHalf() {
  const { splits, cut, mix, gridW } = cutCells(['...11', '..111', '.1111', '11111'])
  for (const c of ['3,0', '2,1', '1,2']) assert.ok(cut.includes(c), `outline step ${c} not cut`)
  for (const c of cut) {
    const i = Number(c.split(',')[1]) * gridW + Number(c.split(',')[0])
    assert.equal(splits.from[i], CUT_EMPTY)
    assert.equal(triangleMix(splits, mix, i, splits.cut[i]!), -1, `${c}: cut half still prints`)
    assert.equal(triangleMix(splits, mix, i, 1 - splits.cut[i]!), 1)
  }
  // Only printed cells are cut; nothing is added to the outline.
  for (let i = 0; i < mix.length; i++) if (mix[i]! < 0) assert.equal(splits.from[i], -1)
  // A one-cell diagonal line is left whole (cutting it would break it up).
  assert.deepEqual(cutCells(['1...', '.1..', '..1.', '...1']).cut, [])
}

function testNoCutAcrossALift() {
  const rows = ['0001', '0011', '0111', '1111']
  const lifts = new Float32Array(16)
  for (let i = 0; i < 16; i++) lifts[i] = i % 4 < 2 ? 0 : 0.4
  assert.notEqual(cutCells(rows).splits.diag[1 * 4 + 2], DIAG_NONE, 'flat: (2,1) is cut')
  const { splits } = cutCells(rows, lifts)
  // (2,1) would take 0 from (2,0)/(1,1), but (1,1) sits lower.
  assert.equal(splits.diag[1 * 4 + 2], DIAG_NONE)
}

function plateField(grid = 12) {
  const plate = new THREE.BoxGeometry(40, 40, 4).toNonIndexed()
  plate.computeVertexNormals()
  const field = projectStickerField(
    plate,
    { position: [0, 0, 2], normal: [0, 0, 1], rotation: 0, width: 12, height: 12 },
    grid,
    grid,
  )
  return { plate, field }
}

/** Signed volume of a closed, indexed mesh. */
function volume(geometry: THREE.BufferGeometry) {
  const p = geometry.getAttribute('position')
  const index = geometry.getIndex()!
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  let v = 0
  for (let t = 0; t < index.count; t += 3) {
    a.fromBufferAttribute(p, index.getX(t))
    b.fromBufferAttribute(p, index.getX(t + 1))
    c.fromBufferAttribute(p, index.getX(t + 2))
    v += a.dot(b.clone().cross(c)) / 6
  }
  return v
}

async function testCutShellsAreClosedAndFillTheCells() {
  const { plate, field } = plateField()
  const n = field.gridW * field.gridH
  // Three colours with diagonal edges (a 45° band and a shallow slope), an
  // outline, and a lift step: every kind of cut and every kind of neighbour.
  const mix = new Int16Array(n)
  const lift = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = i % field.gridW
    const y = Math.floor(i / field.gridW)
    mix[i] = x + y < 3 ? -1 : x > y + 2 ? 2 : 2 * x > y + 4 ? 1 : 0
    lift[i] = y > 8 ? 0.4 : 0
  }
  const splits = cellSplits(field.gridW, field.gridH, mix, lift)
  assert.ok(splits.from.some((f) => f >= 0), 'no colour edge was cut')
  const whole = shellsByMix(field, mix, lift, 0.02, 0.42)
  const cut = shellsByMix(field, mix, lift, 0.02, 0.42, null, undefined, splits)
  let wholeVolume = 0
  let cutVolume = 0
  for (const [m, geo] of cut) {
    await assertManifold(geo, `cut mix ${m}`)
    cutVolume += volume(geo)
  }
  for (const geo of whole.values()) wholeVolume += volume(geo)
  // The same cells print, less the half cells the outline cuts away.
  const half0 = field.cellW * field.cellH * 0.4 * 0.5
  const emptied = [...splits.from].filter((f) => f === CUT_EMPTY).length
  assert.ok(emptied > 0, 'no outline cut')
  assert.ok(
    Math.abs(cutVolume - (wholeVolume - emptied * half0)) < 1e-3 * wholeVolume,
    `volume ${cutVolume} vs ${wholeVolume} less ${emptied} halves`,
  )
  // And the colours' volumes change by whole half cells.
  const half = field.cellW * field.cellH * 0.4 * 0.5
  for (const [m, geo] of cut) {
    const delta = (volume(geo) - volume(whole.get(m)!)) / half
    assert.ok(Math.abs(delta - Math.round(delta)) < 0.05, `mix ${m}: moved ${delta} half cells`)
  }
  for (const g of [...whole.values(), ...cut.values()]) g.dispose()
  plate.dispose()
}

async function testUncutShellIsUnchanged() {
  const { plate, field } = plateField()
  const n = field.gridW * field.gridH
  const mix = new Int16Array(n).map((_, i) => ((i % field.gridW) + Math.floor(i / field.gridW)) % 3 === 0 ? -1 : 0)
  const none = cellSplits(field.gridW, field.gridH, new Int16Array(n).fill(-1))
  const a = shellsByMix(field, mix, null, 0.02, 0.42).get(0)!
  const b = shellsByMix(field, mix, null, 0.02, 0.42, null, undefined, none).get(0)!
  assert.equal(a.getIndex()!.count, b.getIndex()!.count)
  assert.deepEqual([...a.getAttribute('position').array], [...b.getAttribute('position').array])
  a.dispose()
  b.dispose()
  plate.dispose()
}

const tests: [string, () => void | Promise<void>][] = [
  ['diagonalStaircaseIsCut', testDiagonalStaircaseIsCut],
  ['squareCornersAndOutlinesStay', testSquareCornersAndOutlinesStay],
  ['outlineStepsLoseTheirEmptyHalf', testOutlineStepsLoseTheirEmptyHalf],
  ['noCutAcrossALift', testNoCutAcrossALift],
  ['cutShellsAreClosedAndFillTheCells', testCutShellsAreClosedAndFillTheCells],
  ['uncutShellIsUnchanged', testUncutShellIsUnchanged],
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
if (failed) process.exit(1)
