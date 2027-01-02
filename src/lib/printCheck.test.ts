import assert from 'node:assert/strict'
import {
  checkPrintability,
  describePrintCheck,
  printCheckIssues,
  FLAG_GAP,
  FLAG_SPECK,
  FLAG_STEEP_MIX,
  FLAG_THIN,
  FLAG_OK,
  FLAG_THIN_COLOR,
  FLAG_THIN_WALL,
  hasPrintIssues,
  printCheckPixels,
  thinCells,
  printCheckExtent,
} from './printCheck.js'

/** Grid from rows of characters: '.' empty, digits = color region. */
function grid(rows: string[], cell = 0.2) {
  const gridH = rows.length
  const gridW = rows[0]!.length
  const regions = new Int16Array(gridW * gridH)
  rows.forEach((row, y) => {
    for (let x = 0; x < gridW; x++) {
      const ch = row[x]!
      regions[y * gridW + x] = ch === '.' ? -1 : Number(ch)
    }
  })
  return { gridW, gridH, cellW: cell, cellH: cell, regions }
}

// thinCells: a 1-cell line is thin for a 2-cell box; a 2×2 block is not.
{
  const mask = new Uint8Array([
    1, 0, 1, 1,
    1, 0, 1, 1,
    1, 0, 0, 0,
  ])
  const t = thinCells(mask, 4, 3, 2, 2)
  assert.deepEqual([...t], [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0])
  // Box of 1 cell: nothing is ever thin.
  assert.ok(thinCells(mask, 4, 3, 1, 1).every((v) => v === 0))
}

// A one-cell (0.2 mm) stroke on a 0.4 mm nozzle is thin; the 0.4 mm-wide bar is fine.
{
  const g = grid([
    '..........',
    '.0..00....',
    '.0..00....',
    '.0..00....',
    '..........',
  ])
  const check = checkPrintability(g, 0.4, { colors: false })
  assert.equal(check.printedCells, 9)
  assert.equal(check.thinCells, 3)
  assert.equal(check.flags[1 * 10 + 1], FLAG_THIN)
  assert.equal(check.flags[1 * 10 + 4], 0)
  // A 0.2 mm nozzle prints both.
  assert.equal(checkPrintability(g, 0.2, { colors: false }).thinCells, 0)
  // Default 0.4 mm cells and a 0.4 mm nozzle: one cell is one line.
  assert.equal(checkPrintability({ ...g, cellW: 0.4, cellH: 0.4 }, 0.4, { colors: false }).thinCells, 0)
}

// A one-cell slot through a solid block is a gap that closes up. The open
// space round the sticker (and past the grid edge) is not.
{
  const g = grid([
    '000.000',
    '000.000',
    '000.000',
    '000.000',
  ])
  const check = checkPrintability(g, 0.4, { colors: false })
  assert.equal(check.thinCells, 0)
  assert.equal(check.gapCells, 4)
  assert.equal(check.flags[3], FLAG_GAP)
}

// Colors: a one-cell stripe of color 1 across color 0 is a thin color
// area; a lone cell of color 2 is a speck. Single-color stickers have neither.
{
  const g = grid([
    '00000000',
    '00000000',
    '11111111',
    '00000000',
    '00000000',
    '00000200',
    '00000000',
    '00000000',
  ])
  const check = checkPrintability(g, 0.4, { colors: true })
  assert.equal(check.thinCells, 0)
  assert.equal(check.thinColorCells, 8)
  assert.equal(check.flags[2 * 8 + 3], FLAG_THIN_COLOR)
  assert.equal(check.specks, 1)
  assert.equal(check.flags[5 * 8 + 5], FLAG_SPECK)
  assert.ok(hasPrintIssues(check))
  const lines = describePrintCheck(check)
  assert.equal(lines.length, 2)
  assert.match(lines[1]!, /1 color speck smaller/)
  // Each has a short line to show before it is opened.
  const issues = printCheckIssues(check)
  assert.deepEqual(issues.map((i) => i.detail), lines)
  assert.equal(issues[1]!.summary, '1 color speck too small')
  assert.ok(issues.every((i) => i.summary.length <= 45))

  const plain = checkPrintability(grid(['0000', '0000', '0000']), 0.4, { colors: true })
  assert.ok(!hasPrintIssues(plain))
  assert.deepEqual(describePrintCheck(plain), [])
}

// Specks at the default 0.4 mm cell: one cell (0.16 mm²) is a speck under a
// 0.4 mm nozzle (limit 0.32 mm²); two cells are not.
{
  const g = grid(
    [
      '000000',
      '010000',
      '000220',
      '000000',
    ],
    0.4,
  )
  const check = checkPrintability(g, 0.4, { colors: true })
  assert.equal(check.specks, 1)
  assert.equal(check.speckCells, 1)
}

// Check image: flagged cells take their mark color, others fade, empty stays clear.
{
  const g = grid(['0.', '..'])
  const check = checkPrintability(g, 0.4, { colors: false })
  const px = printCheckPixels(check, 2, 2, (i) => (i === 0 ? [0, 0, 0] : null))
  assert.equal(px[3], 255)
  assert.deepEqual([...px.slice(0, 3)], [230, 40, 40], 'a lone 0.2 mm cell is thin')
  assert.equal(px[7], 0)
}

// Flush: cells whose model behind the pocket is under a line are flagged,
// ahead of any other flag; unknown walls (NaN) are left alone.
{
  const g = { ...grid(['0000', '0000', '0000', '0000'], 0.4), wallMm: new Float32Array(16).fill(5) }
  g.wallMm[0] = 0.8 // 0.8 − 0.6 = 0.2 mm left: too thin
  g.wallMm[1] = 1.0 // exactly one 0.4 mm line left: fine
  g.wallMm[2] = NaN
  const check = checkPrintability(g, 0.4, { colors: true, flushDepthMm: 0.6 })
  assert.equal(check.thinWallCells, 1)
  assert.equal(check.flags[0], FLAG_THIN_WALL)
  assert.ok(hasPrintIssues(check))
  assert.match(describePrintCheck(check)[0]!, /cut through/)
  // Without a flush depth the walls are ignored.
  assert.equal(checkPrintability(g, 0.4, { colors: true }).thinWallCells, 0)
}

