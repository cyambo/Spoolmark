import assert from 'node:assert/strict'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  buildProjectedPreviewPatch,
  GHOST_CELLS,
  ghostGridOverride,
  projectFieldForSticker,
} from './projectedStickers'
import type { Sticker } from '../types'

function cube() {
  const geometry = new THREE.BoxGeometry(20, 20, 20)
  geometry.computeVertexNormals()
  return geometry
}

function sampleSticker(overrides: Partial<Sticker> = {}): Sticker {
  return {
    id: 't',
    name: 't',
    imageDataUrl: 'data:image/png;base64,',
    position: [0, 0, 10],
    normal: [0, 0, 1],
    rotation: 0,
    width: 8,
    height: 8,
    mode: 'raise',
    raiseMm: 0.2,
    maxColors: 8,
    wrapDeg: 80,
    ...overrides,
  }
}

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

async function testPreviewAndExportShareField() {
  const geometry = cube()
  const sticker = sampleSticker()
  const exportField = projectFieldForSticker(geometry, sticker)
  // Preview and export read the very same cached field.
  assert.equal(projectFieldForSticker(geometry, { ...sticker }), exportField)
  // 8 mm at the default 0.4 mm cells → 20 cells per side.
  assert.equal(exportField.gridW, 20)
  assert.equal(exportField.gridH, 20)
  assert.ok(exportField.coverage > 0.95, `export coverage ${exportField.coverage}`)
  // Finer detail setting → more cells.
  assert.equal(projectFieldForSticker(geometry, { ...sticker, cellMm: 0.2 }).gridW, 40)

  const patch = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(patch)
  patch!.computeBoundingBox()
  const size = new THREE.Vector3()
  patch!.boundingBox!.getSize(size)
  assert.ok(size.x > 6 && size.y > 6, `patch size ${size.x}x${size.y}`)

  geometry.dispose()
  patch!.dispose()
}

function testGhostMatchesPlacedGrid() {
  // A normal-sized sticker: the ghost samples the exact field the click places.
  assert.equal(ghostGridOverride(sampleSticker()), undefined)
  // So does a line of text, whichever way round it is.
  assert.equal(ghostGridOverride(sampleSticker({ width: 80, height: 12, cellMm: 0.4 })), undefined)
  assert.equal(ghostGridOverride(sampleSticker({ width: 12, height: 80, cellMm: 0.4 })), undefined)
  // Huge ones: the ghost caps its cells to stay fast, and keeps them square.
  const geometry = cube()
  for (const [width, height] of [[140, 70], [70, 140], [150, 40]] as const) {
    const big = sampleSticker({ width, height, cellMm: 0.4 })
    const { gridW, gridH } = projectFieldForSticker(geometry, big, { gridOverride: ghostGridOverride(big) })
    assert.ok(gridW * gridH <= GHOST_CELLS * 1.02 && gridW * gridH > GHOST_CELLS * 0.9, `${gridW} x ${gridH}`)
    const [cellW, cellH] = [width / gridW, height / gridH]
    assert.ok(Math.abs(cellW / cellH - 1) < 0.05, `cells ${cellW} x ${cellH}`)
  }
  geometry.dispose()
}

async function testGhostLooksLikePlaced() {
  const geometry = cube()
  const sticker = sampleSticker({ raiseMm: 1.2})
  const placed = await buildProjectedPreviewPatch(geometry, sticker)
  const ghost = await buildProjectedPreviewPatch(geometry, sticker, { ghost: true })
  assert.ok(placed && ghost)
  assert.equal(ghost!.index!.count, placed!.index!.count)
  geometry.dispose()
  placed!.dispose()
  ghost!.dispose()
}

/** A thick On top shell is drawn with walls reaching down to the model. */
async function testPreviewShellHasWalls() {
  const geometry = cube()
  const sticker = sampleSticker({ raiseMm: 1.5, wrapDeg: 0 })
  const patch = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(patch)
  patch!.computeBoundingBox()
  const box = patch!.boundingBox!
  // Cube face at z = 10: the top sits at 10 + 1.5, the walls reach just into it.
  assert.ok(box.max.z > 11.4, `top at ${box.max.z}`)
  assert.ok(box.min.z < 10.1, `walls stop at ${box.min.z}`)
  // Every triangle faces away from the sticker's center or up (outward).
  const pos = patch!.getAttribute('position')
  const idx = patch!.index!
  const v = (k: number) => new THREE.Vector3().fromBufferAttribute(pos, idx.getX(k))
  for (let t = 0; t < idx.count; t += 3) {
    const a = v(t)
    const b = v(t + 1)
    const c = v(t + 2)
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a))
    if (n.lengthSq() < 1e-12) continue
    const centre = a.clone().add(b).add(c).divideScalar(3)
    const out = new THREE.Vector3(centre.x, centre.y, 0)
    if (Math.abs(n.z) > 1e-9 && Math.abs(n.x) + Math.abs(n.y) < 1e-9) assert.ok(n.z > 0, 'top faces up')
    else assert.ok(n.dot(out) > 0, 'wall faces outward')
  }
  geometry.dispose()
  patch!.dispose()
}

