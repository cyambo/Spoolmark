/**
 * Every procedural test model (testModels.ts), stickered from six sides with
 * both mappings: the field lands on the surface near the click, and on closed
 * models the printed shell is watertight.
 */
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { assertManifold } from './manifold'
import { ensureBoundsTree, projectStickerField } from './stickerProjection'
import { buildProjectedShell, shellOffsets } from './stickerShell'
import { TEST_MODELS, toBinaryStl, type TestModel } from './testModels'
import type { StickerMapping } from '../types'

type V3 = [number, number, number]

const SIDES: V3[] = [
  [0, 0, 1],
  [0, 0, -1],
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
]

/** Open edges (used by one face) and edges used by more than two. */
function edgeDefects(geometry: THREE.BufferGeometry) {
  const index = geometry.index!
  const uses = new Map<string, number>()
  for (let t = 0; t < index.count; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = index.getX(t + e)
      const b = index.getX(t + ((e + 1) % 3))
      const key = a < b ? `${a},${b}` : `${b},${a}`
      uses.set(key, (uses.get(key) ?? 0) + 1)
    }
  }
  let open = 0
  let shared = 0
  for (const n of uses.values()) {
    if (n === 1) open++
    else if (n > 2) shared++
  }
  return { open, shared }
}

function signedVolume(geometry: THREE.BufferGeometry) {
  const pos = geometry.getAttribute('position')
  const index = geometry.index!
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  let v = 0
  for (let t = 0; t < index.count; t += 3) {
    a.fromBufferAttribute(pos, index.getX(t))
    b.fromBufferAttribute(pos, index.getX(t + 1))
    c.fromBufferAttribute(pos, index.getX(t + 2))
    v += a.dot(b.clone().cross(c)) / 6
  }
  return v
}

/** Where a click from `side` lands: the first surface hit coming in from outside. */
function clickFrom(geometry: THREE.BufferGeometry, side: V3) {
  const bvh = ensureBoundsTree(geometry)
  const box = geometry.boundingBox!
  const centre = box.getCenter(new THREE.Vector3())
  const dir = new THREE.Vector3(...side)
  const far = box.getSize(new THREE.Vector3()).length() + 10
  // Slightly off centre, so the ray does not run down a hole or the nail's axis seam.
  const nudge = new THREE.Vector3(0.37, 0.29, 0.21).projectOnPlane(dir).multiplyScalar(
    Math.min(...box.getSize(new THREE.Vector3()).toArray()) * 0.05,
  )
  const ray = new THREE.Ray(centre.clone().add(nudge).addScaledVector(dir, far), dir.clone().negate())
  const hit = bvh.raycastFirst(ray, THREE.DoubleSide)
  if (!hit?.face) return null
  return { point: hit.point, normal: hit.face.normal.clone().normalize() }
}

function stickerAt(point: THREE.Vector3, normal: THREE.Vector3, size: number, mapping: StickerMapping) {
  return {
    position: point.toArray() as V3,
    normal: normal.toArray() as V3,
    rotation: 0,
    width: size,
    height: size,
    mapping,
    mode: 'raise' as const,
    raiseMm: 0.4,
    shellMm: 0.4,
    wrapDeg: 90,
  }
}

async function checkModel(model: TestModel) {
  const geometry = model.build()
  const defects = edgeDefects(geometry)
  if (model.closed) {
    assert.deepEqual(defects, { open: 0, shared: 0 }, `${model.name} is not closed`)
    assert.ok(signedVolume(geometry) > 0, `${model.name} faces inward`)
  } else {
    assert.ok(defects.open > 0, `${model.name} should be open`)
  }
  // The STL round trip keeps every triangle.
  const stl = toBinaryStl(geometry)
  assert.equal(new DataView(stl.buffer).getUint32(80, true), geometry.index!.count / 3)

  const size = geometry.boundingBox!.getSize(new THREE.Vector3())
  // About a third of the model's middle dimension, within the app's sticker sizes.
  const stickerSize = THREE.MathUtils.clamp([size.x, size.y, size.z].sort((a, b) => a - b)[1]! / 3, 4, 30)
  // The tiny cube also gets one bigger than itself.
  const sizes = model.name === 'tiny_cube' ? [stickerSize, 20] : [stickerSize]
  let landed = 0
  for (const side of SIDES) {
    const click = clickFrom(geometry, side)
    if (!click) continue
    landed++
    for (const w of sizes) {
      for (const mapping of ['project', 'wrap'] as const) {
        const label = `${model.name} ${side.join(',')} ${mapping} ${w.toFixed(1)}mm`
        const sticker = stickerAt(click.point, click.normal, w, mapping)
        const field = projectStickerField(geometry, sticker, 24, 24)
        assert.ok(field.coverage > 0, `${label}: nothing landed`)
        // Every sample is within the sticker's reach of the click: half its
        // diagonal across, plus how far a projected corner drops down a curve.
        const reach = w * (mapping === 'wrap' ? 1 : 0.85) + 0.5
        for (const hit of field.hits) {
          if (!hit) continue
          assert.ok(Number.isFinite(hit.point.x + hit.point.y + hit.point.z), `${label}: NaN sample`)
          const d = hit.point.distanceTo(click.point)
          assert.ok(d <= reach, `${label}: sample ${d.toFixed(2)} mm from the click (reach ${reach.toFixed(2)})`)
        }
        COVERAGE.push([label, field.coverage])
        const floor = FULL_COVERAGE.has(model.name) && w === stickerSize ? 0.99 : 0
        assert.ok(field.coverage >= floor, `${label}: coverage ${field.coverage.toFixed(2)}`)
        if (!model.closed) continue
        const { inner, outer } = shellOffsets(sticker)
        const shell = buildProjectedShell(field, inner, outer)
        assert.ok(shell, `${label}: no shell`)
        await assertManifold(shell!, label)
        shell!.dispose()
      }
    }
  }
  assert.ok(landed >= 4, `${model.name}: only ${landed} sides took a click`)
  geometry.dispose()
}

const COVERAGE: [string, number][] = []
/** Models every side of which is wide and smooth enough for the whole sticker. */
const FULL_COVERAGE = new Set(['noisy_sphere', 'open_bowl', 'tiny_cube', 'huge_block'])

async function main() {
  let failed = 0
  for (const model of TEST_MODELS) {
    try {
      await checkModel(model)
      console.log(`ok - ${model.name} (${model.note})`)
    } catch (err) {
      failed++
      console.error(`fail - ${model.name}`)
      console.error(err)
    }
  }
  if (process.env.SHOW_COVERAGE) for (const [l, c] of COVERAGE) console.log(l, c.toFixed(2))
  if (failed) {
    console.error(`${failed} failed`)
    process.exit(1)
  }
  console.log(`All ${TEST_MODELS.length} passed`)
}
main()