// Steep-face blends: counted on every printed cell marked, flagged only where
// nothing else is, and described with the fix.
{
  const g = { ...grid(['0000', '0000', '0000', '0000'], 0.4), steepMixed: new Uint8Array(16) }
  g.steepMixed[5] = 1
  g.steepMixed[6] = 1
  const check = checkPrintability(g, 0.4, { colors: true })
  assert.equal(check.steepMixCells, 2)
  assert.equal(check.flags[5], FLAG_STEEP_MIX)
  assert.ok(hasPrintIssues(check))
  assert.ok(describePrintCheck(check).some((l) => /horizontal stripes/.test(l)))
  // Without the map nothing is flagged.
  const plain = checkPrintability(grid(['0000', '0000', '0000', '0000'], 0.4), 0.4, { colors: true })
  assert.equal(plain.steepMixCells, 0)
  assert.ok(!hasPrintIssues(plain))
}

// Shallower than a layer: a sticker under one layer height is flagged for the
// whole sticker (no cells), with the right name for a raise or a flush depth.
{
  const g = grid(['0000', '0000', '0000', '0000'], 0.4)
  const shallow = checkPrintability(g, 0.4, { colors: true, depthMm: 0.1, layerHeightMm: 0.2 })
  assert.deepEqual(shallow.shallow, { depthMm: 0.1, layerHeightMm: 0.2, kind: 'raise' })
  assert.ok(hasPrintIssues(shallow))
  assert.ok(shallow.flags.every((f) => f === FLAG_OK), 'marks no cells')
  assert.match(describePrintCheck(shallow)[0]!, /Thickness \(0\.1 mm\) is less than one layer \(0\.2 mm\)/)
  const flush = checkPrintability(g, 0.4, { colors: true, depthMm: 0.1, layerHeightMm: 0.2, foldKind: 'inset' })
  assert.match(describePrintCheck(flush)[0]!, /^The Flush depth/)
  // One layer exactly, deeper, or no layer height given: nothing to warn about.
  for (const opts of [
    { depthMm: 0.2, layerHeightMm: 0.2 },
    { depthMm: 0.4, layerHeightMm: 0.2 },
    { depthMm: 0.1 },
    { layerHeightMm: 0.2 },
  ]) {
    const ok = checkPrintability(g, 0.4, { colors: true, ...opts })
    assert.equal(ok.shallow, undefined)
    assert.ok(!hasPrintIssues(ok))
  }
  // A sticker with nothing printed has nothing to warn about.
  const empty = checkPrintability(grid(['....', '....'], 0.4), 0.4, { colors: true, depthMm: 0.1, layerHeightMm: 0.2 })
  assert.equal(empty.shallow, undefined)
}

// Corner slivers: at cells finer than a line, the tip of a sharp corner is
// narrower than a line but nothing anyone would miss.
{
  // A diamond on 0.1 mm cells: four tips, on a body far wider than a line.
  const size = 41
  const rows = Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => (Math.abs(x - 20) + Math.abs(y - 20) <= 18 ? '0' : '.')).join(''),
  )
  const diamond = grid(rows, 0.1)
  const quiet = checkPrintability(diamond, 0.4, { colors: false })
  assert.equal(quiet.thinCells, 0)
  assert.equal(quiet.gapCells, 0)
  // Print preview still loses them: that is what the nozzle does.
  assert.ok(checkPrintability(diamond, 0.4, { colors: false, keepSlivers: true }).thinCells > 0)
}

// What still warns at fine cells: a lone dot, a long hairline off a wide block,
// and a pinhole or a hairline slot inside one.
{
  const block = (edit: (cells: string[][]) => void) => {
    const cells = Array.from({ length: 30 }, (_, y) =>
      Array.from({ length: 40 }, (_, x) => (x >= 4 && x < 20 && y >= 4 && y < 26 ? '0' : '.')),
    )
    edit(cells)
    return grid(cells.map((r) => r.join('')), 0.1)
  }
  const of = (edit: (cells: string[][]) => void) => checkPrintability(block(edit), 0.4, { colors: false })
  assert.ok(!hasPrintIssues(of(() => {})))
  assert.equal(of((c) => (c[2]![30] = '0')).thinCells, 1, 'a dot on its own')
  assert.equal(of((c) => { for (let x = 20; x < 32; x++) c[10]![x] = '0' }).thinCells, 12, 'a long hairline')
  assert.equal(of((c) => (c[12]![10] = '.')).gapCells, 1, 'a pinhole')
  assert.equal(of((c) => { for (let y = 8; y < 16; y++) c[y]![10] = '.' }).gapCells, 8, 'a slot')
}

console.log('printCheck.test.ts: ok')

// How much the issues matter, in a line.
{
  const flags = new Uint8Array(200)
  const base = { nozzleMm: 0.4, printedCells: 200, thinCells: 1, gapCells: 0, thinColorCells: 0, specks: 0, speckCells: 0, thinWallCells: 0, flags }
  flags[0] = 1
  assert.match(printCheckExtent(base)!, /^Small/)
  flags.fill(1, 0, 20)
  assert.equal(printCheckExtent(base), 'Affects about 10% of the sticker.')
  assert.equal(printCheckExtent({ ...base, thinWallCells: 3 }), null)
}
console.log('printCheck extent: ok')
