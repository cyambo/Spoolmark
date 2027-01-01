import assert from 'node:assert'
import { readdirSync, readFileSync } from 'node:fs'
import { icons } from '@phosphor-icons/core'
import { defaultIconColor, gridStep, iconSvg, searchIcons } from './phosphorIcons'

const sample = [
  { name: 'heart', tags: ['*new*', 'love', 'like'] },
  { name: 'heart-break', tags: ['love', 'sad'] },
  { name: 'house', tags: ['home', 'building'] },
]
const names = (q: string) => searchIcons(sample, q).map((i) => i.name)
assert.deepEqual(names(''), ['heart', 'heart-break', 'house'])
assert.deepEqual(names('HOME'), ['house'])
assert.deepEqual(names('love sad'), ['heart-break'])
assert.deepEqual(names('heart-break'), ['heart-break'])
assert.deepEqual(names('new'), [])

const svg = '<svg viewBox="0 0 256 256" fill="currentColor"><path d="M0,0"/></svg>'
assert.equal(
  iconSvg(svg, '#ff0000', { x: 24, y: 32, width: 208, height: 192 }),
  '<svg viewBox="24 32 208 192" fill="#ff0000"><path d="M0,0"/></svg>',
)
// No measurement (an icon not laid out) keeps the whole canvas.
assert.match(iconSvg(svg, '#000000', { x: 0, y: 0, width: 0, height: 0 }), /viewBox="0 0 256 256"/)

assert.equal(defaultIconColor([{ color: '#FFFFFF' }, { color: '#cc0000' }], '#ffffff'), '#cc0000')
assert.equal(defaultIconColor([], '#ffffff'), '#000000')

// The picker pairs each catalog entry with a file and recolors it: every
// filled file must be recolorable, and most of the catalog must have one.
const dir = new URL('../../node_modules/@phosphor-icons/core/assets/fill/', import.meta.url)
const files = new Set(readdirSync(dir))
for (const file of files) {
  assert.match(readFileSync(new URL(file, dir), 'utf8'), /fill="currentColor"/, file)
}
assert.ok(icons.filter((i) => files.has(`${i.name}-fill.svg`)).length > 1400)

// A 4-wide grid of 10: rows 0-3, 4-7, 8-9.
assert.equal(gridStep(0, 'ArrowLeft', 4, 10), 0)
assert.equal(gridStep(3, 'ArrowRight', 4, 10), 4)
assert.equal(gridStep(9, 'ArrowRight', 4, 10), 9)
assert.equal(gridStep(2, 'ArrowUp', 4, 10), 2)
assert.equal(gridStep(6, 'ArrowUp', 4, 10), 2)
assert.equal(gridStep(1, 'ArrowDown', 4, 10), 5)
assert.equal(gridStep(7, 'ArrowDown', 4, 10), 9)
assert.equal(gridStep(8, 'ArrowDown', 4, 10), 8)
assert.equal(gridStep(1, 'Enter', 4, 10), null)

console.log('phosphorIcons.test.ts: all passed')
