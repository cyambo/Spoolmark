/**
 * Ids in a project file that name no filament in it: the reader keeps them
 * (docs/project-format-samples/missing-filament), and the app ignores them.
 * The object filament falls back to the first filament, a sticker's solid
 * filament falls back to the automatic match, and a pin to or from a missing
 * filament does nothing.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildFilamentMixPalette } from './color.js'
import { applyColorPins, solidFilamentMix } from './colorPins.js'
import { resolveObjectFilament } from './objectFilament.js'
import { parseProjectValue } from './projectFile.js'

const sample = JSON.parse(readFileSync('docs/project-format-samples/missing-filament/project.json', 'utf8'))
// The reader wants the image inline; its content doesn't matter here.
sample.stickers = sample.stickers.map(({ imageFile: _file, ...s }: Record<string, unknown>) => ({
  ...s,
  imageDataUrl: 'data:image/png;base64,AA==',
}))
const project = parseProjectValue(sample)
const { filaments } = project
const [solidSticker, pinSticker] = project.stickers

assert.equal(project.baseFilamentId, 'gone', 'the id is kept as written')
assert.equal(solidSticker!.solidFilamentId, 'gone')
assert.ok(pinSticker!.colorPins, 'pins are kept as written')

// Object filament: the first one.
assert.equal(resolveObjectFilament(filaments, project.baseFilamentId)?.id, 'white')
assert.equal(resolveObjectFilament(filaments, null)?.id, 'white')
assert.equal(resolveObjectFilament(filaments, 'black')?.id, 'black')
assert.equal(resolveObjectFilament([], 'gone'), null)

// Solid filament: no mix, so the automatic match runs.
const palette = buildFilamentMixPalette(filaments, 64)
assert.equal(solidFilamentMix(solidSticker!, palette, filaments), null)

// Pins: each cell keeps the color the match chose.
const chosen = palette.filter((m) => m.isPure)
assert.ok(chosen.length >= 2)
const { mixes, target } = applyColorPins(chosen, palette, pinSticker!.colorPins, filaments)
assert.equal(mixes.length, chosen.length, 'a pin to a missing filament adds no mix')
assert.deepEqual([...target], chosen.map((_, i) => i), 'a pin from or to a missing filament moves no cells')

console.log('missingFilaments tests passed')
