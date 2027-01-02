import assert from 'node:assert/strict'
import { readProjectBytes } from './projectArchive'
import { parseProjectValue } from './projectFile'
import { makeShareLink, shareBase, sharedProjectBytes } from './shareLink'

assert.equal(shareBase(new URL('https://example.org/app/?x#y')), 'https://example.org/app/')
assert.equal(shareBase(new URL('file:///Applications/Spoolmark/index.html')), 'https://spoolmark.com/')

// Random bytes don't compress: a model of them stays its size.
const noise = (n: number) => Buffer.from(Array.from({ length: n }, (_, i) => (i * 2654435761) >>> 24 ^ (Math.random() * 256))).toString('base64')
const project = {
  ...parseProjectValue({ format: 'spoolmark', version: '1.7', filaments: [], stickers: [] }),
  modelName: 'cube.stl',
  modelDataUrl: `data:model/stl;base64,${noise(600)}`,
}

// A small project goes in whole and reads back.
const whole = makeShareLink('https://spoolmark.com/', project)!
assert.equal(whole.modelLeftOut, false)
const read = readProjectBytes(sharedProjectBytes(new URL(whole.url).hash)!)
assert.equal(read.modelName, 'cube.stl')
assert.equal(read.modelDataUrl!.split(',')[1], project.modelDataUrl.split(',')[1])

// Too big with the model: the link leaves it out and keeps its name.
const big = { ...project, modelDataUrl: `data:model/stl;base64,${noise(6000)}` }
const without = makeShareLink('https://spoolmark.com/', big, 2000)!
assert.equal(without.modelLeftOut, true)
assert.ok(without.url.length <= 2000)
assert.equal(readProjectBytes(sharedProjectBytes(new URL(without.url).hash)!).modelDataUrl, null)
assert.equal(makeShareLink('https://spoolmark.com/', big, 50), null)
assert.equal(sharedProjectBytes('#something'), null)

console.log('shareLink: ok')
