import assert from 'node:assert/strict'
import { dragAction, isPinch, wheelAction, wheelDelta } from './viewControls'

const w = (o: Partial<Parameters<typeof wheelAction>[0]>) => ({
  deltaX: 0,
  deltaY: 100,
  deltaMode: 0,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...o,
})

// Plain scroll zooms, modifiers each do their own thing (not all the same)
assert.equal(wheelAction(w({}), false), 'zoom')
assert.equal(wheelAction(w({ ctrlKey: true }), false), 'panX')
assert.equal(wheelAction(w({ metaKey: true }), true), 'panX')
assert.equal(wheelAction(w({ shiftKey: true }), false), 'panY')
assert.equal(wheelAction(w({ altKey: true }), false), 'brush')
assert.equal(wheelAction(w({ altKey: true, ctrlKey: true }), false), 'turn')
assert.equal(wheelAction(w({ altKey: true, metaKey: true }), true), 'turn')
assert.equal(wheelAction(w({ altKey: true, shiftKey: true }), false), 'tilt')

// Pinch: Ctrl on a Mac; fractional small steps elsewhere
assert.equal(wheelAction(w({ ctrlKey: true, deltaY: 3 }), true), 'zoom')
assert.ok(isPinch(w({ ctrlKey: true, deltaY: 1.37 }), false))
assert.ok(!isPinch(w({ ctrlKey: true, deltaY: 100 }), false))
assert.ok(!isPinch(w({ ctrlKey: true, deltaY: 1.37, deltaMode: 1 }), false))

// Shift+wheel can arrive as deltaX
assert.equal(wheelDelta(w({ deltaY: 0, deltaX: 40 })), 40)
assert.equal(wheelDelta(w({ deltaY: 3, deltaMode: 1 })), 48)

// Drags
const none = { shiftKey: false, ctrlKey: false, metaKey: false }
assert.equal(dragAction(0, none), 'turn')
assert.equal(dragAction(1, none), 'turn')
assert.equal(dragAction(1, { ...none, shiftKey: true }), 'pan')
assert.equal(dragAction(1, { ...none, ctrlKey: true }), 'zoom')
assert.equal(dragAction(2, none), 'pan')
assert.equal(dragAction(3, none), null)

console.log('viewControls ok')
