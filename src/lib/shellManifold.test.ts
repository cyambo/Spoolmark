/**
 * Export shells must be closed, oriented solids — including masks whose cells
 * touch only at a corner — and textured shells must keep their UVs.
 */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { assertManifold, ensureManifoldGeometry } from './manifold'
import { shellsByMix } from './projectedStickers'
import { projectStickerField } from './stickerProjection'
import { buildProjectedShell, shellOffsets } from './stickerShell'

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

/**
 * A deep inset on a tight curve (both mappings) is still one closed solid, and
 * it stays inside the model: from the inset depth below the surface to a hair above.
 */
async function testInsetOnSphereIsSunkAndManifold() {
  for (const mapping of ['wrap', 'project'] as const) {
    for (const r of [8, 20]) {
      const sphere = new THREE.SphereGeometry(r, 64, 48)
      const sticker = {
        position: [0, 0, r] as [number, number, number],
        normal: [0, 0, 1] as [number, number, number],
        rotation: 0,
        width: r,
        height: r * 0.6,
        mapping,
        wrapDeg: 110,
        mode: 'inset' as const,
        raiseMm: 0.4,
        shellMm: 0.4,
        insetMm: 1.5,
      }
      const field = projectStickerField(sphere, sticker, 24, 14)
      const { inner, outer } = shellOffsets(sticker)
      const shell = shellsByMix(field, new Int16Array(24 * 14).fill(0), null, inner, outer).get(0)
      assert.ok(shell, `${mapping} r${r}: no shell`)
      const { geometry } = await ensureManifoldGeometry(shell!, `inset ${mapping} r${r}`)
      const p = geometry.getAttribute('position')
      const v = new THREE.Vector3()
      let lo = Infinity
      let hi = -Infinity
      for (let i = 0; i < p.count; i++) {
        const d = v.fromBufferAttribute(p, i).length() - r
        lo = Math.min(lo, d)
        hi = Math.max(hi, d)
      }
      // Sphere facets sit up to ~0.03r inside the true radius; allow for that.
      assert.ok(lo > -1.5 - 0.1 && lo < -1.4, `${mapping} r${r}: bottom ${lo}`)
      assert.ok(hi < 0.05, `${mapping} r${r}: top pokes out ${hi}`)
      geometry.dispose()
      shell!.dispose()
      sphere.dispose()
    }
  }
}

/**
 * Textured exports give walls their own vertices, coloured from the centre
 * of the cell they bound: still one watertight solid (welded), and no wall
 * samples the image on the outline itself.
 */
async function testCellWallUvsStayManifold() {
  const { field } = plateField()
  const mask = Array.from({ length: field.gridW * field.gridH }, (_, i) => {
    const gx = i % field.gridW
    const gy = Math.floor(i / field.gridW)
    return { alpha: (gx + gy) % 2 === 0 ? 255 : 0 }
  })
  const shell = buildProjectedShell(field, 0.02, 1, mask, null, { cellWallUv: true })!
  await assertManifold(shell, 'checker shell with cell wall UVs')
  const plain = buildProjectedShell(field, 0.02, 1, mask, null)!
  assert.ok(shell.getAttribute('position').count > plain.getAttribute('position').count, 'walls got own vertices')
  // Top and floor vertices sit on grid corners; wall vertices at cell
  // centres, half a cell in from every grid line, never on the outline.
  const uv = shell.getAttribute('uv')
  const extra = shell.getAttribute('position').count - plain.getAttribute('position').count
  let centred = 0
  for (let i = 0; i < uv.count; i++) {
    const fu = (uv.getX(i) * field.gridW + 1e-4) % 1
    const fv = (uv.getY(i) * field.gridH + 1e-4) % 1
    const corner = fu < 0.01 && fv < 0.01
    const centre = Math.abs(fu - 0.5) < 0.01 && Math.abs(fv - 0.5) < 0.01
    assert.ok(corner || centre, `uv ${uv.getX(i)},${uv.getY(i)} is neither a corner nor a cell centre`)
    if (centre) centred++
  }
  assert.equal(centred, extra, 'every wall vertex samples a cell centre')
}

const tests: [string, () => Promise<void>][] = [
  ['insetOnSphereIsSunkAndManifold', testInsetOnSphereIsSunkAndManifold],
  ['checkerMaskIsManifold', testCheckerMaskIsManifold],
  ['cellWallUvsStayManifold', testCellWallUvsStayManifold],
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
