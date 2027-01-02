import assert from 'node:assert/strict'
import { qrMatrix, qrModuleMm, qrModuleWarning, qrSide } from './qrSticker'

const matrix = qrMatrix('https://spoolmark.com', 'M')
assert.equal(matrix.length, 25)
assert.ok(matrix.every((row) => row.length === 25))
// The finder square in the top left corner: dark ring, light ring, dark middle.
assert.deepEqual([matrix[0]![0], matrix[1]![1], matrix[3]![3]], [true, false, true])
// More correction needs more squares.
assert.ok(qrMatrix('https://spoolmark.com', 'H').length > matrix.length)
assert.throws(() => qrMatrix('x'.repeat(4000), 'H'), /too long/)

const qr = { text: 'https://spoolmark.com', level: 'M' as const }
assert.equal(qrSide(qr), 33)
assert.equal(qrModuleMm(qr, 33, 40), 1)
assert.equal(qrModuleWarning(qr, 26.4, 26.4, 0.4), null)
assert.match(qrModuleWarning(qr, 20, 20, 0.4)!.detail, /26.4 × 26.4 mm/)

console.log('qrSticker tests passed')
