/**
 * Chamfered raise / inset stickers: the outline is beveled, the solid stays
 * closed, colours inside the sticker keep square shared walls, and stickers
 * stacked on a chamfered edge only clear what is really there.
 */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import type { Sticker } from '../types'
import { assertManifold } from './manifold'
import { chamferForCells, shellsByMix } from './projectedStickers'
import { parseProject, serializeProject, type SpoolmarkProject } from './projectFile'
import {
  buildProjectedPatch,
  buildProjectedShell,
  CHAMFER_MIN_EDGE_MM,
  cellTopDrops,
  chamferVertexDrops,
  projectStickerField,
  shellChamferFor,
  shellOffsets,
  stickerChamfer,
} from './stickerProjection'
import { STACK_GAP_MM, stackLiftAtPoint, type ResolvedStackLayer } from './stickerStack'

function sampleSticker(overrides: Partial<Sticker> = {}): Sticker {
  return {
    id: 'a',
    name: 'a',
    imageDataUrl: 'data:,',
    position: [0, 0, 2],
    normal: [0, 0, 1],
    rotation: 0,
    width: 12,
    height: 12,
    mode: 'raise',
    raiseMm: 1,
    shellMm: 0.4,
    maxColors: 4,
    ...overrides,
  }
}

/** Every undirected edge (by vertex index) is used by exactly two triangles. */
function edgesUsedTwice(geometry: THREE.BufferGeometry): boolean {
  const index = geometry.getIndex()!
  const use = new Map<string, number>()
  for (let t = 0; t < index.count; t += 3) {
    const v = [index.getX(t), index.getX(t + 1), index.getX(t + 2)]
    for (let k = 0; k < 3; k++) {
      const a = v[k]
      const b = v[(k + 1) % 3]
      const key = a < b ? `${a}:${b}` : `${b}:${a}`
      use.set(key, (use.get(key) ?? 0) + 1)
    }
  }
  return [...use.values()].every((n) => n === 2)
}

/** 40 × 40 plate, top at z = 2; a 12 mm sticker on a 24-cell grid (0.5 mm cells). */
function plateField(sticker: Sticker, grid = 24) {
  const plate = new THREE.BoxGeometry(40, 40, 4).toNonIndexed()
  plate.computeVertexNormals()
  const field = projectStickerField(plate, sticker, grid, grid)
  return { plate, field }
}

function zRange(geometry: THREE.BufferGeometry) {
  geometry.computeBoundingBox()
  return geometry.boundingBox!
}

/** Highest z of shell vertices within `tol` of (x, y). */
function topZAt(geometry: THREE.BufferGeometry, x: number, y: number, tol = 1e-3): number {
  const p = geometry.getAttribute('position')
  let top = -Infinity
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.getX(i) - x) < tol && Math.abs(p.getY(i) - y) < tol) top = Math.max(top, p.getZ(i))
  }
  return top
}

/** Lowest z of shell vertices within `tol` of (x, y). */
function bottomZAt(geometry: THREE.BufferGeometry, x: number, y: number, tol = 1e-3): number {
  const p = geometry.getAttribute('position')
  let low = Infinity
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.getX(i) - x) < tol && Math.abs(p.getY(i) - y) < tol) low = Math.min(low, p.getZ(i))
  }
  return low
}

