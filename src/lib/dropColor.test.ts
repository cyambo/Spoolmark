import assert from 'node:assert/strict'
import { clearColor, colorHex, DEFAULT_DROP_TOLERANCE, dropDistance, pickColor, type DropColor } from './dropColor'

/** A picture from rows of letters: G green, R red, g a slightly different green, . transparent. */
const COLORS: Record<string, [number, number, number, number]> = {
  G: [0, 200, 0, 255],
  g: [10, 190, 12, 255],
  R: [220, 20, 20, 255],
  '.': [0, 0, 0, 0],
}
function picture(rows: string[]) {
  const height = rows.length
  const width = rows[0]!.length
  const data = new Uint8ClampedArray(width * height * 4)
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => data.set(COLORS[ch]!, (y * width + x) * 4)),
  )
  return { data, width, height }
}
const alphaRows = (p: { data: Uint8ClampedArray; width: number; height: number }) => {
  const rows: string[] = []
  for (let y = 0; y < p.height; y++) {
    let row = ''
    for (let x = 0; x < p.width; x++) row += p.data[(y * p.width + x) * 4 + 3]! === 0 ? '.' : '#'
    rows.push(row)
  }
  return rows
}
const drop = (over: Partial<DropColor>): DropColor => ({
  color: [0, 200, 0],
  at: { x: 0, y: 0 },
  tolerance: DEFAULT_DROP_TOLERANCE,
  area: 'connected',
  ...over,
})

// Picking reads the pixel under the click, and nothing where it is already clear.
{
  const p = picture(['GR', '.G'])
  assert.deepEqual(pickColor(p.data, p.width, p.height, 0.75, 0.25), [220, 20, 20])
  assert.equal(pickColor(p.data, p.width, p.height, 0.1, 0.9), null)
  assert.deepEqual(pickColor(p.data, p.width, p.height, 1, 1), [0, 200, 0], 'the far edge is the last pixel')
}

// Connected drops the area around the click and keeps the same color cut off by the artwork.
{
  const p = picture([
    'GGGGG',
    'GRRRG',
    'GRGRG',
    'GRRRG',
    'GGGGG',
  ])
  const cleared = clearColor(p.data, p.width, p.height, drop({}))
  assert.equal(cleared, 16)
  assert.deepEqual(alphaRows(p), ['.....', '.###.', '.###.', '.###.', '.....'])
  // Colors are untouched: only alpha changes.
  assert.equal(p.data[1], 200)
}

// Everywhere drops the enclosed pixel too.
{
  const p = picture(['GGG', 'GRG', 'RGR'])
  clearColor(p.data, p.width, p.height, drop({ area: 'everywhere' }))
  assert.deepEqual(alphaRows(p), ['...', '.#.', '#.#'])
}

// Tolerance: a near color drops with some, not at 0; a far one never does at the default.
{
  const p = picture(['Gg', 'gR'])
  clearColor(p.data, p.width, p.height, drop({ tolerance: 0, area: 'everywhere' }))
  assert.deepEqual(alphaRows(p), ['.#', '##'], 'tolerance 0: only the exact color')
  const q = picture(['Gg', 'gR'])
  clearColor(q.data, q.width, q.height, drop({ area: 'everywhere' }))
  assert.deepEqual(alphaRows(q), ['..', '.#'])
  assert.equal(dropDistance(100), 255)
  assert.equal(dropDistance(-5), 0)
  assert.equal(dropDistance(Number.NaN), 0)
}

// Already-clear pixels join areas, so an earlier drop doesn't wall this one off.
{
  const p = picture(['G.G', 'RRR'])
  clearColor(p.data, p.width, p.height, drop({}))
  assert.deepEqual(alphaRows(p), ['...', '###'])
}

// A click on a color that isn't the picked one's neighbor drops only from there.
{
  const p = picture(['GRG'])
  clearColor(p.data, p.width, p.height, drop({ at: { x: 0.9, y: 0.5 } }))
  assert.deepEqual(alphaRows(p), ['##.'])
}

assert.equal(colorHex([0, 200, 15]), '#00c80f')

console.log('dropColor tests passed')
