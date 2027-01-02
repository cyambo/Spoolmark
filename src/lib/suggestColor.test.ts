import assert from 'node:assert/strict'
import fs from 'node:fs'
import type { Filament } from '../types'
import { farColors } from './farColors'
import { loadFilamentColorsCatalog } from './filamentColors'
import type { MyFilament } from './myFilaments'
import { suggestForColors } from './suggestColor'

const spool = (id: string, color: string, extra: Partial<Filament> = {}): MyFilament => ({
  id,
  name: id,
  color,
  source: 'manual',
  ...extra,
})

const white = spool('White', '#F4F4F0')
const filaments = [white, spool('Cyan', '#00A3E0'), spool('Magenta', '#D6007E'), spool('Yellow', '#F7D117')]
const black = { hex: '#000000', name: 'black' }
const ask = {
  colors: [black],
  filaments,
  objectFilament: white,
  thicknessMm: 0.6,
  myFilaments: [] as MyFilament[],
  library: [],
}

const snapshot = fs.readFileSync('public/data/filamentcolors-swatches.json', 'utf8')
const library = await loadFilamentColorsCatalog(async () => new Response(snapshot))

// The user's own spool is named when it would do, even with the library there.
{
  const [s] = (await suggestForColors({ ...ask, myFilaments: [spool('Ink', '#000000')], library }))!
  assert.equal(s!.pick?.from, 'mine')
  assert.equal(s!.pick?.filament.name, 'Ink')
  assert.equal(s!.pick?.reaches, true)
}

// With no spool of theirs, the library has one, and adding it clears the warning.
{
  const started = Date.now()
  const red = { hex: '#D21F26', name: 'red' }
  const [s] = (await suggestForColors({ ...ask, colors: [red], library }))!
  assert.ok(Date.now() - started < 15_000, `library search took ${Date.now() - started} ms`)
  assert.equal(s!.pick?.from, 'library')
  assert.equal(s!.pick?.reaches, true)
  const image = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4) }
  for (let o = 0; o < image.data.length; o += 4) image.data.set([0xd2, 0x1f, 0x26, 255], o)
  const far = (loaded: Filament[]) =>
    farColors({
      image,
      filaments: loaded,
      objectFilament: white,
      thicknessMm: 0.6,
      widthMm: 10,
      heightMm: 10,
      cellMm: 0.4,
      smoothing: 0,
    })
  assert.ok(far(filaments), 'red is out of reach without it')
  assert.equal(far([...filaments, s!.pick!.filament]), null)
}

// Spools that can't print with the object filament are left out.
{
  const petg = spool('PETG black', '#101010', { material: 'PETG' })
  const [s] = (await suggestForColors({ ...ask, myFilaments: [petg] }))!
  assert.equal(s!.pick, null)
}

// A spool that hardly helps isn't suggested.
{
  const [s] = (await suggestForColors({ ...ask, myFilaments: [spool('Snow', '#FFFFFF')] }))!
  assert.equal(s!.pick, null)
}

// A canceled search answers nothing.
assert.equal(await suggestForColors({ ...ask, library, isCancelled: () => true }), null)

console.log('suggestColor: ok')
