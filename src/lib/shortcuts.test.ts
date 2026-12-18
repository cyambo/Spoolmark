import assert from 'node:assert/strict'
import { isMacPlatform, shortcutLabel } from './shortcuts'

assert.equal(isMacPlatform('MacIntel'), true)
assert.equal(isMacPlatform('iPad'), true)
assert.equal(isMacPlatform('Win32'), false)
assert.equal(isMacPlatform('Linux x86_64'), false)

// Mac: ⌘ and ⇧, and Redo as ⇧⌘Z (⌘Y opens History in Chrome on a Mac).
assert.equal(shortcutLabel('undo', true), '⌘Z')
assert.equal(shortcutLabel('redo', true), '⇧⌘Z')
assert.equal(shortcutLabel('duplicate', true), '⌘D')
assert.equal(shortcutLabel('delete', true), '⌫')

// Windows / Linux: Ctrl+, and Redo as Ctrl+Y.
assert.equal(shortcutLabel('undo', false), 'Ctrl+Z')
assert.equal(shortcutLabel('redo', false), 'Ctrl+Y')
assert.equal(shortcutLabel('duplicate', false), 'Ctrl+D')
assert.equal(shortcutLabel('delete', false), 'Del')

// Single keys read the same everywhere.
for (const mac of [true, false]) {
  assert.equal(shortcutLabel('hide', mac), 'H')
  assert.equal(shortcutLabel('lock', mac), 'L')
  assert.equal(shortcutLabel('reposition', mac), 'R')
  assert.equal(shortcutLabel('help', mac), '?')
}

console.log('shortcuts: ok')
