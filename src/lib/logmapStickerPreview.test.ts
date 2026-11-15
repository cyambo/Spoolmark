/**
 * geometry-central WASM log-map preview: flush source tris, no cabin punch-through.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { MeshBVH } from 'three-mesh-bvh'
import { buildLogmapPreviewGeometry } from './logmapStickerPreview'
import { buildProjectedPreviewPatch } from './projectedStickers'
import { ensureBoundsTree } from './stickerProjection'
import { ensureLogmapModule } from './logmapWasm'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function loadScaled(rel: string, target = 80): THREE.BufferGeometry {
  const buf = fs.readFileSync(path.join(root, rel))
  const g = new STLLoader().parse(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  )
  g.computeVertexNormals()
  g.center()
  const size = new THREE.Vector3()
  g.computeBoundingBox()
  g.boundingBox!.getSize(size)
  const s = target / Math.max(size.x, size.y, size.z)
  g.scale(s, s, s)
  g.boundsTree = new MeshBVH(g)
  return g
}

function sampleSticker(
  hit: { position: [number, number, number]; normal: [number, number, number] },
  overrides: Record<string, unknown> = {},
) {
  return {
    id: 't',
    name: 't',
    imageDataUrl: 'data:,',
    position: hit.position,
    normal: hit.normal,
    width: 20,
    height: 20,
    rotation: 0,
    wrapDeg: 110,
    mode: 'color' as const,
    raiseMm: 0.4,
    shellMm: 0.2,
    maxColors: 8,
    projectRes: 20,
    ...overrides,
  }
}

async function testWasmLoads() {
  const M = await ensureLogmapModule()
  assert.equal(typeof M._gc_compute_logmap, 'function')
  assert.equal(typeof M._gc_compute_logmap_ex, 'function')
}

async function testBenchyCabinRoofLogmap() {
  const geometry = loadScaled('public/fixtures/benchy.stl')
  const bvh = ensureBoundsTree(geometry)
  const hit = bvh.raycastFirst(
    new THREE.Ray(new THREE.Vector3(8, 50, 8), new THREE.Vector3(0, -1, 0)),
    THREE.FrontSide,
    0,
    120,
  )
  assert.ok(hit?.point && hit.face, 'expected cabin roof hit')
  let n = hit.face.normal.clone()
  if (n.y < 0) n.negate()
  const sticker = sampleSticker({
    position: hit.point.toArray() as [number, number, number],
    normal: n.toArray() as [number, number, number],
  })
  const patch = await buildLogmapPreviewGeometry(geometry, sticker)
  assert.ok(patch, 'cabin roof logmap patch missing')
  const pos = patch!.getAttribute('position')!
  assert.ok(pos.count >= 24, `cabin roof verts ${pos.count}`)
  let minY = Infinity
  let maxY = -Infinity
  for (let i = 0; i < pos.count; i++) {
    minY = Math.min(minY, pos.getY(i))
    maxY = Math.max(maxY, pos.getY(i))
  }
  // Must stay on the roof — not dive to cabin floor through the doorway.
  assert.ok(minY > 6, `cabin roof logmap reached interior minY=${minY}`)
  assert.ok(maxY > hit.point.y - 1, `cabin roof logmap left the roof maxY=${maxY}`)
  patch!.dispose()
  geometry.dispose()
}

async function testBrainTopLogmap() {
  const geometry = loadScaled('public/fixtures/brain_cut.stl')
  const bvh = ensureBoundsTree(geometry)
  const hit = bvh.raycastFirst(
    new THREE.Ray(new THREE.Vector3(-12, 50, 0), new THREE.Vector3(0, -1, 0)),
    THREE.FrontSide,
    0,
    120,
  )
  assert.ok(hit?.point && hit.face)
  let n = hit.face.normal.clone()
  if (n.y < 0) n.negate()
  const sticker = sampleSticker({
    position: hit.point.toArray() as [number, number, number],
    normal: n.toArray() as [number, number, number],
  })
  const logmap = await buildLogmapPreviewGeometry(geometry, sticker)
  assert.ok(logmap, 'brain top logmap patch missing')
  assert.ok((logmap!.getAttribute('position')?.count ?? 0) >= 48)
  logmap!.dispose()
  const patch = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(patch)
  assert.ok((patch!.getAttribute('position')?.count ?? 0) >= 48)
  // Preview must never fall back to DecalGeometry (planar membrane across sulci).
  assert.equal(patch!.userData.previewSource, 'logmap')
  patch!.dispose()
  geometry.dispose()
}

/** Large sticker into a sulcus: still log-map source tris, never Decal membrane. */
async function testBrainSulcusNoDecalMembrane() {
  const geometry = loadScaled('public/fixtures/brain_cut.stl')
  const bvh = ensureBoundsTree(geometry)
  const hit = bvh.raycastFirst(
    new THREE.Ray(new THREE.Vector3(-8, 50, 8), new THREE.Vector3(0, -1, 0)),
    THREE.FrontSide,
    0,
    120,
  )
  assert.ok(hit?.point && hit.face)
  let n = hit.face.normal.clone()
  if (n.y < 0) n.negate()
  const sticker = sampleSticker({
    position: hit.point.toArray() as [number, number, number],
    normal: n.toArray() as [number, number, number],
    width: 40,
    height: 40,
    wrapDeg: 120,
  })
  const patch = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(patch, 'sulcus preview missing')
  assert.notEqual(patch!.userData.previewSource, 'decal')
  assert.ok(
    patch!.userData.previewSource === 'logmap' ||
      patch!.userData.previewSource === 'field',
    `unexpected previewSource ${patch!.userData.previewSource}`,
  )
  // Source-tri / field patches stay near the placement — not a flat span across air.
  const pos = patch!.getAttribute('position')!
  let maxDist = 0
  for (let i = 0; i < pos.count; i++) {
    const d = Math.hypot(
      pos.getX(i) - hit.point.x,
      pos.getY(i) - hit.point.y,
      pos.getZ(i) - hit.point.z,
    )
    maxDist = Math.max(maxDist, d)
  }
  assert.ok(maxDist < 45, `preview spanned too far maxDist=${maxDist}`)
  patch!.dispose()
  geometry.dispose()
}

async function main() {
  const tests: [string, () => void | Promise<void>][] = [
    ['wasmLoads', testWasmLoads],
    ['benchyCabinRoofLogmap', testBenchyCabinRoofLogmap],
    ['brainTopLogmap', testBrainTopLogmap],
    ['brainSulcusNoDecalMembrane', testBrainSulcusNoDecalMembrane],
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
  if (failed) {
    console.error(`${failed} failed`)
    process.exit(1)
  }
  console.log(`All ${tests.length} passed`)
}

main()
