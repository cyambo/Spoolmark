import assert from 'node:assert/strict'
import { cellHash } from './cellHash'

// Neighboring and mirrored cubes must not share a key.
const seen = new Set<number>()
const steps = [-65536, -40000, -2, -1, 0, 1, 2, 40000, 65535]
for (const x of steps) {
  for (const y of steps) {
    for (const z of steps) {
      const key = cellHash(x, y, z)
      assert.ok(Number.isSafeInteger(key), `${x},${y},${z}`)
      seen.add(key)
    }
  }
}
assert.equal(seen.size, steps.length ** 3)

console.log('cellHash.test.ts passed')
