import assert from 'node:assert/strict'
import type { CropRect } from './imageCrop'
import {
  isSideways,
  isUpright,
  orientCrop,
  orientedSize,
  orientPixels,
  stepOrient,
  turnedAspect,
  UPRIGHT,
  type ImageOrient,
  type OrientStep,
} from './imageOrient'

// A 3 × 2 picture whose pixels are numbered 0…5 in the red channel, row by row:
//   0 1 2
//   3 4 5
const W = 3
const H = 2
const picture = new Uint8ClampedArray(W * H * 4)
for (let i = 0; i < W * H; i++) {
  picture[i * 4] = i
  picture[i * 4 + 3] = 255
}
const grid = (o: ImageOrient) => {
  const r = orientPixels(picture, W, H, o)
  const rows: number[][] = []
  for (let y = 0; y < r.height; y++) {
    rows.push([])
    for (let x = 0; x < r.width; x++) rows[y]!.push(r.data[(y * r.width + x) * 4]!)
  }
  return rows
}

// Each button does to the picture what it says, from upright.
{
  assert.deepEqual(grid(UPRIGHT), [
    [0, 1, 2],
    [3, 4, 5],
  ])
  assert.deepEqual(grid(stepOrient(UPRIGHT, 'right')), [
    [3, 0],
    [4, 1],
    [5, 2],
  ], 'a quarter turn clockwise: the left column becomes the top row')
  assert.deepEqual(grid(stepOrient(UPRIGHT, 'left')), [
    [2, 5],
    [1, 4],
    [0, 3],
  ])
  assert.deepEqual(grid(stepOrient(UPRIGHT, 'flipH')), [
    [2, 1, 0],
    [5, 4, 3],
  ])
  assert.deepEqual(grid(stepOrient(UPRIGHT, 'flipV')), [
    [3, 4, 5],
    [0, 1, 2],
  ])
  assert.equal(orientPixels(picture, W, H, UPRIGHT).data[3], 255, 'alpha is carried')
}

// A flip after a turn mirrors the picture as it shows then, not as it was.
{
  const turned = grid(stepOrient(UPRIGHT, 'right'))
  const mirror = (g: number[][]) => g.map((row) => [...row].reverse())
  const upsideDown = (g: number[][]) => [...g].reverse()
  const steps: OrientStep[] = ['right', 'left', 'flipH', 'flipV']
  // Every chain of up to three steps lands where doing them one by one on the grid does.
  const apply = (g: number[][], s: OrientStep): number[][] => {
    if (s === 'flipH') return mirror(g)
    if (s === 'flipV') return upsideDown(g)
    const h = g.length
    const w = g[0]!.length
    const out: number[][] = []
    for (let y = 0; y < w; y++) {
      out.push([])
      for (let x = 0; x < h; x++) out[y]!.push(s === 'right' ? g[h - 1 - x]![y]! : g[x]![w - 1 - y]!)
    }
    return out
  }
  assert.deepEqual(apply(grid(UPRIGHT), 'right'), turned, 'the reference turn agrees')
  for (const a of steps)
    for (const b of steps)
      for (const c of steps) {
        const o = stepOrient(stepOrient(stepOrient(UPRIGHT, a), b), c)
        assert.deepEqual(grid(o), apply(apply(apply(grid(UPRIGHT), a), b), c), `${a}, ${b}, ${c}`)
      }
}

// Four turns, or two flips the same way, come back upright.
{
  let o = UPRIGHT
  for (let i = 0; i < 4; i++) o = stepOrient(o, 'right')
  assert.ok(isUpright(o))
  assert.ok(isUpright(stepOrient(stepOrient(UPRIGHT, 'flipH'), 'flipH')))
  assert.ok(isUpright(stepOrient(stepOrient(UPRIGHT, 'left'), 'right')))
  // Flip H then flip V is a half turn.
  assert.deepEqual(stepOrient(stepOrient(UPRIGHT, 'flipH'), 'flipV'), { turns: 2, flipped: false })
}

// A quarter turn swaps width and height; a half turn or a flip doesn't.
{
  assert.deepEqual(orientedSize(300, 200, stepOrient(UPRIGHT, 'right')), { width: 200, height: 300 })
  assert.deepEqual(orientedSize(300, 200, { turns: 2, flipped: true }), { width: 300, height: 200 })
  assert.ok(isSideways({ turns: 3, flipped: false }))
  assert.ok(!isSideways({ turns: 2, flipped: true }))
}

// The crop box moves with the picture: it covers the same pixels after each step.
{
  const W2 = 40
  const H2 = 20
  const marked = new Uint8ClampedArray(W2 * H2 * 4)
  const crop: CropRect = { x: 0.1, y: 0.25, w: 0.5, h: 0.5 }
  // Mark the pixels inside the crop.
  for (let y = 0; y < H2; y++)
    for (let x = 0; x < W2; x++) {
      const inside = x >= crop.x * W2 && x < (crop.x + crop.w) * W2 && y >= crop.y * H2 && y < (crop.y + crop.h) * H2
      marked[(y * W2 + x) * 4] = inside ? 255 : 0
    }
  const steps: OrientStep[] = ['right', 'flipH', 'left', 'flipV', 'right']
  let o = UPRIGHT
  let c = crop
  for (const s of steps) {
    o = stepOrient(o, s)
    c = orientCrop(c, s)
    const r = orientPixels(marked, W2, H2, o)
    for (let y = 0; y < r.height; y++)
      for (let x = 0; x < r.width; x++) {
        const inside =
          x + 0.5 > c.x * r.width && x + 0.5 < (c.x + c.w) * r.width && y + 0.5 > c.y * r.height && y + 0.5 < (c.y + c.h) * r.height
        assert.equal(r.data[(y * r.width + x) * 4] === 255, inside, `after ${s}, pixel ${x},${y}`)
      }
  }
}

// A locked crop shape turns with the picture.
{
  assert.equal(turnedAspect('4:3'), '3:4')
  assert.equal(turnedAspect('9:16'), '16:9')
  assert.equal(turnedAspect('square'), 'square')
  assert.equal(turnedAspect('original'), 'original')
  assert.equal(turnedAspect('free'), 'free')
}

console.log('imageOrient tests passed')
