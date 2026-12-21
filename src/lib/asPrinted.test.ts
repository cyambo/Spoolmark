import assert from 'node:assert/strict'
import { asPrintedKey, asPrintedLayer, asPrintedSticker, printedDepthMm } from './asPrinted.js'
import type { Sticker } from '../types.js'

/** A layer from rows of characters: '.' empty, digits = the color (mix index) printed there. */
function layer(rows: string[], cell = 0.2) {
  const gridH = rows.length
  const gridW = rows[0]!.length
  const cells = rows.flatMap((row) => [...row].map((ch) => (ch === '.' ? null : { alpha: 255, mixIndex: Number(ch) })))
  return { field: { gridW, gridH, cellW: cell, cellH: cell }, cells }
}
const mixes = (l: ReturnType<typeof layer>) =>
  Array.from({ length: l.field.gridH }, (_, y) =>
    Array.from({ length: l.field.gridW }, (_, x) => l.cells[y * l.field.gridW + x]?.mixIndex ?? '.').join(''),
  )

// Detail narrower than a 0.4 mm line (2 cells of 0.2 mm) is lost; wider stays.
{
  const out = asPrintedLayer(layer(['..........', '.000....0.', '.000....0.', '.000......', '..........']), 0.4)
  assert.deepEqual(mixes(out as never), ['..........', '.000......', '.000......', '.000......', '..........'])
}

// A gap narrower than a line closes up in the color around it.
{
  const out = asPrintedLayer(layer(['000000', '000000', '000.00', '000000', '000000', '000000']), 0.4)
  assert.ok(mixes(out as never).every((row) => row === '000000'), 'a one-cell hole closes')
}

// A thin stripe of a second color prints in the color beside it; a wide one stays.
{
  const thin = asPrintedLayer(layer(['000000', '000000', '111111', '000000', '000000', '000000']), 0.4)
  assert.ok(mixes(thin as never).every((row) => row === '000000'), 'thin color area takes its neighbors')
  const wide = asPrintedLayer(layer(['000000', '000000', '111111', '111111', '000000', '000000']), 0.4)
  assert.deepEqual(mixes(wide as never), ['000000', '000000', '111111', '111111', '000000', '000000'])
}

// A speck takes the surrounding color.
{
  const rows = Array.from({ length: 12 }, () => '000000000000')
  rows[5] = '000001100000'
  rows[6] = '000001100000'
  const out = asPrintedLayer(layer(rows), 0.4)
  assert.ok(mixes(out as never).every((row) => row === '000000000000'), 'a 2×2-cell speck is lost')
}

// With a fine nozzle nothing changes, and the layer's other fields are kept.
{
  const l = layer(['0.0', '.0.', '0.0'], 0.2)
  const out = asPrintedLayer(l, 0.2)
  assert.deepEqual(mixes(out as never), mixes(l))
  assert.equal(out.field, l.field)
}

// Depth rounds to whole layers; under half a layer is not printed.
{
  assert.equal(printedDepthMm(0.4, 0.2), 0.4)
  assert.equal(Math.round(printedDepthMm(0.3, 0.2) * 1000), 400)
  assert.equal(printedDepthMm(0.09, 0.2), 0)
  const sticker = { mode: 'color', raiseMm: 0.5, insetMm: 0.5 } as unknown as Sticker
  assert.equal(asPrintedSticker(sticker, 0.2)!.raiseMm, 0.6)
  assert.equal(asPrintedSticker({ ...sticker, raiseMm: 0.09 }, 0.2), null)
  const flush = { ...sticker, mode: 'inset', insetMm: 0.3 } as unknown as Sticker
  assert.equal(asPrintedSticker(flush, 0.2)!.insetMm, 0.4)
}

assert.notEqual(asPrintedKey({ nozzleMm: 0.4, layerHeightMm: 0.2 }), asPrintedKey({ nozzleMm: 0.4, layerHeightMm: 0.16 }))
assert.equal(asPrintedKey(null), 'asdesigned')

console.log('asPrinted.test.ts: ok')
