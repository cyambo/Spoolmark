import assert from 'node:assert/strict'
import { gizmoTop } from './gizmoPlacement'

const corner = { left: 800, right: 908, top: 14, bottom: 122 }
const menus = { left: 14, right: 434, top: 20, bottom: 53 }

// Nothing reaches the corner.
assert.equal(gizmoTop(corner, []), 14)
assert.equal(gizmoTop(corner, [menus, { left: 14, right: 790, top: 58, bottom: 96 }]), 14)
// A bar that reaches into it: below the bar, not below the menus beside it.
assert.equal(gizmoTop(corner, [menus, { left: 14, right: 862, top: 58, bottom: 96 }]), 102)
// Menus and bar both in the way, in either order.
const wide = { ...menus, right: 830 }
const bar = { left: 14, right: 830, top: 58, bottom: 96 }
assert.equal(gizmoTop(corner, [bar, wide]), 102)

console.log('gizmoPlacement ok')