function testSpec() {
  assert.equal(stickerChamfer(sampleSticker({ chamferMm: 0 })), null)
  assert.equal(stickerChamfer(sampleSticker({ chamferMm: undefined })), null)
  assert.equal(stickerChamfer(sampleSticker({ mode: 'color', chamferMm: 0.5 })), null)

  const raise = stickerChamfer(sampleSticker({ raiseMm: 1, chamferMm: 0.5 }))!
  assert.deepEqual(raise, { widthMm: 0.5, edgeDropMm: 0.5, side: 'outer' })

  // Wider than the raise: the top reaches (almost) the model at the edge,
  // and the slope is shallower than 45°.
  const wide = stickerChamfer(sampleSticker({ raiseMm: 0.4, chamferMm: 1.2 }))!
  assert.equal(wide.widthMm, 1.2)
  assert.ok(Math.abs(wide.edgeDropMm - (0.4 - CHAMFER_MIN_EDGE_MM)) < 1e-9)

  const inset = stickerChamfer(sampleSticker({ mode: 'inset', insetMm: 0.8, chamferMm: 0.3 }))!
  assert.deepEqual(inset, { widthMm: 0.3, edgeDropMm: 0.3, side: 'inner' })
}

/** Drops fall linearly from the outline to zero at the chamfer width. */
function testVertexDrops() {
  const field = { gridW: 10, gridH: 10, cellW: 0.5, cellH: 0.5 }
  // Printed: the inner 8 × 8 cells (gx, gy in 1..8).
  const solid = new Uint8Array(100)
  for (let gy = 1; gy <= 8; gy++) for (let gx = 1; gx <= 8; gx++) solid[gy * 10 + gx] = 1
  const drop = chamferVertexDrops(field, solid, { widthMm: 1, edgeDropMm: 0.6 })
  const at = (i: number, j: number) => drop[j * 11 + i]
  // Vertex (0, 0) belongs to no printed cell.
  assert.equal(at(0, 0), 0)
  // Outline vertices (the ring at index 1 and 9).
  assert.ok(Math.abs(at(1, 1) - 0.6) < 1e-6)
  assert.ok(Math.abs(at(5, 1) - 0.6) < 1e-6)
  assert.ok(Math.abs(at(9, 5) - 0.6) < 1e-6)
  // One cell (0.5 mm) in: halfway down the bevel.
  assert.ok(Math.abs(at(5, 2) - 0.3) < 1e-6, `one in ${at(5, 2)}`)
  // Two cells (1 mm) in and further: full height.
  assert.equal(at(5, 3), 0)
  assert.equal(at(5, 5), 0)
  // The viewer patch puts unprinted vertices at the foot of the bevel.
  const preview = chamferVertexDrops(field, solid, { widthMm: 1, edgeDropMm: 0.6 }, 'edge')
  assert.ok(Math.abs(preview[0] - 0.6) < 1e-6)
  assert.equal(preview[5 * 11 + 5], 0)
}

/** A chamfered raise is a closed solid whose top slopes to the outline. */
async function testRaiseShellBeveledAndManifold() {
  const sticker = sampleSticker({ raiseMm: 1, chamferMm: 0.5 })
  const { plate, field } = plateField(sticker)
  const all = new Int16Array(field.gridW * field.gridH).fill(0)
  const chamfer = chamferForCells(field, sticker, all)
  assert.ok(chamfer)
  const { inner, outer } = shellOffsets(sticker)
  const shell = shellsByMix(field, all, null, inner, outer, chamfer).get(0)!
  assert.ok(edgesUsedTwice(shell), 'non-manifold edges')
  await assertManifold(shell, 'chamfered raise')

  const box = zRange(shell)
  assert.ok(Math.abs(box.max.z - 3) < 1e-3, `top ${box.max.z}`)
  // The outline's top is 0.5 below the full raise; the middle is not.
  assert.ok(Math.abs(topZAt(shell, -6, -6) - 2.5) < 1e-3, `corner ${topZAt(shell, -6, -6)}`)
  assert.ok(Math.abs(topZAt(shell, 0, -6) - 2.5) < 1e-3)
  // 0.5 mm in (one cell): full height for a 0.5 mm chamfer.
  assert.ok(Math.abs(topZAt(shell, 0, -5.5) - 3) < 1e-3)
  assert.ok(Math.abs(topZAt(shell, 0, 0) - 3) < 1e-3)
  shell.dispose()
  plate.dispose()
}

