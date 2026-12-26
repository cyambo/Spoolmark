/** Which dropped and pasted files become stickers. */
import assert from 'node:assert/strict'
import { cannotOpenMessage, isStickerImage } from './dropFiles'

assert.ok(isStickerImage({ name: 'a.PNG', type: '' }))
assert.ok(isStickerImage({ name: 'image', type: 'image/webp' }))
assert.ok(isStickerImage({ name: 'logo.svg', type: 'image/svg+xml' }))
assert.ok(!isStickerImage({ name: 'a.gif', type: 'image/gif' }))
assert.ok(!isStickerImage({ name: 'notes.zip', type: 'application/zip' }))
assert.match(cannotOpenMessage('notes.zip'), /notes\.zip/)

console.log('dropFiles: ok')
