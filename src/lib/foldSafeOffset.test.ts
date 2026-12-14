/**
 * Raised stickers over a groove (and flush stickers under a ridge) must not
 * fold through themselves: the offset top stays in order across the groove,
 * the solid stays closed, and stickers with no fold are left exactly as they were.
 */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import type { Sticker } from '../types'
import { foldGuide, foldTouchedCells, guidedOffset, type FoldGuide } from './foldSafeOffset'
import { assertManifold } from './manifold'
import { checkPrintability, describePrintCheck, FLAG_FOLD, hasPrintIssues } from './printCheck'
import { foldedCellsFor, shellsByMix } from './projectedStickers'
import { type ProjectionField, projectStickerField } from './stickerProjection'
import { buildProjectedShell, shellOffsets, stickerFoldGuide } from './stickerShell'

function sticker(overrides: Partial<Sticker> = {}): Sticker {
  return {
    id: 'a',
    name: 'a',
    imageDataUrl: 'data:,',
    position: [0, 0, 10],
    normal: [0, 0, 1],
    rotation: 0,
    width: 14,
    height: 10,
    mode: 'raise',
    raiseMm: 3,
    shellMm: 0.4,
    maxColors: 4,
    ...overrides,
  }
}

/** A 40 mm block (top at z = 10) with `profile` (x, z points, left to right) cut along Y. */
function block(profile: [number, number][]): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(-20, 0)
  s.lineTo(20, 0)
  s.lineTo(20, 10)
  for (const [x, z] of [...profile].reverse()) s.lineTo(x, z)
  s.lineTo(-20, 10)
  s.lineTo(-20, 0)
  const g = new THREE.ExtrudeGeometry(s, { depth: 40, bevelEnabled: false })
  g.rotateX(Math.PI / 2)
  g.translate(0, 20, 0)
  g.computeVertexNormals()
  return g
}

/** 45° V-groove, 8 mm wide and 4 mm deep. */
const vGroove = () =>
  block([
    [-4, 10],
    [0, 6],
    [4, 10],
  ])

/** Offset x of every vertex in the middle row (the groove runs along Y). */
function rowX(field: ProjectionField, offset: number, guide: FoldGuide | null): number[] {
  const row = Math.floor(field.gridH / 2)
  const p = { x: 0, y: 0, z: 0 }
  const xs: number[] = []
  for (let i = 0; i <= field.gridW; i++) {
    const v = row * (field.gridW + 1) + i
    const hit = field.hits[v]
    if (!hit) continue
    guidedOffset(hit, v, offset, guide, p)
    xs.push(p.x)
  }
  return xs
}

const increasing = (xs: number[]) => xs.every((x, i) => i === 0 || x > xs[i - 1]!)

async function testVGrooveRaiseDoesNotFold() {
  const s = sticker({ width: 30 })
  const field = projectStickerField(vGroove(), s, 60, 20)
  const { inner, outer } = shellOffsets(s)
  // Along the normals alone the two walls' tops cross (the bug).
  assert.ok(!increasing(rowX(field, outer, null)), 'fixture folds without the guide')
  const guide = stickerFoldGuide(field, inner, outer, null)
  assert.ok(guide?.out, 'raise side guided')
  assert.ok(increasing(rowX(field, outer, guide)), 'top stays in order across the groove')
  // Flat top away from the groove is offset exactly as before.
  const v = Math.floor(field.gridH / 2) * (field.gridW + 1)
  const p = { x: 0, y: 0, z: 0 }
  guidedOffset(field.hits[v]!, v, outer, guide, p)
  assert.ok(Math.abs(p.z - 13) < 1e-9 && Math.abs(p.x + 15) < 1e-9, `flat edge untouched: ${p.x}, ${p.z}`)
  // Marked for the print check: in the groove only.
  const cells = foldTouchedCells(field, guide)
  const row = Math.floor(field.gridH / 2)
  assert.ok(cells[row * field.gridW + field.gridW / 2], 'groove centre marked')
  assert.equal(cells[row * field.gridW], 0, 'flat edge not marked')
  // The export solid is still closed.
  const mix = new Int16Array(field.gridW * field.gridH)
  for (const geo of shellsByMix(field, mix, null, inner, outer).values()) await assertManifold(geo, 'groove')
}

async function testFlatPlateUnchanged() {
  const plate = new THREE.BoxGeometry(40, 40, 4).toNonIndexed()
  plate.computeVertexNormals()
  const s = sticker({ position: [0, 0, 2], width: 12, height: 12 })
  const field = projectStickerField(plate, s, 24, 24)
  const { inner, outer } = shellOffsets(s)
  assert.equal(stickerFoldGuide(field, inner, outer, null), null, 'nothing folds on a flat plate')
  const a = buildProjectedShell(field, inner, outer)!
  const b = buildProjectedShell(field, inner, outer, undefined, null, { foldGuide: null })!
  assert.deepEqual(
    Array.from(a.getAttribute('position').array),
    Array.from(b.getAttribute('position').array),
  )
}

async function testShallowGrooveUnchanged() {
  // A wide, shallow groove: a 1 mm raise fits easily, so nothing changes.
  const geo = block([
    [-6, 10],
    [0, 9],
    [6, 10],
  ])
  const s = sticker({ raiseMm: 1 })
  const field = projectStickerField(geo, s, 28, 20)
  const { inner, outer } = shellOffsets(s)
  // Flat-shaded faces fold at any concave crease, but only within a hair of it.
  const guide = stickerFoldGuide(field, inner, outer, null)
  const cells = foldTouchedCells(field, guide)
  assert.equal(
    cells.reduce((n, c) => n + c, 0),
    0,
    'a shallow crease is not reported as thinned',
  )
}

