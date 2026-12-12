import assert from 'node:assert/strict'
import * as THREE from 'three'
import { prepareBasePart } from './export3mf.ts'
import { ensureManifoldGeometry } from './manifold.ts'
import { describeMeshRepair, repairMesh } from './meshRepair.ts'

/** STL-style soup: every triangle has its own three vertices. */
function soup(geometry: THREE.BufferGeometry): number[] {
  const g = geometry.index ? geometry.toNonIndexed() : geometry
  return Array.from(g.getAttribute('position').array as Float32Array)
}

function fromSoup(values: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(values), 3))
  return g
}

function box(size = 10, offset = 0): number[] {
  const b = new THREE.BoxGeometry(size, size, size)
  b.translate(offset, 0, 0)
  const s = soup(b)
  b.dispose()
  return s
}

function tri(s: number[], i: number): number[] {
  return s.slice(i * 9, i * 9 + 9)
}

function reversed(t: number[]): number[] {
  return [...t.slice(0, 3), ...t.slice(6, 9), ...t.slice(3, 6)]
}

function signedVolume(g: THREE.BufferGeometry): number {
  const p = g.getAttribute('position')
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  let v = 0
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i)
    b.fromBufferAttribute(p, i + 1)
    c.fromBufferAttribute(p, i + 2)
    v += a.dot(b.clone().cross(c)) / 6
  }
  return v
}

async function assertSolid(g: THREE.BufferGeometry, label: string) {
  const { geometry } = await ensureManifoldGeometry(g, label)
  geometry.dispose()
}

async function testCleanBoxUntouched() {
  const { geometry, report } = repairMesh(fromSoup(box()))
  assert.equal(geometry, null)
  assert.equal(describeMeshRepair(report), null)
}

async function testHoleFilled() {
  // Drop both triangles of one face: a square hole of four edges.
  const s = box()
  const holed = s.slice(0, 9 * 10)
  const input = fromSoup(holed)
  await assert.rejects(() => ensureManifoldGeometry(input, 'holed'))
  const { geometry, report } = repairMesh(input)
  assert.ok(geometry)
  assert.equal(report.holesFilled, 1)
  assert.equal(report.openEdgesLeft, 0)
  await assertSolid(geometry, 'filled')
  assert.ok(Math.abs(signedVolume(geometry) - 1000) < 1e-3)
}

async function testFlippedFaces() {
  const s = box()
  const parts: number[] = []
  for (let i = 0; i < 12; i++) parts.push(...(i === 3 || i === 7 ? reversed(tri(s, i)) : tri(s, i)))
  const { geometry, report } = repairMesh(fromSoup(parts))
  assert.ok(geometry)
  assert.equal(report.flippedTriangles, 2)
  assert.equal(report.turnedOutsideIn, false)
  await assertSolid(geometry, 'flipped')
  assert.ok(signedVolume(geometry) > 0)
}

async function testInsideOut() {
  const s = box()
  const parts: number[] = []
  for (let i = 0; i < 12; i++) parts.push(...reversed(tri(s, i)))
  const { geometry, report } = repairMesh(fromSoup(parts))
  assert.ok(geometry)
  assert.equal(report.turnedOutsideIn, true)
  assert.equal(report.flippedTriangles, 12)
  assert.ok(signedVolume(geometry) > 0)
  assert.match(describeMeshRepair(report)!, /right way out/)
}

async function testHollowShellKept() {
  // Outer box plus an inward-facing inner box: a hollow part, on purpose.
  const inner = box(4)
  const innerRev: number[] = []
  for (let i = 0; i < 12; i++) innerRev.push(...reversed(tri(inner, i)))
  const { geometry, report } = repairMesh(fromSoup([...box(10), ...innerRev]))
  assert.equal(geometry, null)
  assert.equal(report.flippedTriangles, 0)
}

async function testDuplicatesAndSlivers() {
  const s = box()
  // Repeat a triangle, and add one whose corners are within the weld distance.
  const sliver = [0, 0, 0, 1e-5, 0, 0, 0, 1e-5, 0]
  const { geometry, report } = repairMesh(fromSoup([...s, ...tri(s, 0), ...sliver]))
  assert.ok(geometry)
  assert.equal(report.removedTriangles, 2)
  await assertSolid(geometry, 'deduped')
}

async function testBackToBackWallRemoved() {
  // Two boxes touching on a face, each with its own copy of that face: the
  // shared wall is internal, and both copies go.
  const a = box(10, 0)
  // Mirror A across x = 5 (reversing winding) so the shared face matches exactly.
  const b: number[] = []
  for (let i = 0; i < 12; i++) {
    const t = reversed(tri(a, i))
    for (let k = 0; k < 9; k += 3) t[k] = 10 - t[k]
    b.push(...t)
  }
  const { geometry, report } = repairMesh(fromSoup([...a, ...b]))
  assert.ok(geometry)
  assert.equal(report.removedTriangles, 4)
  await assertSolid(geometry, 'joined')
  assert.ok(Math.abs(signedVolume(geometry) - 2000) < 1e-2)
}

async function testHairlineCrackWelded() {
  const s = box()
  // Nudge one corner copy by 0.2 µm: an invisible crack Manifold won't close.
  s[0] += 2e-4
  const { geometry } = repairMesh(fromSoup(s))
  assert.ok(geometry)
  await assertSolid(geometry, 'welded')
}

async function testBigHoleLeftAndReported() {
  const s = box()
  const { geometry, report } = repairMesh(fromSoup(s.slice(0, 9 * 10)), { maxHoleEdges: 3 })
  assert.equal(geometry, null)
  assert.equal(report.openEdgesLeft, 4)
  assert.match(describeMeshRepair(report)!, /not watertight \(4 open edges\)/)
}

async function testBasePartFallsBack() {
  const open = fromSoup(box().slice(0, 9 * 10))
  const { geometry, notWatertight } = await prepareBasePart(open, 'Base')
  assert.match(notWatertight ?? '', /Base/)
  assert.equal(geometry.getAttribute('position').count, 30)

  const { geometry: solid, notWatertight: none } = await prepareBasePart(fromSoup(box()), 'Base')
  assert.equal(none, null)
  assert.ok(solid.index)
}

async function main() {
  await testCleanBoxUntouched()
  await testHoleFilled()
  await testFlippedFaces()
  await testInsideOut()
  await testHollowShellKept()
  await testDuplicatesAndSlivers()
  await testBackToBackWallRemoved()
  await testHairlineCrackWelded()
  await testBigHoleLeftAndReported()
  await testBasePartFallsBack()
  console.log('meshRepair.test.ts: ok')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
