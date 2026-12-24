import assert from 'node:assert/strict'
import {
  cellColors,
  cleanHalos,
  cleanLabels,
  mergeSpecks,
  printCheckSpeckMm2,
  selectionSample,
  stickerSmoothing,
  stickerSpeckMm2,
} from './cellColors'
import { matchDistance, oklabToRgb, rgbToOklab } from './color'

type Px = [number, number, number, number]

function image(w: number, h: number, at: (x: number, y: number) => Px) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) data.set(at(x, y), (y * w + x) * 4)
  }
  return { width: w, height: h, data }
}

function cell(out: Uint8ClampedArray, gridW: number, x: number, y: number): Px {
  const o = (y * gridW + x) * 4
  return [out[o]!, out[o + 1]!, out[o + 2]!, out[o + 3]!]
}

function testOklabRoundTrip() {
  for (const c of [
    { r: 0, g: 0, b: 0 },
    { r: 255, g: 255, b: 255 },
    { r: 255, g: 0, b: 0 },
    { r: 12, g: 200, b: 90 },
    { r: 0, g: 0, b: 255 },
    { r: 128, g: 77, b: 200 },
  ]) {
    assert.deepEqual(oklabToRgb(rgbToOklab(c)), c)
  }
  assert.ok(Math.abs(rgbToOklab({ r: 255, g: 255, b: 255 }).L - 100) < 1e-3)
}

function testOklabPrefersCleanBlue() {
  // CIE76 bends blues: a pure blue reads closer to a purple than to a
  // lighter clean blue. OKLab keeps the hue.
  const blue = { r: 0, g: 0, b: 255 }
  const lighter = { r: 40, g: 90, b: 255 }
  const purple = { r: 110, g: 0, b: 220 }
  assert.ok(matchDistance(blue, lighter) < matchDistance(blue, purple))
}

function testSmoothingOffIsCentrePixels() {
  const img = image(40, 40, (x, y) => [x * 6, y * 6, (x + y) * 3, 255])
  const out = cellColors(img, 10, 10, 0)
  for (let gy = 0; gy < 10; gy++) {
    for (let gx = 0; gx < 10; gx++) {
      const x = Math.round(((gx + 0.5) / 10) * 39)
      const y = Math.round(((gy + 0.5) / 10) * 39)
      assert.deepEqual(cell(out, 10, gx, gy), [x * 6, y * 6, (x + y) * 3, 255])
    }
  }
}

function testSmoothingFlattensNoise() {
  // Mid gray with ±40 noise: smoothed, the cells sit much closer together.
  let seed = 7
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
  const img = image(60, 60, () => {
    const v = 128 + Math.round((rand() - 0.5) * 80)
    return [v, v, v, 255]
  })
  const spread = (out: Uint8ClampedArray) => {
    let sum = 0
    let sq = 0
    let n = 0
    for (let i = 0; i < out.length; i += 4) {
      sum += out[i]!
      sq += out[i]! * out[i]!
      n++
    }
    return Math.sqrt(sq / n - (sum / n) ** 2)
  }
  const raw = spread(cellColors(img, 20, 20, 0))
  const smooth = spread(cellColors(img, 20, 20, 2))
  assert.ok(smooth < raw / 3, `noise spread ${raw.toFixed(1)} → ${smooth.toFixed(1)}`)
}

function testSmoothingKeepsThinStrokes() {
  // A one-cell white line across red: smoothing keeps it white.
  const img = image(40, 40, (_x, y) => (y >= 20 && y < 24 ? [245, 245, 245, 255] : [200, 30, 30, 255]))
  for (const level of [1, 2, 4]) {
    const out = cellColors(img, 10, 10, level)
    for (let x = 0; x < 10; x++) {
      const p = cell(out, 10, x, 5)
      assert.ok(p[1] > 220, `level ${level}: stroke cell ${x} stays white: ${p}`)
      const q = cell(out, 10, x, 3)
      assert.ok(q[0] > 180 && q[1] < 60, `level ${level}: red stays red: ${q}`)
    }
  }
}