/** Square edges stay square: no chamfer, no change. */
async function testNoChamferUnchanged() {
  const sticker = sampleSticker({ raiseMm: 1 })
  const { plate, field } = plateField(sticker)
  const { inner, outer } = shellOffsets(sticker)
  const plain = buildProjectedShell(field, inner, outer)!
  const viaNull = buildProjectedShell(field, inner, outer, undefined, shellChamferFor(field, sticker, () => true))!
  assert.deepEqual(
    Array.from(plain.getAttribute('position').array),
    Array.from(viaNull.getAttribute('position').array),
  )
  plain.dispose()
  viaNull.dispose()
  plate.dispose()
}

/**
 * Several colours and a corner-touching mask: every per-colour solid is closed,
 * only the sticker's outline is beveled, and colour boundaries inside stay
 * full height (both sides of a shared wall meet).
 */
async function testMultiColourOnlyOutlineBeveled() {
  const sticker = sampleSticker({ raiseMm: 1.2, chamferMm: 0.8 })
  const { plate, field } = plateField(sticker)
  const n = field.gridW * field.gridH
  const mix = new Int16Array(n)
  for (let i = 0; i < n; i++) {
    const x = i % field.gridW
    const y = Math.floor(i / field.gridW)
    // Left half mix 0, right half mix 1, plus a checker patch in one corner.
    mix[i] = x < field.gridW / 2 ? 0 : 1
    if (x < 6 && y < 6 && (x + y) % 2 === 1) mix[i] = -1
  }
  const chamfer = chamferForCells(field, sticker, mix)!
  const { inner, outer } = shellOffsets(sticker)
  const parts = shellsByMix(field, mix, null, inner, outer, chamfer)
  assert.deepEqual([...parts.keys()].sort(), [0, 1])
  for (const [mi, geo] of parts) {
    assert.ok(edgesUsedTwice(geo), `mix ${mi} non-manifold`)
    await assertManifold(geo, `mix ${mi}`)
  }
  // The colour boundary at x = 0, well inside the sticker: full height on both sides.
  const left = parts.get(0)!
  const right = parts.get(1)!
  assert.ok(Math.abs(topZAt(left, 0, 2) - 3.2) < 1e-3, `left ${topZAt(left, 0, 2)}`)
  assert.ok(Math.abs(topZAt(right, 0, 2) - 3.2) < 1e-3, `right ${topZAt(right, 0, 2)}`)
  // Where that boundary meets the outline, both sides drop together.
  assert.ok(Math.abs(topZAt(left, 0, 6) - topZAt(right, 0, 6)) < 1e-6)
  assert.ok(topZAt(left, 0, 6) < 3.2 - 0.7)
  for (const geo of parts.values()) geo.dispose()
  plate.dispose()
}

/** A chamfered inset keeps its flush top; its floor rises toward the outline. */
async function testInsetFloorBeveled() {
  const sticker = sampleSticker({ mode: 'inset', insetMm: 1, chamferMm: 0.5 })
  const { plate, field } = plateField(sticker)
  const all = new Int16Array(field.gridW * field.gridH).fill(0)
  const { inner, outer } = shellOffsets(sticker)
  const shell = shellsByMix(field, all, null, inner, outer, chamferForCells(field, sticker, all)).get(0)!
  assert.ok(edgesUsedTwice(shell))
  await assertManifold(shell, 'chamfered inset')
  const box = zRange(shell)
  assert.ok(Math.abs(box.max.z - 2.02) < 1e-3, `top ${box.max.z}`)
  assert.ok(Math.abs(box.min.z - 1) < 1e-3, `floor ${box.min.z}`)
  // Top is flush everywhere, the outline's floor is 0.5 up.
  assert.ok(Math.abs(topZAt(shell, -6, 0) - 2.02) < 1e-3)
  assert.ok(Math.abs(bottomZAt(shell, -6, 0) - 1.5) < 1e-3, `edge floor ${bottomZAt(shell, -6, 0)}`)
  assert.ok(Math.abs(bottomZAt(shell, 0, 0) - 1) < 1e-3)
  shell.dispose()
  plate.dispose()
}

