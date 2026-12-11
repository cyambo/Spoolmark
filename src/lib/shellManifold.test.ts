/**
 * Export shells must be closed, oriented solids — including masks whose cells
 * touch only at a corner — and textured shells must keep their UVs.
 */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { assertManifold, ensureManifoldGeometry } from './manifold'
import { shellsByMix } from './projectedStickers'
import { buildProjectedShell, projectStickerField } from './stickerProjection'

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

async function testCheckerMaskIsManifold() {
  const { plate, field } = plateField()
  // Checkerboard: every filled cell meets its diagonal neighbours at a single corner.
  const mask = Array.from({ length: field.gridW * field.gridH }, (_, i) => {
    const x = i % field.gridW
    const y = Math.floor(i / field.gridW)
    return { alpha: (x + y) % 2 === 0 ? 255 : 0 }
  })
  const shell = buildProjectedShell(field, 0.02, 0.42, mask)
  assert.ok(shell, 'checker shell missing')
  // Corner-touching cells get their own vertices, so no edge has four faces.
  assert.ok(edgesUsedTwice(shell!), 'checker shell has non-manifold edges')
  await assertManifold(shell!, 'checker shell')
  shell!.dispose()
  plate.dispose()
}

async function testShellKeepsUvsAfterCheck() {
  const { plate, field } = plateField()
  const shell = buildProjectedShell(field, 0.02, 0.42)!
  await assertManifold(shell, 'shell')
  assert.ok(shell.getAttribute('uv'), 'shell lost its UVs')
  // ensureManifoldGeometry rebuilds positions only — that is why GLB stickers
  // are checked with assertManifold instead.
  const { geometry } = await ensureManifoldGeometry(shell, 'shell')
  assert.equal(geometry.getAttribute('uv'), undefined)
  geometry.dispose()
  shell.dispose()
  plate.dispose()
}

async function testShellsByMixGivesOneSolidPerMix() {
  const { plate, field } = plateField()
  const n = field.gridW * field.gridH
  const mix = new Int16Array(n)
  const lift = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = i % field.gridW
    const y = Math.floor(i / field.gridW)
    mix[i] = (x + y) % 3 === 0 ? -1 : (x + 2 * y) % 2
    lift[i] = x < field.gridW / 2 ? 0 : 0.42
  }
  const parts = shellsByMix(field, mix, lift, 0.02, 0.42)
  assert.deepEqual([...parts.keys()].sort(), [0, 1])
  for (const [mi, geo] of parts) {
    await assertManifold(geo, `mix ${mi}`)
    geo.dispose()
  }
  plate.dispose()
}

const tests: [string, () => Promise<void>][] = [
  ['checkerMaskIsManifold', testCheckerMaskIsManifold],
  ['shellKeepsUvsAfterCheck', testShellKeepsUvsAfterCheck],
  ['shellsByMixGivesOneSolidPerMix', testShellsByMixGivesOneSolidPerMix],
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
