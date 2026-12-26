import assert from 'node:assert/strict'
import type { Filament } from '../types'
import { colorBins, scoreFilaments, suggestCandidates, suggestFilaments } from './suggestFilaments'

const spool = (name: string, color: string, material?: string): Filament => ({
  id: name,
  name,
  color,
  td: 0.5,
  source: 'manual',
  ...(material ? { material } : {}),
})

const white = spool('White', '#FFFFFF')
const library = [
  spool('Black', '#000000'),
  spool('Red', '#D01020'),
  spool('Green', '#10A030'),
  spool('Blue', '#1040C0'),
  spool('Brown', '#705030'),
]

/** An image of solid color runs. */
const image = (...runs: [string, number][]) =>
  runs.flatMap(([hex, n]) => {
    const v = parseInt(hex.slice(1), 16)
    return Array.from({ length: n }, () => [v >> 16, (v >> 8) & 255, v & 255, 255]).flat()
  })

const suggest = (rgba: number[], count: number, candidates = library) =>
  suggestFilaments({
    bins: colorBins([{ rgba, thicknessMm: 0.4 }], white.color),
    keep: [white],
    candidates,
    objectFilament: white,
    count,
  })

const names = (r: Awaited<ReturnType<typeof suggest>>) => r!.picked.map((f) => f.name).sort()

// Picks the colors the image has, small accents included.
assert.deepEqual(names(await suggest(image(['#1040C0', 900], ['#D01020', 20]), 3)), ['Blue', 'Red'])

// A slot that adds nothing stays empty.
assert.deepEqual(names(await suggest(image(['#000000', 100]), 4)), ['Black'])

// A large library goes through the greedy search and still finds them.
const many = [
  ...Array.from({ length: 40 }, (_, i) =>
    spool(`Gray ${i}`, `#${(60 + i * 4).toString(16).padStart(2, '0').repeat(3)}`),
  ),
  ...library,
]
const big = names(await suggest(image(['#10A030', 100], ['#1040C0', 100], ['#D01020', 100]), 4, many))
assert.deepEqual(big, ['Blue', 'Green', 'Red'])

// A better set scores lower; transparent pixels don't count.
const bins = colorBins([{ rgba: [...image(['#D01020', 10]), 0, 255, 0, 0], thicknessMm: 0.4 }], white.color)
assert.ok(
  scoreFilaments(bins, [white, library[1]!], white) < scoreFilaments(bins, [white, library[0]!], white),
)
assert.deepEqual(colorBins([{ rgba: [0, 0, 0, 0], thicknessMm: 0.4 }], white.color), [])

// Candidates: loaded and saved spools, each once, without the kept ones and,
// when asked, other materials.
const mixed = [spool('White', '#FFFFFF'), spool('PETG Red', '#D01020', 'PETG'), library[0]!]
const offered = (loaded: Filament[], material?: string) =>
  suggestCandidates(mixed, loaded, [white], material).map((f) => f.name)
assert.deepEqual(offered([], ''), ['Black'])
assert.deepEqual(offered([]), ['PETG Red', 'Black'])
assert.deepEqual(offered([white, library[0]!, library[1]!], ''), ['Black', 'Red'])

console.log('suggestFilaments tests passed')