/** Chamfer wider than the raise on curved models, both mappings: still closed, never below the model. */
async function testCurvedWrapAndProjectManifold() {
  for (const mapping of ['wrap', 'project'] as const) {
    for (const mode of ['raise', 'inset'] as const) {
      const r = 12
      const sphere = new THREE.SphereGeometry(r, 64, 48)
      const sticker = sampleSticker({
        position: [0, 0, r],
        width: r,
        height: r * 0.6,
        mapping,
        wrapDeg: 110,
        mode,
        raiseMm: 0.6,
        insetMm: 0.8,
        chamferMm: 2,
      })
      const field = projectStickerField(sphere, sticker, 24, 14)
      const cells = new Int16Array(24 * 14).fill(0)
      const { inner, outer } = shellOffsets(sticker)
      const shell = shellsByMix(field, cells, null, inner, outer, chamferForCells(field, sticker, cells)).get(0)
      assert.ok(shell, `${mapping} ${mode}: no shell`)
      await assertManifold(shell!, `${mapping} ${mode}`)
      shell!.dispose()
      sphere.dispose()
    }
  }
}

/** The viewer's top surface follows the same chamfer as the printed shell. */
function testPreviewPatchFollowsChamfer() {
  const sticker = sampleSticker({ raiseMm: 1, chamferMm: 0.5 })
  const { plate, field } = plateField(sticker)
  const chamfer = shellChamferFor(field, sticker, () => true)!
  const patch = buildProjectedPatch(field, 1, undefined, { vertexDrop: chamfer.drop })!
  assert.ok(Math.abs(topZAt(patch, -6, -6) - 2.5) < 1e-3)
  assert.ok(Math.abs(topZAt(patch, 0, 0) - 3) < 1e-3)
  patch.dispose()
  plate.dispose()
}

/** A sticker over a chamfered raise clears its lower edge, and its full middle. */
function testStackClearsChamferedTop() {
  const lower = sampleSticker({ id: 'lower', raiseMm: 1, chamferMm: 1 })
  const { plate, field } = plateField(lower, 12) // 1 mm cells
  const cells = Array.from({ length: 144 }, () => ({
    recipeHex: '#FF0000',
    compositedHex: '#FF0000',
    td: 1,
    thicknessMm: 1,
    alpha: 255,
    mixIndex: 0,
  }))
  const chamfer = shellChamferFor(field, lower, () => true)
  const layer: ResolvedStackLayer = {
    sticker: lower,
    field,
    mixes: [],
    cells,
    lifts: new Float32Array(144),
    topDrops: cellTopDrops(field, chamfer),
  }
  const up = new THREE.Vector3(0, 0, 1)
  // Middle: the full raise.
  const mid = stackLiftAtPoint([layer], new THREE.Vector3(0.5, 0.5, 2), up)
  assert.ok(Math.abs(mid - (1 + STACK_GAP_MM)) < 1e-6, `mid ${mid}`)
  // Edge cell (x −6…−5): its highest corner is 1 mm in, full height for a
  // 1 mm bevel, so it is cleared as fully raised (never too low).
  const edgeCell = stackLiftAtPoint([layer], new THREE.Vector3(-5.5, 0.5, 2), up)
  assert.ok(Math.abs(edgeCell - (1 + STACK_GAP_MM)) < 1e-6, `edge ${edgeCell}`)
  // A 2 mm bevel: that same corner is now partway down the slope.
  const wider = { ...lower, chamferMm: 2 }
  const layer2 = { ...layer, sticker: wider, topDrops: cellTopDrops(field, shellChamferFor(field, wider, () => true)) }
  const edge2 = stackLiftAtPoint([layer2], new THREE.Vector3(-5.5, 0.5, 2), up)
  // Highest corner 1 mm in of a 2 mm bevel with edge drop 0.95: drops 0.475.
  assert.ok(Math.abs(edge2 - (1 - 0.475 + STACK_GAP_MM)) < 1e-4, `edge2 ${edge2}`)
  plate.dispose()
}