async function testPreviewFollowsDeepGrooves() {
  const geometry = wavyGroovePlate()
  const sticker = sampleSticker({
    position: [0, 4, 0],
    normal: [0, 1, 0],
    width: 28,
    height: 14,
    wrapDeg: 120,
  })
  const patch = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(patch)
  const pos = patch!.getAttribute('position')!
  assert.ok(pos.count > 200, `preview verts ${pos.count}`)
  let minY = Infinity
  let maxY = -Infinity
  for (let i = 0; i < pos.count; i++) {
    minY = Math.min(minY, pos.getY(i))
    maxY = Math.max(maxY, pos.getY(i))
  }
  // Preview follows the groove relief rather than staying planar.
  assert.ok(maxY > 2, `preview max y ${maxY}`)
  assert.ok(maxY - minY > 1.5, `preview ySpan too flat ${maxY - minY}`)
  geometry.dispose()
  patch!.dispose()
}

/** Open box: floor sticker must not drip up the vertical right-angle walls. */
async function testPreviewSkipsRightAngleWalls() {
  const geometry = new THREE.BoxGeometry(30, 20, 30)
  geometry.computeVertexNormals()
  // Place on the inner +Y face of a recessed tray: build as a thin floor + 4 walls.
  // Simpler: solid box top face sticker that overlaps the edge — reject wall tris.
  const sticker = sampleSticker({
    position: [0, 10, 0],
    normal: [0, 1, 0],
    width: 28,
    height: 28,
    wrapDeg: 110,
  })
  const patch = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(patch)
  const pos = patch!.getAttribute('position')!
  assert.ok(pos.count >= 9, `preview verts ${pos.count}`)
  for (let i = 0; i < pos.count; i++) {
    // Stay on the top face — do not drip down vertical sides.
    assert.ok(pos.getY(i) > 9.5, `wall drip y=${pos.getY(i)}`)
  }
  geometry.dispose()
  patch!.dispose()
}

async function testPreviewSkipsHollowInnerWall() {
  const outer = 20
  const inner = 16
  const height = 36
  const outerShell = new THREE.CylinderGeometry(outer, outer, height, 48, 20, true)
  const innerShell = new THREE.CylinderGeometry(inner, inner, height, 48, 20, true)
  outerShell.computeVertexNormals()
  innerShell.scale(-1, 1, 1)
  innerShell.computeVertexNormals()
  const merged = mergeGeometries([outerShell, innerShell], false)
  outerShell.dispose()
  innerShell.dispose()
  assert.ok(merged)
  merged!.computeVertexNormals()

  const sticker = sampleSticker({
    position: [0, 0, outer],
    normal: [0, 0, 1],
    width: 14,
    height: 14,
    wrapDeg: 80,
  })
  const patch = await buildProjectedPreviewPatch(merged!, sticker)
  assert.ok(patch)
  const pos = patch!.getAttribute('position')!
  assert.ok(pos.count > 30, `preview verts ${pos.count}`)
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getZ(i))
    assert.ok(r > (outer + inner) / 2, `preview leaked to inner wall r=${r}`)
  }
  merged!.dispose()
  patch!.dispose()
}

const tests: [string, () => void | Promise<void>][] = [
  ['previewAndExportShareField', testPreviewAndExportShareField],
  ['ghostMatchesPlacedGrid', testGhostMatchesPlacedGrid],
  ['ghostLooksLikePlaced', testGhostLooksLikePlaced],
  ['previewShellHasWalls', testPreviewShellHasWalls],
  ['previewFollowsDeepGrooves', testPreviewFollowsDeepGrooves],
  ['previewSkipsRightAngleWalls', testPreviewSkipsRightAngleWalls],
  ['previewSkipsHollowInnerWall', testPreviewSkipsHollowInnerWall],
]

async function main() {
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
}
main()
