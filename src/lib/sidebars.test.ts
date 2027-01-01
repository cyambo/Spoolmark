import assert from 'node:assert'
import { sanitizeCollapsedSidebars } from './sidebars.ts'

assert.deepStrictEqual(sanitizeCollapsedSidebars({ left: true, right: false, x: 1 }), { left: true, right: false })
for (const bad of [null, 'left', [], {}, { left: true }, { left: 1, right: 0 }]) {
  assert.strictEqual(sanitizeCollapsedSidebars(bad), null)
}
console.log('sidebars tests passed')
