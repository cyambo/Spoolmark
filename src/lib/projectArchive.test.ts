import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
  bytesToDataUrl,
  dataUrlToBytes,
  isProjectFileName,
  isZip,
  packProject,
  readProjectBytes,
  unpackProject,
} from './projectArchive'
import { FORMAT_VERSION, serializeProject, type SpoolmarkProject } from './projectFile'
import type { Sticker } from '../types'

const stl = new Uint8Array(readFileSync(new URL('../../testdata/fixtures/benchy.stl', import.meta.url)))
const png = new Uint8Array(readFileSync(new URL('../../testdata/fixtures/stickers/red_square.png', import.meta.url)))
const png2 = new Uint8Array(readFileSync(new URL('../../testdata/fixtures/stickers/checker.png', import.meta.url)))
const pngUrl = bytesToDataUrl(png, 'image/png')
const svgUrl = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>')

function sticker(id: string, imageDataUrl: string): Sticker {
  return {
    id,
    name: id,
    imageDataUrl,
    position: [1, 2, 3],
    normal: [0, 0, 1],
    rotation: 0,
    width: 10,
    height: 10,
    mode: 'raise',
    raiseMm: 0.4,
    maxColors: 8,
    wrapDeg: 110,
  }
}

const project: SpoolmarkProject = {
  slicerTarget: 'bambu',
  baseFilamentId: 'w',
  filaments: [
    { id: 'w', name: 'White', color: '#FFFFFF', source: 'manual' },
    { id: 'r', name: 'Red', color: '#CC2222', source: 'manual', td: 1.2 },
  ],
  stickers: [
    sticker('a', pngUrl),
    sticker('b', pngUrl),
    sticker('c', bytesToDataUrl(png2, 'image/png')),
    sticker('d', svgUrl),
  ],
  modelName: 'benchy.stl',
  modelDataUrl: bytesToDataUrl(stl, 'model/stl'),
}

// Data URLs round-trip through bytes, base64 and percent-encoded alike.
{
  const back = dataUrlToBytes(project.modelDataUrl!)
  assert.equal(back.type, 'model/stl')
  assert.deepEqual(back.bytes, stl)
  const svg = dataUrlToBytes(svgUrl)
  assert.equal(svg.type, 'image/svg+xml')
  assert.equal(strFromU8(svg.bytes), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  assert.throws(() => dataUrlToBytes('not a data url'))
}

// Pack: real files beside a small project.json, shared images stored once.
const zip = packProject(project)
{
  assert.ok(isZip(zip))
  const files = unzipSync(zip)
  assert.deepEqual(Object.keys(files).sort(), [
    'images/0.png',
    'images/1.png',
    'images/2.svg',
    'model/benchy.stl',
    'project.json',
  ])
  assert.deepEqual(files['model/benchy.stl'], stl)
  assert.deepEqual(files['images/0.png'], png)
  const json = JSON.parse(strFromU8(files['project.json']!))
  assert.equal(json.format, 'spoolmark')
  assert.equal(json.version, FORMAT_VERSION)
  assert.equal('modelDataUrl' in json, false, 'the model is at modelFile only')
  assert.deepEqual(json.modelFile, { path: 'model/benchy.stl', type: 'model/stl' })
  assert.equal(json.stickers[0].imageDataUrl, undefined)
  assert.equal(json.stickers[1].imageFile.path, 'images/0.png')
  assert.ok(!strFromU8(files['project.json']!).includes('base64'))
  // Smaller than the JSON form, which holds everything as base64.
  const jsonSize = serializeProject(project).length
  assert.ok(zip.length < jsonSize * 0.75, `zip ${zip.length} vs json ${jsonSize}`)
}

// Unpack gives back the same project.
{
  const back = unpackProject(zip)
  assert.equal(back.modelDataUrl, project.modelDataUrl)
  assert.equal(back.modelName, 'benchy.stl')
  assert.equal(back.slicerTarget, 'bambu')
  assert.equal(back.filaments[1]!.td, 1.2)
  // Images come back byte for byte (a percent-encoded SVG comes back as base64).
  for (const [i, s] of back.stickers.entries()) {
    assert.deepEqual(dataUrlToBytes(s.imageDataUrl), dataUrlToBytes(project.stickers[i]!.imageDataUrl))
  }
  assert.deepEqual(back.stickers[2]!.position, [1, 2, 3])
  assert.equal('imageFile' in back.stickers[0]!, false)
  assert.equal('format' in back, false)
  assert.equal('modelFile' in back, false)
}

// readProjectBytes opens the zip and refuses old plain-JSON .spoolmark.json files.
{
  assert.equal(readProjectBytes(zip).stickers.length, 4)
  assert.throws(() => readProjectBytes(strToU8(serializeProject(project))), /Not a Spoolmark project/)
  assert.equal(isProjectFileName('box.spoolmark'), true)
  assert.equal(isProjectFileName('Box.SPOOLMARK'), true)
  assert.equal(isProjectFileName('box.spoolmark.json'), false)
  assert.equal(isProjectFileName('my-filaments.json'), false)
}

// No model: no model/ entry, modelDataUrl stays null.
{
  const files = unzipSync(packProject({ ...project, modelDataUrl: null, stickers: [] }))
  assert.deepEqual(Object.keys(files), ['project.json'])
  assert.equal(unpackProject(packProject({ ...project, modelDataUrl: null })).modelDataUrl, null)
}

// Model names can't escape the model/ folder.
{
  const files = unzipSync(packProject({ ...project, modelName: '../../evil/x.stl', stickers: [] }))
  assert.ok('model/x.stl' in files)
}

// A missing image drops that sticker; the rest open.
{
  const files = unzipSync(zip)
  delete files['images/1.png']
  const back = unpackProject(zipSync(files))
  assert.deepEqual(
    back.stickers.map((s) => s.id),
    ['a', 'b', 'd'],
  )
}

// Damaged or foreign zips give a clear error.
assert.throws(() => unpackProject(zip.slice(0, 40)), /damaged/)
assert.throws(() => unpackProject(zipSync({ 'other.txt': strToU8('hi') })), /no project.json/)
assert.throws(() => unpackProject(zipSync({ 'project.json': strToU8('{bad') })), /Invalid project/)
assert.throws(
  () => readProjectBytes(zipSync({ 'project.json': strToU8('{"format":"spoolmark","version":"99.0"}') })),
  /needs a newer version of Spoolmark/,
)

console.log('projectArchive tests passed')
