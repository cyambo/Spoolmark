/**
 * Projection regression snapshot.
 *
 * Projects stickers onto the Benchy and brain fixtures and a few primitives,
 * at seeded placements, sizes, cell sizes, both mappings and two wrap angles,
 * and compares what comes out with `projectionRegression.snap.json`:
 * how many grid samples hit the model, how many cells print, the shell's
 * triangle count and the hits' centroid.
 *
 * stickerProjection.ts and projectionPolicy.ts are full of hand-tuned
 * thresholds; most of them change the output without any other test noticing.
 * This test notices. When a change to the projection is intended, look at the
 * diff it prints, then rewrite the snapshot:
 *
 *   UPDATE_SNAPSHOT=1 npx tsx src/lib/projectionRegression.test.ts
 *
 * A three.js upgrade can also move it (its primitives and BVH).
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import {
  buildProjectedShell,
  cellSolid,
  projectStickerField,
  stickerProjectionRes,
  type ProjectionTarget,
} from './stickerProjection'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const SNAPSHOT = path.join(here, 'projectionRegression.snap.json')
const PLACEMENTS = 4

type CaseResult = { hits: number; solid: number; tris: number; centroid: [number, number, number] }

function loadStl(rel: string) {
  const buf = fs.readFileSync(path.join(root, rel))
  const g = new STLLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))
  g.computeVertexNormals()
  g.center()
  g.computeBoundingBox()
  const size = new THREE.Vector3()
  g.boundingBox!.getSize(size)
  const k = 80 / Math.max(size.x, size.y, size.z)
  g.scale(k, k, k)
  g.computeBoundingBox()
  return g
}

function seededRandom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const round = (n: number, step: number) => Math.round(n / step) * step

function runCases(): Record<string, CaseResult> {
  const models: [string, THREE.BufferGeometry][] = [
    ['benchy', loadStl('testdata/fixtures/benchy.stl')],
    ['brain', loadStl('testdata/fixtures/BrainV3.stl')],
    ['sphere', new THREE.SphereGeometry(30, 64, 48)],
    ['box', new THREE.BoxGeometry(40, 30, 20, 4, 4, 4)],
    ['knot', new THREE.TorusKnotGeometry(25, 7, 160, 24)],
    ['cylinder', new THREE.CylinderGeometry(15, 15, 50, 64, 8)],
  ]
  const random = seededRandom(12345)
  const out: Record<string, CaseResult> = {}
  for (const [name, geometry] of models) {
    const pos = geometry.getAttribute('position')
    const nrm = geometry.getAttribute('normal')
    for (let p = 0; p < PLACEMENTS; p++) {
      // A mesh vertex and its normal: where a click on the model lands.
      const vi = Math.floor(random() * pos.count)
      const position: [number, number, number] = [pos.getX(vi), pos.getY(vi), pos.getZ(vi)]
      const normal: [number, number, number] = [nrm.getX(vi), nrm.getY(vi), nrm.getZ(vi)]
      for (const size of [8, 25, 70]) {
        for (const cellMm of [0.4, 1.2]) {
          for (const mapping of ['project', 'wrap'] as const) {
            if (mapping === 'wrap' && size === 70) continue
            for (const wrapDeg of [110, 50]) {
              const target: ProjectionTarget & { cellMm: number } = {
                position,
                normal,
                rotation: round(random() * Math.PI * 2, 0.001),
                width: size,
                height: size * 0.8,
                mapping,
                wrapDeg,
                cellMm,
              }
              const { gridW, gridH } = stickerProjectionRes(target)
              const field = projectStickerField(geometry, target, gridW, gridH)
              let hits = 0
              const c = new THREE.Vector3()
              for (const hit of field.hits) {
                if (!hit) continue
                hits++
                c.add(hit.point)
              }
              if (hits) c.divideScalar(hits)
              let solid = 0
              for (let gy = 0; gy < gridH; gy++) {
                for (let gx = 0; gx < gridW; gx++) if (cellSolid(field, gx, gy)) solid++
              }
              const shell = buildProjectedShell(field, -0.1, 0.6)
              const tris = shell ? shell.getIndex()!.count / 3 : 0
              shell?.dispose()
              const key = `${name}#${p} ${size}mm ${cellMm}mm-cells ${mapping} wrap${wrapDeg}`
              out[key] = {
                hits,
                solid,
                tris,
                centroid: [round(c.x, 0.01), round(c.y, 0.01), round(c.z, 0.01)].map((v) => +v.toFixed(2)) as [
                  number,
                  number,
                  number,
                ],
              }
            }
          }
        }
      }
    }
  }
  return out
}

const actual = runCases()

if (process.env.UPDATE_SNAPSHOT) {
  fs.writeFileSync(SNAPSHOT, JSON.stringify(actual, null, 1) + '\n')
  console.log(`Wrote ${Object.keys(actual).length} cases to ${path.relative(root, SNAPSHOT)}`)
} else {
  assert.ok(fs.existsSync(SNAPSHOT), 'No snapshot: run with UPDATE_SNAPSHOT=1 to create it')
  const expected = JSON.parse(fs.readFileSync(SNAPSHOT, 'utf8')) as Record<string, CaseResult>
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)])
  const diffs: string[] = []
  for (const key of keys) {
    const was = expected[key]
    const now = actual[key]
    if (!was || !now) {
      diffs.push(`${key}: ${was ? 'no longer run' : 'new case'}`)
      continue
    }
    const changes = (['hits', 'solid', 'tris'] as const)
      .filter((f) => was[f] !== now[f])
      .map((f) => `${f} ${was[f]} → ${now[f]}`)
    if (was.centroid.some((v, i) => v !== now.centroid[i])) {
      changes.push(`centroid ${was.centroid.join(',')} → ${now.centroid.join(',')}`)
    }
    if (changes.length) diffs.push(`${key}: ${changes.join(', ')}`)
  }
  if (diffs.length) {
    console.error(`fail - projection output changed in ${diffs.length} of ${keys.size} cases:`)
    for (const d of diffs.slice(0, 25)) console.error(`  ${d}`)
    if (diffs.length > 25) console.error(`  … and ${diffs.length - 25} more`)
    console.error('If the change is intended, rewrite the snapshot: UPDATE_SNAPSHOT=1 npx tsx src/lib/projectionRegression.test.ts')
    process.exit(1)
  }
  console.log(`projection regression: all ${keys.size} cases match`)
}