function testProjectFileRoundTrip() {
  const project: SpoolmarkProject = {
    version: 2,
    colorMode: 'filament',
    slicerTarget: 'orca',
    baseColor: '#AABBCC',
    baseFilamentId: null,
    filaments: [],
    stickers: [sampleSticker({ chamferMm: 0.6 }), sampleSticker({ id: 'b' })],
    modelName: null,
    modelDataUrl: null,
  }
  const parsed = parseProject(serializeProject(project))
  assert.equal(parsed.stickers[0].chamferMm, 0.6)
  assert.equal(parsed.stickers[1].chamferMm, undefined)
}

/**
 * The drops come from an exact distance transform: they match measuring
 * every vertex against every outline vertex, on irregular outlines and
 * non-square cells, at any chamfer width.
 */
function testDropsMatchBruteForce() {
  let seed = 7
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  for (let trial = 0; trial < 24; trial++) {
    const gridW = 4 + Math.floor(rand() * 40)
    const gridH = 4 + Math.floor(rand() * 40)
    const cellW = 0.05 + rand()
    const cellH = 0.05 + rand()
    const widthMm = 0.1 + rand() * 3
    const solid = Uint8Array.from({ length: gridW * gridH }, () => (trial % 4 === 0 || rand() < 0.7 ? 1 : 0))
    const drop = chamferVertexDrops({ gridW, gridH, cellW, cellH }, solid, { widthMm, edgeDropMm: 0.6 }, 'edge')

    const cols = gridW + 1
    const rows = gridH + 1
    const on = (x: number, y: number) => x >= 0 && y >= 0 && x < gridW && y < gridH && solid[y * gridW + x] === 1
    const kind = new Uint8Array(cols * rows)
    const outline: number[] = []
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const near = [on(i - 1, j - 1), on(i, j - 1), on(i, j), on(i - 1, j)]
        if (!near.some(Boolean)) continue
        kind[j * cols + i] = near.every(Boolean) ? 1 : 2
        if (kind[j * cols + i] === 2) outline.push(i, j)
      }
    }
    for (let v = 0; v < drop.length; v++) {
      let expected = 0.6
      if (kind[v]) {
        let d = kind[v] === 2 ? 0 : widthMm
        const i = v % cols
        const j = Math.floor(v / cols)
        for (let k = 0; k < outline.length; k += 2) {
          d = Math.min(d, Math.hypot((outline[k] - i) * cellW, (outline[k + 1] - j) * cellH))
        }
        expected = Math.max(0, 1 - d / widthMm) * 0.6
      }
      assert.ok(Math.abs(drop[v] - expected) < 1e-5, `trial ${trial} vertex ${v}: ${drop[v]} vs ${expected}`)
    }
  }
}

const tests: [string, () => void | Promise<void>][] = [
  ['spec', testSpec],
  ['vertexDrops', testVertexDrops],
  ['dropsMatchBruteForce', testDropsMatchBruteForce],
  ['raiseShellBeveledAndManifold', testRaiseShellBeveledAndManifold],
  ['noChamferUnchanged', testNoChamferUnchanged],
  ['multiColourOnlyOutlineBeveled', testMultiColourOnlyOutlineBeveled],
  ['insetFloorBeveled', testInsetFloorBeveled],
  ['curvedWrapAndProjectManifold', testCurvedWrapAndProjectManifold],
  ['previewPatchFollowsChamfer', testPreviewPatchFollowsChamfer],
  ['stackClearsChamferedTop', testStackClearsChamferedTop],
  ['projectFileRoundTrip', testProjectFileRoundTrip],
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
