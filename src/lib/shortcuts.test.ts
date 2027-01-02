import assert from 'node:assert/strict'
import { isMacPlatform, matchMenuKey, menuKeyLabel, shortcutLabel, type KeyPress } from './shortcuts'

assert.equal(isMacPlatform('MacIntel'), true)
assert.equal(isMacPlatform('iPad'), true)
assert.equal(isMacPlatform('Win32'), false)
assert.equal(isMacPlatform('Linux x86_64'), false)

// Mac: ⌘ and ⇧, and Redo as ⇧⌘Z (⌘Y opens History in Chrome on a Mac).
for (const mac of [true, false]) {
  assert.equal(shortcutLabel('leftSidebar', mac), '1')
  assert.equal(shortcutLabel('rightSidebar', mac), '2')
}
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

// Menu commands, written each platform's way.
assert.equal(shortcutLabel('saveProject', true), '⌘S')
assert.equal(shortcutLabel('shareLink', false), 'Y')
assert.equal(shortcutLabel('saveProject', false), 'Ctrl+S')
assert.equal(shortcutLabel('saveProjectAs', true), '⇧⌘S')
assert.equal(shortcutLabel('saveProjectAs', false), 'Ctrl+Shift+S')
assert.equal(shortcutLabel('openRecent', true), '⇧⌘L')
assert.equal(shortcutLabel('openRecent', false), 'Ctrl+Shift+L')
assert.equal(shortcutLabel('openModel', true), '⇧⌘O')
assert.equal(shortcutLabel('openModel', false), 'Ctrl+Shift+O')
assert.equal(shortcutLabel('newProject', true), '⌥N')
assert.equal(shortcutLabel('newProject', false), 'Alt+N')
assert.equal(shortcutLabel('newProject', true, true), '⌘N', 'the desktop app may take ⌘N')
assert.equal(menuKeyLabel('file', true), '⌥F')
assert.equal(menuKeyLabel('filaments', false), 'Alt+L')

const press = (key: string, code: string, mods: Partial<KeyPress> = {}): KeyPress => ({
  key,
  code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
})

// ⌘ on a Mac and Ctrl elsewhere, never the other one.
assert.deepEqual(matchMenuKey(press('s', 'KeyS', { metaKey: true }), true, false), { command: 'saveProject' })
assert.deepEqual(matchMenuKey(press('s', 'KeyS', { ctrlKey: true }), false, false), { command: 'saveProject' })
assert.deepEqual(matchMenuKey(press('S', 'KeyS', { ctrlKey: true, shiftKey: true }), false, false), { command: 'saveProjectAs' })
assert.equal(matchMenuKey(press('s', 'KeyS', { ctrlKey: true }), true, false), null)
assert.equal(matchMenuKey(press('s', 'KeyS', { metaKey: true }), false, false), null)
assert.deepEqual(matchMenuKey(press('O', 'KeyO', { ctrlKey: true, shiftKey: true }), false, false), {
  command: 'openModel',
})
// ⌥F types ƒ on a Mac; ⌥E and ⌥N are dead keys.
assert.deepEqual(matchMenuKey(press('ƒ', 'KeyF', { altKey: true }), true, false), { menu: 'file' })
assert.deepEqual(matchMenuKey(press('Dead', 'KeyE', { altKey: true }), true, false), { menu: 'edit' })
assert.deepEqual(matchMenuKey(press('Dead', 'KeyN', { altKey: true }), true, false), { command: 'newProject' })
assert.deepEqual(matchMenuKey(press('h', 'KeyH', { altKey: true }), false, false), { menu: 'help' })
// The desktop app's own menu bar opens itself.
assert.equal(matchMenuKey(press('f', 'KeyF', { altKey: true }), false, true), null)
assert.deepEqual(matchMenuKey(press('n', 'KeyN', { ctrlKey: true }), false, true), { command: 'newProject' })
// AltGr, the numpad and the sticker keys are left alone.
assert.equal(matchMenuKey(press('e', 'KeyE', { ctrlKey: true, altKey: true }), false, false), null)
assert.equal(matchMenuKey(press('0', 'Numpad0'), false, false), null)
assert.equal(matchMenuKey(press('h', 'KeyH'), false, false), null)
assert.deepEqual(matchMenuKey(press('i', 'KeyI'), false, false), { command: 'addImage' })
assert.deepEqual(matchMenuKey(press('n', 'KeyN'), false, false), { command: 'addIcon' })

// Stack order, grouping and the newer windows.
assert.equal(shortcutLabel('moveUp', true), '⌘]')
assert.equal(shortcutLabel('moveDown', false), 'Ctrl+[')
assert.equal(shortcutLabel('ungroup', false), 'Ctrl+Shift+G')
assert.equal(shortcutLabel('deselect', false), 'Esc')
assert.deepEqual(matchMenuKey(press(']', 'BracketRight', { ctrlKey: true }), false, false), { command: 'moveUp' })
assert.equal(matchMenuKey(press(']', 'BracketRight'), false, false), null, 'a bare ] resizes the sticker')
assert.deepEqual(matchMenuKey(press('G', 'KeyG', { metaKey: true, shiftKey: true }), true, false), {
  command: 'ungroup',
})
for (const [key, command] of [['f', 'filamentColors'], ['a', 'addFilament'], ['m', 'myFilaments'], ['b', 'reportBug'], ['s', 'printerSettings'], ['o', 'stickerColor'], ['e', 'stickerSettings'], ['q', 'addQr'], ['x', 'addPattern'], ['d', 'paintArea'], ['k', 'paintModel']]) {
  assert.deepEqual(matchMenuKey(press(key!, `Key${key!.toUpperCase()}`), false, false), { command })
}

// Selection and alignment: Shift and a letter, which leaves the bare sticker keys alone.
assert.equal(shortcutLabel('selectAll', false), 'Ctrl+A')
assert.equal(shortcutLabel('alignLeft', true), '⇧L')
assert.equal(shortcutLabel('spreadDown', false), 'Shift+V')
for (const [key, command] of [['i', 'selectCopies'], ['l', 'alignLeft'], ['c', 'alignCenter'], ['r', 'alignRight'], ['t', 'alignTop'], ['m', 'alignMiddle'], ['b', 'alignBottom'], ['h', 'spreadAcross'], ['v', 'spreadDown']]) {
  const upper = key!.toUpperCase()
  assert.deepEqual(matchMenuKey(press(upper, `Key${upper}`, { shiftKey: true }), false, false), { command })
}

console.log('shortcuts: ok')
