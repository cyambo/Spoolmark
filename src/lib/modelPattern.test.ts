import assert from 'node:assert/strict'
import * as THREE from 'three'
import { MODEL_PATTERNS, patternMarks } from './modelPattern'
import { paintMesh } from './modelPaint'
import { parseProjectValue } from './projectFile'

// Every pattern marks part of each face of a cube, on round coordinates too.
for (const { kind } of MODEL_PATTERNS) {
  for (const sizeMm of [4, 10, 20]) {
    for (const z of [0, 10, 20]) {
      let on = 0
      const n = 200
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) if (patternMarks({ kind, sizeMm }, (i * 60) / n, (j * 60) / n, z)) on++
      const share = on / (n * n)
      assert.ok(share > 0.05 && share < 0.8, `${kind} ${sizeMm} at z ${z}: ${share}`)
    }
  }
}

// On a mesh, about the marked share of the surface takes the filament.
const cube = new THREE.BoxGeometry(20, 20, 20)
cube.deleteAttribute('normal')
cube.deleteAttribute('uv')
const mesh = paintMesh(cube, [{ center: [0, 0, 0], pattern: { kind: 'stripes', sizeMm: 8 }, filamentId: 'k' }])
const tri = new THREE.Triangle()
let painted = 0
let total = 0
mesh.colors.forEach((id, t) => {
  tri.a.fromArray(mesh.positions, mesh.indices[t * 3]! * 3)
  tri.b.fromArray(mesh.positions, mesh.indices[t * 3 + 1]! * 3)
  tri.c.fromArray(mesh.positions, mesh.indices[t * 3 + 2]! * 3)
  total += tri.getArea()
  if (id === 'k') painted += tri.getArea()
})
assert.ok(Math.abs(total - 2400) < 1, `surface kept: ${total}`)
assert.ok(painted / total > 0.4 && painted / total < 0.6, `painted share ${painted / total}`)

// Saved and read back; an unknown kind is dropped.
const project = parseProjectValue({
  format: 'spoolmark',
  version: '1.7',
  filaments: [],
  stickers: [],
  paint: [
    { center: [0, 0, 0], pattern: { kind: 'dots', sizeMm: 500 }, filamentId: 'k' },
    { center: [0, 0, 0], pattern: { kind: 'plaid', sizeMm: 5 }, filamentId: 'k' },
  ],
})
assert.deepEqual(project.paint, [{ center: [0, 0, 0], pattern: { kind: 'dots', sizeMm: 100 }, filamentId: 'k' }])

console.log('modelPattern: ok')