function testSmoothingSnapsSoftEdge() {
  // One cell over a red | blue edge, its center pixel on the soft
  // (purple) fringe but most of it red. Off, the cell reads purple; smoothed,
  // it takes the color most of it covers.
  const img = image(8, 8, (x) =>
    x === 4 ? [110, 20, 110, 255] : x >= 6 ? [0, 20, 220, 255] : [220, 20, 0, 255],
  )
  assert.deepEqual(cell(cellColors(img, 1, 1, 0), 1, 0, 0), [110, 20, 110, 255])
  const p = cell(cellColors(img, 1, 1, 1), 1, 0, 0)
  assert.ok(p[0] > 210 && p[2] < 10, `edge cell snaps to red: ${p}`)
}

function testSmoothingKeepsShape() {
  // A disc on clear: alpha per cell is the same with and without smoothing.
  const img = image(32, 32, (x, y) => ((x - 16) ** 2 + (y - 16) ** 2 < 100 ? [200, 30, 30, 255] : [0, 0, 0, 0]))
  const raw = cellColors(img, 16, 16, 0)
  const smooth = cellColors(img, 16, 16, 3)
  for (let i = 3; i < raw.length; i += 4) assert.equal(smooth[i], raw[i])
  // …and clear pixels don't darken the edge.
  for (let i = 0; i < smooth.length; i += 4) {
    if (smooth[i + 3]! >= 24) assert.ok(smooth[i]! > 180, `edge cell stays red: ${smooth[i]}`)
  }
}

function testMergeSpecksRemovesSmallIslands() {
  // 8 × 8 of color 0 with a 1-cell speck of 1 and a 2 × 2 patch of 2.
  const w = 8
  const labels = new Int32Array(64)
  labels[2 * w + 2] = 1
  for (const [x, y] of [[5, 5], [6, 5], [5, 6], [6, 6]]) labels[y * w + x] = 2
  const two = mergeSpecks(labels, w, w, 2)
  assert.equal(two[2 * w + 2], 0, 'single cell merged')
  assert.equal(two[5 * w + 5], 2, '2 × 2 kept under 2 cells')
  const five = mergeSpecks(labels, w, w, 5)
  assert.ok([...five].every((l) => l === 0), 'everything joins the background')
  assert.equal(labels[2 * w + 2], 1, 'input untouched')
}

function testMergeSpecksLongestBorderWins() {
  // A speck between a big 1 region (3 shared edges) and a 0 region (1 edge).
  // Row y = 1: 0 0 1 1 1 ; speck at (1,1) touches 0 left, 1 right/up/down.
  const w = 5
  const rows = [
    [0, 1, 1, 1, 1],
    [0, 9, 1, 1, 1],
    [0, 1, 1, 1, 1],
  ]
  const labels = Int32Array.from(rows.flat())
  const out = mergeSpecks(labels, w, 3, 2)
  assert.equal(out[1 * w + 1], 1)
}

function testMergeSpecksLeavesSeparatePieces() {
  // A lone printed cell with only empty cells round it is the sticker's
  // shape (a dot of an i), not a color speck.
  const w = 6
  const labels = new Int32Array(36).fill(-1)
  for (let i = 0; i < 12; i++) labels[i] = 0
  labels[4 * w + 4] = 1
  const out = mergeSpecks(labels, w, 6, 4)
  assert.equal(out[4 * w + 4], 1)
  assert.equal(out[30], -1)
}

function testMergeSpecksKeepsAGrownIsland() {
  // The 2-cell speck joins the 3-cell island next to it: 5 cells, over the
  // limit of 4, so none of them move.
  const row = [0, 0, 0, 0, 0, 1, 1, 1, 2, 2, 3, 3, 3, 3, 3]
  const out = mergeSpecks(row, row.length, 1, 4)
  assert.deepEqual(Array.from(out), [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 3, 3, 3, 3, 3])
}

const RED = rgbToOklab({ r: 210, g: 30, b: 30 })
const WHITE = rgbToOklab({ r: 245, g: 245, b: 245 })
const PINK = rgbToOklab({ r: 228, g: 140, b: 140 })
const BLUE = rgbToOklab({ r: 30, g: 60, b: 200 })

