/** Which image colors are reported as out of reach of the filaments. */
import assert from 'node:assert/strict'
import type { Filament } from '../types'
import { farColors } from './farColors'
import { starterFilaments } from './starterFilaments'

const filaments = starterFilaments()
const white = filaments[0]!

/** Vertical stripes of equal width, one per color (RGBA). */
function stripes(...colors: [number, number, number, number][]) {
  const width = colors.length * 16
  const height = 16
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) data.set(colors[Math.floor((i % width) / 16)]!, i * 4)
  return { width, height, data }
}

const check = (image: ReturnType<typeof stripes>, list: Filament[] = filaments) =>
  farColors({
    image,
    filaments: list,
    objectFilament: white,
    thicknessMm: 0.4,
    widthMm: 20,
    heightMm: 10,
    cellMm: 0.4,
    smoothing: 0,
  })

const BLACK: [number, number, number, number] = [26, 26, 26, 255]
const YELLOW: [number, number, number, number] = [240, 200, 40, 255]
const BLUE: [number, number, number, number] = [30, 90, 220, 255]

// White, black and red make no yellow or blue.
const yellow = check(stripes(BLACK, YELLOW))!
assert.deepEqual(yellow.colors.map((c) => c.name), ['yellow'])
assert.ok(Math.abs(yellow.share - 0.5) < 0.06, String(yellow.share))
assert.deepEqual(check(stripes(YELLOW, BLUE))!.colors.map((c) => c.name).sort(), ['blue', 'yellow'])

// What the filaments do have is fine, and so is a clear image.
assert.equal(check(stripes(BLACK, [242, 242, 240, 255])), null)
assert.equal(check(stripes([240, 200, 40, 0])), null)

// A yellow spool answers it.
const withYellow = [...filaments, { ...white, id: 'y', name: 'Yellow', color: '#F0C828' }]
assert.equal(check(stripes(BLACK, YELLOW), withYellow), null)

console.log('farColors: ok')
