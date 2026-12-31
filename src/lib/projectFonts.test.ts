import assert from 'node:assert/strict'
import type { Sticker } from '../types'
import { packProject, readProjectBytes } from './projectArchive'
import type { SpoolmarkProject } from './projectFile'
import {
  adoptProjectFont,
  fontBaseName,
  sanitizeProjectFonts,
  withProjectFont,
} from './projectFonts'

const data = 'data:font/ttf;base64,AAEAAAAB'
const other = 'data:font/woff2;base64,d09GMgAB'

assert.equal(fontBaseName('My "Font".ttf'), 'My Font')

const one = withProjectFont([], 'Brand.ttf', data)
assert.equal(one.name, 'Brand')
assert.equal(withProjectFont(one.fonts, 'Copy.ttf', data).fonts, one.fonts, 'same file once')
const two = withProjectFont(one.fonts, 'Brand.woff2', other)
assert.equal(two.name, 'Brand 2')

const text = (fontName: string, fontSource = 'upload') =>
  ({ text: { text: 'a', color: '#000000', bold: true, fontSource, fontName } }) as Sticker
const stickers = [text('Brand (uploaded 3)'), text('Brand (uploaded 1)', 'system'), text('Other')]
assert.deepEqual(
  adoptProjectFont(stickers, 'Brand.ttf', 'Brand').map((s) => s.text!.fontName),
  ['Brand', 'Brand (uploaded 1)', 'Other'],
)
assert.equal(adoptProjectFont(stickers, 'None.ttf', 'None'), stickers)

assert.deepEqual(
  sanitizeProjectFonts([
    { name: 'A', fontDataUrl: data },
    { name: 'A', fontDataUrl: other },
    { name: 'B' },
    { name: 'C";', fontDataUrl: data },
    null,
  ]),
  [{ name: 'A', dataUrl: data }],
)

const project: SpoolmarkProject = {
  slicerTarget: 'orca',
  baseFilamentId: null,
  filaments: [],
  stickers: [],
  modelName: null,
  modelDataUrl: null,
  fonts: two.fonts,
}
const bytes = packProject(project)
assert.deepEqual(readProjectBytes(bytes).fonts, two.fonts, 'fonts survive a save and open')
assert.deepEqual(packProject(readProjectBytes(bytes)), packProject(readProjectBytes(packProject(readProjectBytes(bytes)))))
assert.equal(readProjectBytes(packProject({ ...project, fonts: [] })).fonts, undefined)

console.log('projectFonts tests passed')