function testHaloBetweenTwoColoursGoes() {
  // Red | pink seam | white: the seam is what a soft red/white edge matches to.
  const colours = [RED, WHITE, PINK]
  const row = [0, 0, 0, 2, 1, 1, 1]
  const labels = Int32Array.from([...row, ...row, ...row])
  const out = cleanHalos(labels, 7, 3, colours)
  for (let y = 0; y < 3; y++) assert.notEqual(out[y * 7 + 3], 2, 'seam cell removed')
  // A 2-cell seam goes too; a 3-cell band is a real stripe and stays.
  const two = Int32Array.from([0, 0, 2, 2, 1, 1])
  assert.ok(![...cleanHalos(two, 6, 1, colours)].includes(2))
  const three = Int32Array.from([0, 0, 2, 2, 2, 1, 1])
  assert.deepEqual([...cleanHalos(three, 7, 1, colours)], [...three])
}

function testThinStrokeOfItsOwnColourStays() {
  // White line on red (same color both sides), and blue between red and
  // white (not on the way from one to the other): both are real strokes.
  const colours = [RED, WHITE, PINK, BLUE]
  const line = Int32Array.from([0, 0, 1, 0, 0])
  assert.deepEqual([...cleanHalos(line, 5, 1, colours)], [...line])
  const outline = Int32Array.from([0, 0, 3, 1, 1])
  assert.deepEqual([...cleanHalos(outline, 5, 1, colours)], [...outline])
}

function testCleanLabelsOffLeavesAll() {
  const labels = Int32Array.from([0, 2, 1, 1])
  assert.deepEqual([...cleanLabels(labels, { gridW: 4, gridH: 1, cellW: 0.4, cellH: 0.4 }, 0, [RED, WHITE, PINK])], [0, 2, 1, 1])
}

function testSelectionSampleKeepsCellColours() {
  // Never blends: every sampled cell is one of the grid's own colors.
  const w = 200
  const cells = new Uint8ClampedArray(w * w * 4)
  for (let i = 0; i < w * w; i++) cells.set(i % 7 === 0 ? [0, 0, 255, 255] : [255, 0, 0, 255], i * 4)
  const sample = selectionSample(cells, w, w)
  assert.equal(sample.length, 64 * 64 * 4)
  for (let i = 0; i < sample.length; i += 4) {
    assert.ok((sample[i] === 255 && sample[i + 2] === 0) || (sample[i] === 0 && sample[i + 2] === 255))
  }
  const small = new Uint8ClampedArray(10 * 10 * 4)
  assert.equal(selectionSample(small, 10, 10), small)
}

function testSettingsClamp() {
  assert.equal(stickerSmoothing({}), 0)
  assert.equal(stickerSmoothing({ smoothing: 9 }), 4)
  assert.equal(stickerSmoothing({ smoothing: Number.NaN }), 0)
  assert.equal(stickerSpeckMm2({}), 0)
  assert.equal(stickerSpeckMm2({ speckMm2: -1 }), 0)
  assert.ok(Math.abs(printCheckSpeckMm2(0.4) - 0.32) < 1e-9)
}

const tests = [
  testOklabRoundTrip,
  testOklabPrefersCleanBlue,
  testSmoothingOffIsCentrePixels,
  testSmoothingFlattensNoise,
  testSmoothingKeepsThinStrokes,
  testSmoothingSnapsSoftEdge,
  testSmoothingKeepsShape,
  testMergeSpecksRemovesSmallIslands,
  testMergeSpecksLongestBorderWins,
  testMergeSpecksLeavesSeparatePieces,
  testMergeSpecksKeepsAGrownIsland,
  testHaloBetweenTwoColoursGoes,
  testThinStrokeOfItsOwnColourStays,
  testCleanLabelsOffLeavesAll,
  testSelectionSampleKeepsCellColours,
  testSettingsClamp,
]
for (const t of tests) {
  t()
  console.log(`ok - ${t.name}`)
}
console.log(`cellColors: all ${tests.length} passed`)
