/**
 * Preview uses the same three-mesh-bvh raycast field as export — first-hit
 * orthographic projection. That stays on the near surface (Benchy hull) instead
 * of DecalGeometry's clip box, which also paints cabin walls inside the box.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { MeshBVH } from 'three-mesh-bvh'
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
    width: 28,
    height: 28,
    rotation: Math.PI,
    wrapDeg: 110,
    mode: 'color' as const,
    raiseMm: 0.4,
    shellMm: 0.2,
    maxColors: 8,
    projectRes: 20,
    ...overrides,
  }
}

{
  const geometry = loadScaled('public/fixtures/benchy.stl')
  ensureBoundsTree(geometry)
  const hit = geometry.boundsTree!.raycastFirst(
    new THREE.Ray(new THREE.Vector3(-40, 8, 5), new THREE.Vector3(1, 0, 0)),
    THREE.FrontSide,
    0,
    200,
  )
  assert.ok(hit?.point && hit.face, 'expected Benchy hull hit')
  let n = hit.face.normal.clone()
  if (n.dot(new THREE.Vector3(-1, 0, 0)) < 0) n.negate()
  const sticker = sampleSticker({
    position: hit.point.toArray() as [number, number, number],
    normal: n.toArray() as [number, number, number],
  })
  const patch = buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(patch, 'Benchy hull should yield a raycast preview patch')
  const pos = patch!.getAttribute('position')!
  assert.ok(pos.count >= 24, `Benchy preview verts ${pos.count}`)

  const origin = new THREE.Vector3(...sticker.position)
  const normal = new THREE.Vector3(...sticker.normal)
  let minD = Infinity
  let maxD = -Infinity
  let minX = Infinity
  let maxX = -Infinity
  const p = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i)
    const d = p.clone().sub(origin).dot(normal)
    minD = Math.min(minD, d)
    maxD = Math.max(maxD, d)
    minX = Math.min(minX, p.x)
    maxX = Math.max(maxX, p.x)
  }
  // First-hit field stays on the port hull — not a prism into the cabin.
  assert.ok(maxD - minD < 5, `Benchy along-normal span ${maxD - minD}`)
  assert.ok(maxX < -6, `Benchy preview leaked inward maxX=${maxX}`)
  patch!.dispose()
  geometry.dispose()
  console.log('ok - benchyHullRaycastIsSurfaceNotCabinPrism')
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
  assert.ok(hit?.point && hit.face, 'expected brain hit')
  let n = hit.face.normal.clone()
  if (n.y < 0) n.negate()
  const sticker = sampleSticker(
    {
      position: hit.point.toArray() as [number, number, number],
      normal: n.toArray() as [number, number, number],
    },
    { width: 20, height: 20, wrapDeg: 120 },
  )
  const patch = buildProjectedPreviewPatch(geometry, sticker)
  assert.ok(patch, 'brain should yield a raycast preview patch')
  const verts = patch!.getAttribute('position')?.count ?? 0
  assert.ok(verts >= 48, `brain preview verts ${verts}`)
  patch!.dispose()
  geometry.dispose()
  console.log('ok - brainRaycastProducesSurfacePatch')
}

console.log('All raycast preview tests passed')