async function testNarrowGrooveThinned() {
  // 4 mm wide, 4 mm deep, 5 mm raise: the top turns a long way to fit across.
  const geo = block([
    [-2, 10],
    [0, 6],
    [2, 10],
  ])
  const s = sticker({ raiseMm: 5 })
  const field = projectStickerField(geo, s, 56, 20)
  const { inner, outer } = shellOffsets(s)
  const guide = stickerFoldGuide(field, inner, outer, null)
  assert.ok(guide?.out, 'guided')
  assert.ok(increasing(rowX(field, outer, guide)), 'top stays in order across the groove')
  assert.ok(guide.touched.some((t) => t > 0), 'marked as thinned in the groove')
  const mix = new Int16Array(field.gridW * field.gridH)
  for (const g of shellsByMix(field, mix, null, inner, outer).values()) await assertManifold(g, 'slot')
}

async function testFlushUnderRidgeDoesNotFold() {
  // A 45° ridge 2 mm tall; a 1.5 mm flush pocket's floor folds under it.
  const geo = block([
    [-2, 10],
    [0, 12],
    [2, 10],
  ])
  const s = sticker({ mode: 'inset', insetMm: 1.5, position: [0, 0, 12] })
  const field = projectStickerField(geo, s, 28, 20)
  const { inner, outer } = shellOffsets(s)
  assert.ok(!increasing(rowX(field, inner, null)), 'fixture folds without the guide')
  const guide = stickerFoldGuide(field, inner, outer, null)
  assert.ok(guide?.in, 'floor side guided')
  assert.ok(increasing(rowX(field, inner, guide)), 'floor stays in order under the ridge')
  const mix = new Int16Array(field.gridW * field.gridH)
  for (const g of shellsByMix(field, mix, null, inner, outer).values()) await assertManifold(g, 'ridge')
}

async function testOffsetCutShortWhenTurningCannotHelp() {
  // One cell whose two columns face straight at each other: no blend of
  // directions clears that, so the offset is cut short until it can't fold.
  const hit = (x: number, y: number, nx: number) => ({
    point: new THREE.Vector3(x, y, 0),
    normal: new THREE.Vector3(nx, 0, 0),
    u: 0,
    v: 0,
    dist: 0,
  })
  const field: ProjectionField = {
    gridW: 1,
    gridH: 1,
    hits: [hit(0, 0, 1), hit(1, 0, -1), hit(0, 1, 1), hit(1, 1, -1)],
    coverage: 1,
    wrapDeg: 0,
    cellW: 1,
    cellH: 1,
    projectorZ: [0, 0, 1],
    mapping: 'project',
  }
  const guide = foldGuide(field, 3, 0)
  assert.ok(guide?.out && !guide.in)
  assert.ok(guide.touched.every((t) => t === 2), 'every vertex cut short')
  const a = { x: 0, y: 0, z: 0 }
  const b = { x: 0, y: 0, z: 0 }
  guidedOffset(field.hits[0]!, 0, 3, guide, a)
  guidedOffset(field.hits[1]!, 1, 3, guide, b)
  assert.ok(b.x - a.x > 0, `columns stay in order: ${a.x} < ${b.x}`)
}

async function testGuideIsCached() {
  const field = projectStickerField(vGroove(), sticker(), 28, 20)
  assert.equal(foldGuide(field, 3, 0.08), foldGuide(field, 3, 0.08))
}

async function testPrintCheckMarksFolds() {
  const s = sticker()
  const field = projectStickerField(vGroove(), s, 28, 20)
  const folded = foldedCellsFor(field, s, null)
  const regions = new Int16Array(field.gridW * field.gridH)
  const check = checkPrintability(
    { gridW: field.gridW, gridH: field.gridH, cellW: field.cellW, cellH: field.cellH, regions, folded },
    0.4,
    { colors: false, foldKind: 'raise' },
  )
  assert.ok(check.foldCells! > 0, 'fold cells counted')
  assert.ok(check.flags.includes(FLAG_FOLD))
  assert.ok(hasPrintIssues(check))
  assert.ok(describePrintCheck(check).some((l) => l.includes('Thickness')), 'raise wording')
  const inset = checkPrintability(
    { gridW: field.gridW, gridH: field.gridH, cellW: field.cellW, cellH: field.cellH, regions, folded },
    0.4,
    { colors: false, foldKind: 'inset' },
  )
  assert.ok(describePrintCheck(inset).some((l) => l.includes('Flush depth')), 'flush wording')
}

const tests: [string, () => Promise<void>][] = [
  ['vGrooveRaiseDoesNotFold', testVGrooveRaiseDoesNotFold],
  ['flatPlateUnchanged', testFlatPlateUnchanged],
  ['shallowGrooveUnchanged', testShallowGrooveUnchanged],
  ['narrowGrooveThinned', testNarrowGrooveThinned],
  ['flushUnderRidgeDoesNotFold', testFlushUnderRidgeDoesNotFold],
  ['offsetCutShortWhenTurningCannotHelp', testOffsetCutShortWhenTurningCannotHelp],
  ['guideIsCached', testGuideIsCached],
  ['printCheckMarksFolds', testPrintCheckMarksFolds],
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
console.log(`All ${tests.length} passed`)
