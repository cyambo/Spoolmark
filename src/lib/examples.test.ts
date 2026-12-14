import assert from 'node:assert/strict'
import { exampleAssetUrl, exampleFileName, parseExampleManifest } from './examples'

// Valid entries, with string and object photos.
const list = parseExampleManifest(
  JSON.stringify({
    examples: [
      {
        id: 'a',
        title: ' Benchy ',
        project: 'a/a.spoolmark.json',
        photos: ['a/front.jpg', { src: 'a/side.jpg', caption: 'Side' }, { caption: 'no src' }],
        printer: 'X1C',
      },
      { id: 'b', title: 'No photos', project: 'b.spoolmark.json' },
    ],
  }),
)
assert.equal(list.length, 2)
assert.equal(list[0].title, 'Benchy')
assert.deepEqual(list[0].photos, [{ src: 'a/front.jpg' }, { src: 'a/side.jpg', caption: 'Side' }])
assert.equal(list[0].printer, 'X1C')
assert.equal(list[0].description, undefined)
assert.deepEqual(list[1].photos, [])

// A bare array works too.
assert.equal(parseExampleManifest('[{"id":"x","title":"X","project":"x.json"}]').length, 1)

// Bad JSON, wrong shape and empty lists give no examples.
assert.deepEqual(parseExampleManifest('not json'), [])
assert.deepEqual(parseExampleManifest('{"examples": 3}'), [])
assert.deepEqual(parseExampleManifest('null'), [])
assert.deepEqual(parseExampleManifest('{"examples": []}'), [])

// Missing fields, duplicate ids and paths that leave the folder are dropped.
const filtered = parseExampleManifest(
  JSON.stringify([
    { id: 'ok', title: 'OK', project: 'ok.json', photos: ['../secret.jpg', 'https://x.test/a.jpg', '/abs.jpg', 'fine.jpg'] },
    { id: 'ok', title: 'Dup', project: 'dup.json' },
    { title: 'No id', project: 'p.json' },
    { id: 'np', title: 'No project' },
    { id: 'up', title: 'Up', project: 'a/../../b.json' },
    { id: 'js', title: 'JS', project: 'javascript:alert(1)' },
  ]),
)
assert.deepEqual(
  filtered.map((e) => e.id),
  ['ok'],
)
assert.deepEqual(filtered[0].photos, [{ src: 'fine.jpg' }])

// URLs sit under the base path, with each segment encoded.
assert.equal(exampleAssetUrl('a/front photo.jpg'), '/examples/a/front%20photo.jpg')
assert.equal(exampleAssetUrl('a.json', '/app'), '/app/examples/a.json')
assert.equal(exampleAssetUrl('a.json', './'), './examples/a.json')
assert.equal(exampleFileName('a/b/c.spoolmark.json'), 'c.spoolmark.json')

console.log('examples tests passed')
