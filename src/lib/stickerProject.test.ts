/**
 * The Project mapping's one rule (see stickerProject.ts): the sticker is the
 * surface that faces it and joins up with the clicked point, sample by sample.
 */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { projectStickerField } from './stickerProjection'

/** A 40 mm long extrusion (along Y) of the closed x–z outline `outline`. */
function extrude(outline: [number, number][]): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(...outline[0]!)
  for (const p of outline.slice(1)) s.lineTo(...p)
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: 40, bevelEnabled: false })
  g.rotateX(Math.PI / 2)
  g.translate(0, 20, 0)
  g.computeVertexNormals()
  return g
}

function testStopsAtDropFollowsSlopedGroove() {
  // Top at z = 10 with a 45° V-groove 4 mm deep (x −4…4), then at x = 8 a
  // 5 mm drop to z = 5.
  const geometry = extrude([
    [-20, 0],
    [20, 0],
    [20, 5],
    [8, 5],
    [8, 10],
    [4, 10],
    [0, 6],
    [-4, 10],
    [-20, 10],
  ])
  const field = projectStickerField(
    geometry,
    { position: [-6, 0, 10], normal: [0, 0, 1], rotation: 0, width: 24, height: 10 },
    48,
    20,
  )
  let groove = 0
  let beyondGroove = 0
  for (const hit of field.hits) {
    if (!hit) continue
    assert.ok(hit.point.z > 5.5, `went down the drop z=${hit.point.z}`)
    if (hit.point.z < 9.9) groove++
    if (hit.point.x > 4.1) beyondGroove++
  }
  assert.ok(groove > 100, `groove walls followed ${groove}`)
  assert.ok(beyondGroove > 50, `top past the groove covered ${beyondGroove}`)
  geometry.dispose()
}

function testUnderOverhangNotReached() {
  // A shelf (z 8–10, x ±10) on a 4 mm post over a base (top at z = 2). The
  // base beside the shelf faces the sticker too, but it is only reached by
  // going down the shelf's edge, under it and back out.
  const geometry = extrude([
    [-20, 0],
    [20, 0],
    [20, 2],
    [2, 2],
    [2, 8],
    [10, 8],
    [10, 10],
    [-10, 10],
    [-10, 8],
    [-2, 8],
    [-2, 2],
    [-20, 2],
  ])
  const field = projectStickerField(
    geometry,
    { position: [0, 0, 10], normal: [0, 0, 1], rotation: 0, width: 30, height: 10 },
    30,
    10,
  )
  let onShelf = 0
  for (const hit of field.hits) {
    if (!hit) continue
    assert.ok(hit.point.z > 9.99, `reached under the shelf z=${hit.point.z}`)
    onShelf++
  }
  assert.ok(onShelf > 150, `shelf covered ${onShelf}`)
  geometry.dispose()
}

function testCutOffStopsAtTurn() {
  // A cylinder along Z: with a 45° cut-off the sticker stops where the
  // surface has turned 45° from the sticker's direction (|x| = r·sin 45°).
  const geometry = new THREE.CylinderGeometry(10, 10, 30, 96, 1)
  geometry.rotateX(Math.PI / 2)
  geometry.computeVertexNormals()
  const field = projectStickerField(
    geometry,
    { position: [0, 10, 0], normal: [0, 1, 0], rotation: 0, width: 20, height: 20, wrapDeg: 45 },
    40,
    40,
  )
  let widest = 0
  for (const hit of field.hits) if (hit) widest = Math.max(widest, Math.abs(hit.point.x))
  const edge = 10 * Math.sin(Math.PI / 4)
  assert.ok(widest < edge + 0.6 && widest > edge - 0.6, `stops at the cut-off: |x| ≤ ${widest}, expected ~${edge}`)
  geometry.dispose()
}

const tests: [string, () => void][] = [
  ['stopsAtDropFollowsSlopedGroove', testStopsAtDropFollowsSlopedGroove],
  ['underOverhangNotReached', testUnderOverhangNotReached],
  ['cutOffStopsAtTurn', testCutOffStopsAtTurn],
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
if (failed) process.exit(1)
console.log(`All ${tests.length} passed`)
