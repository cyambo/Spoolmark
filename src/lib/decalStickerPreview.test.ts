/**
 * Preview uses Three.js DecalGeometry (clipped source tris) so stickers sit
 * flush — not a UV-grid membrane that bites holes in cabin roofs.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { MeshBVH } from 'three-mesh-bvh'
import {
  buildDecalPreviewGeometry,
  decalProjectorDepth,
} from './decalStickerPreview'
import { buildProjectedPreviewPatch } from './projectedStickers'
import { ensureBoundsTree } from './stickerProjection'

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

function rmsToSurface(
  patch: THREE.BufferGeometry,
  bvh: MeshBVH,
  outward: THREE.Vector3,
) {
  const pos = patch.getAttribute('position')!
  const p = new THREE.Vector3()
  let sum = 0
  let n = 0
  for (let i = 0; i < pos.count; i += 3) {
    p.fromBufferAttribute(pos, i)
    // Closest surface point — flush decal should sit near zero distance.
    const target = {
      point: new THREE.Vector3(),
      distance: 0,
      faceIndex: 0,
    }
    const hit = bvh.closestPointToPoint(p, target, 0, 2)
    if (!hit) continue
    sum += hit.distance * hit.distance
    n++
    // Should not dive deep into the solid opposite the outward normal.
    const into = p.clone().sub(hit.point).dot(outward)
    assert.ok(into > -0.35, `decal vertex sunk into mesh by ${into}`)
  }
  return n === 0 ? Infinity : Math.sqrt(sum / n)
}

await (async () => {
  const geometry = loadScaled('public/fixtures/benchy.stl')
  const bvh = ensureBoundsTree(geometry)
  // Cabin roof corner — the jagged "bite" repro from the user screenshot.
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
  const depth = decalProjectorDepth(geometry, sticker)
  assert.ok(depth <= 4.5, `cabin roof decal depth too deep ${depth}`)
  const patch = await buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(patch, 'cabin roof should yield a preview patch')
  assert.notEqual(
    patch!.userData.previewSource,
    'decal',
    'preview must not use DecalGeometry (planar membrane)',
  )
  const verts = patch!.getAttribute('position')?.count ?? 0
  assert.ok(verts >= 24, `cabin roof verts ${verts}`)
  const rms = rmsToSurface(patch!, bvh, n)
  assert.ok(rms < 0.35, `cabin roof preview not flush rms=${rms}`)
  // First-hit / geodesic filter: must not keep opposite cabin walls / doorway spans.
  const pos = patch!.getAttribute('position')!
  let minY = Infinity
  for (let i = 0; i < pos.count; i++) minY = Math.min(minY, pos.getY(i))
  // Corner wrap may climb a few mm down the wall; must not reach cabin floor (~0).
  assert.ok(minY > hit.point.y - 4, `cabin roof preview dove into cabin minY=${minY}`)
  assert.ok(minY > 6, `cabin roof preview reached cabin interior minY=${minY}`)
  patch!.dispose()
  geometry.dispose()
  console.log('ok - benchyCabinRoofDecalIsFlush')
})()

{
  const geometry = loadScaled('public/fixtures/benchy.stl')
  const bvh = ensureBoundsTree(geometry)
  const hit = bvh.raycastFirst(
    new THREE.Ray(new THREE.Vector3(-40, 8, 5), new THREE.Vector3(1, 0, 0)),
    THREE.FrontSide,
    0,
    200,
  )
  assert.ok(hit?.point && hit.face, 'expected hull hit')
  let n = hit.face.normal.clone()
  if (n.dot(new THREE.Vector3(-1, 0, 0)) < 0) n.negate()
  const sticker = sampleSticker(
    {
      position: hit.point.toArray() as [number, number, number],
      normal: n.toArray() as [number, number, number],
    },
    { width: 28, height: 28, rotation: Math.PI },
  )
  const patch = buildDecalPreviewGeometry(geometry, sticker)
  assert.ok(patch)
  const pos = patch!.getAttribute('position')!
  let maxX = -Infinity
  for (let i = 0; i < pos.count; i++) maxX = Math.max(maxX, pos.getX(i))
  // Facing filter + shallow depth: stay on port hull, not cabin interior.
  assert.ok(maxX < -4, `hull decal leaked inward maxX=${maxX}`)
  patch!.dispose()
  geometry.dispose()
  console.log('ok - benchyHullDecalStaysExterior')
}

{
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
  const patch = buildDecalPreviewGeometry(geometry, sticker)
  assert.ok(patch)
  assert.ok((patch!.getAttribute('position')?.count ?? 0) >= 48)
  patch!.dispose()
  geometry.dispose()
  console.log('ok - brainDecalProducesSurfacePatch')
}

console.log('All decal preview tests passed')
