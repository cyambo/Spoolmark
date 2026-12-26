import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import Ajv2020Module from 'ajv/dist/2020.js'
import {
  LIBRARY_FORMAT,
  filamentLibraryToJson,
  parseFilamentLibrary,
  readFilamentFile,
  serializeFilamentLibrary,
} from './filamentLibrary'
import { filamentToOpenPrintTag } from './openPrintTag'
import { MAX_MY_FILAMENTS } from './myFilaments'
import type { Filament } from '../types'

const docs = new URL('../../docs/', import.meta.url)
const readJson = (name: string) => JSON.parse(readFileSync(new URL(name, docs), 'utf8')) as Record<string, unknown>
// ajv is CommonJS: under tsx its class may arrive as the module or as its default.
const Ajv2020 = ((Ajv2020Module as unknown as { default?: unknown }).default ??
  Ajv2020Module) as typeof Ajv2020Module
const ajv = new Ajv2020({ allErrors: true, strict: true })
ajv.addSchema(readJson('project-format.schema.json'))
const validate = ajv.compile(readJson('filament-library.schema.json'))
const errors = () => (validate.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message}`).join('\n')

const silk: Filament = {
  id: 'a',
  name: 'Silk Gold',
  color: '#d4af37',
  source: 'filamentcolors',
  td: 3.4,
  tdApprox: true,
  libraryId: 42,
  libraryUrl: 'https://filamentcolors.xyz/swatch/42/',
  material: 'Silk PLA',
  brand: 'Eryone',
}
const black: Filament = { id: 'b', name: 'Black', color: '#000000', source: 'td1s', td: 0.4 }

// Export: the format's header and the project format's filament entries, which pass the schema.
{
  const file = filamentLibraryToJson([silk, black])
  assert.equal(file.format, LIBRARY_FORMAT)
  assert.equal(file.version, '1.0')
  assert.ok(validate(file), errors())
  assert.deepEqual((file.filaments as Filament[])[0], { ...silk, color: '#D4AF37' })
  // A round trip through text keeps every field.
  assert.deepEqual(parseFilamentLibrary(JSON.parse(serializeFilamentLibrary([silk, black]))), [
    { ...silk, color: '#D4AF37' },
    black,
  ])
}

// The schema: names are required in a library, 1.0 is closed, later minors may add fields.
{
  const base = { format: LIBRARY_FORMAT, version: '1.0', filaments: [{ name: 'A', color: '#FFF' }] }
  assert.ok(validate(base), errors())
  assert.ok(!validate({ ...base, filaments: [{ color: '#FFF' }] }))
  assert.ok(!validate({ ...base, filaments: [{ name: ' ', color: '#FFF' }] }))
  assert.ok(!validate({ ...base, filaments: [{ name: 'A', color: '#FFF', spoolWeight: 1000 }] }))
  assert.ok(validate({ ...base, version: '1.2', filaments: [{ name: 'A', color: '#FFF', spoolWeight: 1000 }] }))
  assert.ok(!validate({ ...base, version: '2.0' }))
  assert.ok(validate({ ...base, extensions: { other: { a: 1 } } }))
  assert.ok(!validate({ ...base, filaments: [{ name: 'A', color: 'gold' }] }))
}

// Import: unusable entries are dropped, a repeated name is numbered, fields are checked.
{
  const read = parseFilamentLibrary({
    format: LIBRARY_FORMAT,
    version: '1.3',
    filaments: [
      { name: 'Gold', color: 'd4af37', td: -2, tdApprox: true, material: ' ' },
      { name: 'No color' },
      { name: ' gold ', color: '#000' },
      { name: '', color: '#123' },
      { name: 'Red', color: '#F00', newField: 1 },
    ],
    later: true,
  })
  assert.deepEqual(
    read.map((f) => [f.name, f.color, f.td, f.tdApprox, f.material]),
    [
      ['Gold', '#D4AF37', undefined, undefined, undefined],
      ['gold (2)', '#000000', undefined, undefined, undefined],
      ['Red', '#FF0000', undefined, undefined, undefined],
    ],
  )
  const many = Array.from({ length: MAX_MY_FILAMENTS + 5 }, (_, i) => ({ name: `F${i}`, color: '#123456' }))
  assert.equal(parseFilamentLibrary({ format: LIBRARY_FORMAT, version: '1.0', filaments: many }).length, MAX_MY_FILAMENTS)
  assert.throws(() => parseFilamentLibrary({ format: LIBRARY_FORMAT, version: '2.0', filaments: [] }), /newer version/)
  assert.throws(() => parseFilamentLibrary({ format: LIBRARY_FORMAT, version: 'one', filaments: [] }), /Unsupported/)
  assert.throws(() => parseFilamentLibrary({ format: LIBRARY_FORMAT, version: '1.0' }), /no filaments/)
  assert.throws(() => parseFilamentLibrary({ format: 'spoolmark', version: '1.0', filaments: [], stickers: [] }), /Not a Spoolmark filament library/)
  assert.throws(() => parseFilamentLibrary('nope'), /Not a Spoolmark filament library/)
  // Files exported before this format still import.
  const old = { app: 'spoolmark', kind: 'my-filaments', version: 1, filaments: [silk] }
  assert.equal(parseFilamentLibrary(old)[0]!.name, 'Silk Gold')
  assert.equal(parseFilamentLibrary([black])[0]!.name, 'Black')
}

// Import… takes a library or an OpenPrintTag file, told apart by their bytes.
{
  const json = new TextEncoder().encode('\uFEFF  ' + serializeFilamentLibrary([silk, black]))
  const lib = readFilamentFile(json)
  assert.equal(lib.kind, 'library')
  assert.equal(lib.filaments.length, 2)
  const tag = readFilamentFile(filamentToOpenPrintTag(silk))
  assert.equal(tag.kind, 'openprinttag')
  const { id: _id, ...rest } = tag.filaments[0]
  assert.deepEqual(rest, { ...(({ id: _x, ...f }) => f)(silk), color: '#D4AF37' })
  const spec = readFilamentFile(new Uint8Array(readFileSync(new URL('../../testdata/fixtures/openprinttag/spec-test-01.bin', import.meta.url))))
  assert.equal(spec.filaments[0].name, 'PLA Prusa Galaxy Black')
  assert.throws(() => readFilamentFile(new TextEncoder().encode('{ not json')), /damaged/)
  assert.throws(() => readFilamentFile(new TextEncoder().encode('hello')), /Not an OpenPrintTag/)
}

console.log('filamentLibrary tests passed')
