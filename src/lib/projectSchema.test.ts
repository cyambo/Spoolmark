/**
 * The project format's JSON Schema (docs/project-format.schema.json) and its
 * sample files (docs/project-format-samples/), checked against each other and
 * against the reader and writer in projectFile.ts / projectArchive.ts.
 *
 * Each sample folder holds a project.json and the files it points at, and an
 * expected.json saying whether the project.json passes the schema and what
 * Spoolmark makes of it: the project.json it writes back after opening the
 * zipped folder (defaults filled in, values clamped, unusable entries
 * dropped), or that it refuses the file. When a change to the reader is
 * intended, check the differences make sense, then rewrite them with
 * `UPDATE_SNAPSHOT=1 npx tsx src/lib/projectSchema.test.ts`.
 */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strFromU8, unzipSync, zipSync } from 'fflate'
import Ajv2020Module from 'ajv/dist/2020.js'
import { packProject, readProjectBytes } from './projectArchive'
import { projectToJson, type SpoolmarkProject } from './projectFile'
import {
  CELL_MM_MAX,
  CELL_MM_MIN,
  INSET_MM_MAX,
  INSET_MM_MIN,
  MAX_MIX_COLORS,
  WRAP_DEG_MAX,
  WRAP_DEG_MIN,
} from './limits'
import { MAX_THICKNESS_MM, MIN_THICKNESS_MM } from './stickerFrame'
import { MAX_CHAMFER_MM } from './stickerProjection'
import { RELIEF_MIN_BASE_MM } from './stickerRelief'
import { MAX_SMOOTHING, MAX_SPECK_MM2 } from './cellColors'
import { MAX_LAYER_HEIGHT_MM, MIN_LAYER_HEIGHT_MM } from './mixLayers'
import { MODEL_SCALE_MAX, MODEL_SCALE_MIN } from './modelScale'
import { ADJUST_FIELDS, ADJUST_MAX } from './imageAdjust'
import type { Sticker } from '../types'

const docs = fileURLToPath(new URL('../../docs/', import.meta.url))
const samplesDir = join(docs, 'project-format-samples')
const update = process.env.UPDATE_SNAPSHOT === '1'

type Json = Record<string, unknown>
const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Json
const schema = readJson(join(docs, 'project-format.schema.json'))

// ajv is CommonJS: under tsx its class may arrive as the module or as its default.
const Ajv2020 = ((Ajv2020Module as unknown as { default?: unknown }).default ??
  Ajv2020Module) as typeof Ajv2020Module
const ajv = new Ajv2020({ allErrors: true, strict: true })
const validate = ajv.compile(schema)
const errorsOf = () => (validate.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message}`)

// The schema's ranges are the reader's clamps (limits.ts and friends).
{
  const defs = schema.$defs as Record<string, Json>
  const sticker = (defs.sticker.properties ?? {}) as Record<string, Json>
  const top = schema.properties as Record<string, Json>
  const range = (p: Json) => [p.minimum, p.maximum]
  assert.deepEqual(range(sticker.wrapDeg), [WRAP_DEG_MIN, WRAP_DEG_MAX])
  assert.deepEqual(range(sticker.raiseMm), [MIN_THICKNESS_MM, MAX_THICKNESS_MM])
  assert.deepEqual(range(sticker.insetMm), [INSET_MM_MIN, INSET_MM_MAX])
  assert.deepEqual(range(sticker.chamferMm), [0, MAX_CHAMFER_MM])
  assert.deepEqual(range(sticker.maxColors), [1, MAX_MIX_COLORS])
  assert.deepEqual(range(sticker.cellMm), [CELL_MM_MIN, CELL_MM_MAX])
  assert.deepEqual(range(sticker.smoothing), [0, MAX_SMOOTHING])
  assert.deepEqual(range(sticker.speckMm2), [0, MAX_SPECK_MM2])
  assert.deepEqual(range(top.modelScale), [MODEL_SCALE_MIN, MODEL_SCALE_MAX])
  assert.deepEqual(range(top.layerHeightMm), [MIN_LAYER_HEIGHT_MM, MAX_LAYER_HEIGHT_MM])
  const adjust = (defs.adjust.properties ?? {}) as Record<string, Json>
  assert.deepEqual(Object.keys(adjust), ADJUST_FIELDS.map((f) => f.key), 'every slider, in the dialog order')
  for (const f of ADJUST_FIELDS) assert.deepEqual(range(adjust[f.key]!), [f.min, ADJUST_MAX], f.key)

  // The field lists (which close a 1.0 or 1.1 file to other fields) name
  // exactly the fields the schema describes.
  const names = (def: Json) => [...((def.propertyNames as Json).enum as string[])].sort()
  const keys = (o: unknown) => Object.keys(o as Json).sort()
  // 1.7 added `colorHeights`, on stickers only.
  const sticker16 = (o: Json) => keys(o).filter((k) => k !== 'colorHeights')
  assert.deepEqual(names(defs.stickerFields1_7), keys(defs.sticker.properties))
  assert.deepEqual(names(defs.projectFields1_7), keys(schema.properties))
  // 1.6 added `view`.
  const before16 = keys(schema.properties).filter((k) => k !== 'view')
  // 1.5 added `paint`.
  const before15Project = before16.filter((k) => k !== 'paint')
  const before14 = before15Project.filter((k) => k !== 'printSpin')
  const before13 = before14.filter((k) => k !== 'fonts')
  assert.deepEqual(names(defs.projectFields1_1), before13)
  assert.deepEqual(names(defs.filamentFields1_0), keys(defs.filament.properties))
  // 1.2 added `relief`; 1.0 and 1.1 files stay closed to it.
  // 1.5 added QR codes, patterns, painted areas and the text options.
  const before15 = sticker16(defs.sticker.properties as Json).filter((k) => !['qr', 'pattern', 'area'].includes(k))
  assert.deepEqual(names(defs.stickerFields1_5), sticker16(defs.sticker.properties as Json))
  assert.deepEqual(names(defs.stickerFields1_2), before15)
  const nested15 = (defs.stickerFields1_5.properties ?? {}) as Record<string, Json>
  assert.deepEqual(names(nested15.text), keys(defs.text.properties))
  const drawn = defs.sticker.properties as Record<string, Json>
  assert.deepEqual(names(nested15.qr), keys(drawn.qr!.properties))
  assert.deepEqual(names(nested15.pattern), keys(drawn.pattern!.properties))
  assert.deepEqual(names(nested15.area!.items as Json), keys((drawn.area!.items as Json).properties).filter((k) => k !== 'loopEdge'))
  assert.deepEqual(
    names(defs.stickerFields1_1),
    before15.filter((k) => k !== 'relief'),
  )
  assert.deepEqual(names(defs.projectFields1_2), before13)
  // 1.3 added `fonts`.
  assert.deepEqual(names(defs.projectFields1_3), before14)
  // 1.4 added `printSpin`.
  assert.deepEqual(names(defs.projectFields1_4), before15Project)
  const paintItems = (def: Json) => (def.properties as Record<string, Json>).paint!.items as Json
  const paint16 = keys((((schema.properties as Json).paint as Json).items as Json).properties)
  assert.deepEqual(names(paintItems(defs.projectFields1_7)), paint16)
  assert.deepEqual(names(paintItems(defs.projectFields1_6)), paint16.filter((k) => k !== 'pattern'))
  assert.deepEqual(names(defs.projectFields1_6), keys(schema.properties))
  // 1.6 added `view` and loop fills.
  assert.deepEqual(names(paintItems(defs.projectFields1_5)), paint16.filter((k) => k !== 'loopEdge' && k !== 'pattern'))
  assert.deepEqual(names(defs.projectFields1_5), before16)
  const area16 = ((defs.stickerFields1_6.properties ?? {}) as Record<string, Json>).area!.items as Json
  assert.deepEqual(names(defs.stickerFields1_6), sticker16(defs.sticker.properties as Json))
  assert.deepEqual(names(area16), keys((((defs.sticker.properties as Record<string, Json>).area!.items) as Json).properties))
  const font13 = (defs.projectFields1_3.properties as Record<string, Json>).fonts!.items as Json
  assert.deepEqual(names(font13), keys(defs.font.properties))
  const relief = (defs.sticker.properties as Record<string, Json>).relief as Json
  assert.deepEqual(range((relief.properties as Record<string, Json>).baseMm!), [RELIEF_MIN_BASE_MM, MAX_THICKNESS_MM])
  assert.deepEqual(names((defs.stickerFields1_2.properties as Record<string, Json>).relief!), keys(relief.properties))
  assert.deepEqual(((relief.properties as Record<string, Json>).source as Json).enum, ['luminance', 'image'])
  assert.deepEqual(names(defs.fileRefFields1_0), keys(defs.fileRef.properties))
  const nested = (defs.stickerFields1_1.properties ?? {}) as Record<string, Json>
  assert.deepEqual(names(nested.adjust), keys(defs.adjust.properties))
  assert.deepEqual(
    names(nested.text),
    keys(defs.text.properties).filter((k) => !['align', 'letterSpacing', 'outline'].includes(k)),
  )
  assert.deepEqual(names(nested.editor), keys(defs.editor.properties))
}

// What Spoolmark writes passes the schema, with every optional field in use.
{
  const sticker: Sticker = {
    id: 's1',
    name: 'Everything',
    imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    position: [1, 2, 3],
    normal: [0, 0, 1],
    rotation: 0.3,
    width: 10,
    height: 5,
    mode: 'inset',
    raiseMm: 0.4,
    insetMm: 0.6,
    maxColors: 8,
    wrapDeg: 110,
    mapping: 'wrap',
    noWrapBack: true,
    cellMm: 0.2,
    smoothing: 2,
    speckMm2: 0.5,
    adjust: { exposure: -15, brightness: 10, saturation: -20, warmth: 30, fade: 12 },
    relief: { source: 'luminance', invert: true, baseMm: 0.3 },
    levelTop: true,
    chamferMm: 0.4,
    colorPins: { 'a:1.0000': 'b:1.0000' },
    solidFilamentId: 'a',
    hidden: true,
    locked: true,
    groupId: 'g',
    text: { text: 'Hi', color: '#123456', bold: false, fontSource: 'google', fontName: 'Roboto', align: 'right', letterSpacing: 10, outline: { color: '#FFFFFF', width: 5 } },
    qr: { text: 'https://spoolmark.com', level: 'H', color: '#000000', background: '#FFFFFF' },
    pattern: { kind: 'image', tileMm: 5, angle: 30, color: '#000000', background: null, tileDataUrl: 'data:image/png;base64,iVBORw0KGgo=' },
    area: [{ center: [1, 2, 3], radiusMm: 4 }, { center: [1, 2, 3], loopEdge: [[0, 0, 0], [1, 0, 0]] }, { center: [1, 2, 3], radiusMm: 1, erase: true }],
    extensions: { other: { x: 1 } },
  }
  const project: SpoolmarkProject = {
    slicerTarget: 'snapmaker',
    baseFilamentId: 'a',
    filaments: [
      { id: 'a', name: 'A', color: '#abcdef', source: 'filamentcolors', td: 2, tdApprox: true, libraryId: 7, libraryUrl: 'https://filamentcolors.xyz/swatch/7/', material: 'Silk PLA', brand: 'Acme' },
      // A flag without a TD and blank text fields are left out, as the spec says.
      { id: 'b', name: 'B', color: '#000', source: 'td1s', tdApprox: true, material: ' ', brand: '' },
    ],
    stickers: [sticker],
    modelName: 'm.stl',
    modelDataUrl: 'data:model/stl;base64,AAAA',
    printUp: [0, 1, 0],
    printSpin: 45,
    view: { rotation: [0, 0, 0, 1], pan: [1, 0, 0], zoom: 2 },
    modelScale: 1.5,
    layerHeightMm: 0.08,
    mixSublayers: true,
    fonts: [{ name: 'Brand', dataUrl: 'data:font/woff2;base64,d09GMgAB' }],
    extensions: { other: true },
  }
  const zipped = unzipSync(packProject(project))
  const written = JSON.parse(strFromU8(zipped['project.json']!)) as Json
  assert.ok(validate(written), errorsOf().join('\n'))
  const filaments = written.filaments as Json[]
  assert.deepEqual(filaments[1], { id: 'b', name: 'B', color: '#000000', source: 'td1s' })
  // projectToJson itself (the autosave form) carries data URLs, not refs.
  assert.equal(typeof (projectToJson(project).stickers as Json[])[0]!.imageDataUrl, 'string')
}

// The field lists close a 1.0 or 1.1 file; a later minor version may add fields.
{
  const base = { format: 'spoolmark', version: '1.0', filaments: [], stickers: [] }
  assert.ok(validate(base))
  assert.ok(!validate({ ...base, colour: 'red' }), 'unknown field in 1.0')
  assert.ok(!validate({ ...base, version: '1.1', colour: 'red' }), 'unknown field in 1.1')
  // The sliders beyond Brightness, Contrast and Saturation came in 1.1.
  const sticker = (adjust: Json) => ({
    id: 'a',
    name: 'A',
    imageFile: { path: 'images/0.png', type: 'image/png' },
    position: [0, 0, 0],
    normal: [0, 0, 1],
    widthMm: 10,
    heightMm: 10,
    adjust,
  })
  assert.ok(validate({ ...base, stickers: [sticker({ brightness: 10 })] }), errorsOf().join('; '))
  assert.ok(!validate({ ...base, stickers: [sticker({ exposure: 10 })] }), 'Exposure in 1.0')
  assert.ok(validate({ ...base, version: '1.1', stickers: [sticker({ exposure: 10, fade: 20 })] }), errorsOf().join('; '))
  assert.ok(!validate({ ...base, version: '1.1', stickers: [sticker({ fade: -5 })] }), 'Fade below 0')
  assert.ok(!validate({ ...base, version: '1.2', colour: 'red' }), 'unknown field in 1.2')
  // Relief came in 1.2.
  const withRelief = { ...sticker({}), relief: { source: 'luminance', invert: true, baseMm: 0.3 } }
  assert.ok(validate({ ...base, version: '1.2', stickers: [withRelief] }), errorsOf().join('; '))
  assert.ok(!validate({ ...base, version: '1.1', stickers: [withRelief] }), 'relief in 1.1')
  const file = { path: 'images/1.png', type: 'image/png' }
  assert.ok(
    validate({ ...base, version: '1.2', stickers: [{ ...sticker({}), relief: { source: 'image', imageFile: file } }] }),
    errorsOf().join('; '),
  )
  assert.ok(
    !validate({ ...base, version: '1.2', stickers: [{ ...sticker({}), relief: { source: 'image' } }] }),
    'a map source needs its imageFile',
  )
  assert.ok(!validate({ ...base, version: '1.2', stickers: [{ ...withRelief, relief: { source: 'luminance', baseMm: 0 } }] }), 'base under 0.05')
  const fonts = [{ name: 'A', fontFile: { path: 'fonts/0.ttf', type: 'font/ttf' } }]
  assert.ok(validate({ ...base, version: '1.3', fonts }), errorsOf().join('; '))
  assert.ok(!validate({ ...base, version: '1.2', fonts }), 'fonts in 1.2')
  assert.ok(!validate({ ...base, version: '1.3', colour: 'red' }), 'unknown field in 1.3')
  assert.ok(validate({ ...base, version: '1.4', printSpin: 90 }), errorsOf().join('; '))
  assert.ok(!validate({ ...base, version: '1.3', printSpin: 90 }), 'printSpin in 1.3')
  assert.ok(!validate({ ...base, version: '1.4', colour: 'red' }), 'unknown field in 1.4')
  assert.ok(!validate({ ...base, version: '1.5', colour: 'red' }), 'unknown field in 1.5')
  const view = { rotation: [0, 0, 0, 1] }
  assert.ok(validate({ ...base, version: '1.7', view }), errorsOf().join('; '))
  assert.ok(!validate({ ...base, version: '1.5', view }), 'view in 1.5')
  assert.ok(!validate({ ...base, version: '1.7', colour: 'red' }), 'unknown field in 1.7')
  assert.ok(!validate({ ...base, version: '1.6', stickers: [{ id: 'a', colorHeights: { matchMm: 1, byColor: { a: 0 } } }] }), 'colorHeights in 1.6')
  assert.ok(validate({ ...base, version: '1.8', colour: 'red' }), 'a later minor may hold more')
  const loopFill = [{ center: [0, 0, 1], loopEdge: [[0, 0, 1], [1, 0, 1]], erase: true }]
  assert.ok(validate({ ...base, version: '1.7', paint: loopFill }), errorsOf().join('; '))
  assert.ok(!validate({ ...base, version: '1.5', paint: loopFill }), 'loopEdge in 1.5')
  assert.ok(!validate({ ...base, version: '2.0' }), 'major version 2')
  assert.ok(!validate({ ...base, version: '1.01' }), 'not a version')
  assert.ok(validate({ ...base, extensions: { mine: { anything: [1, 2] } } }))
}

/** Every file in a folder, by its path inside it. */
function folderFiles(dir: string, root = dir): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {}
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) Object.assign(out, folderFiles(path, root))
    else out[relative(root, path).split('\\').join('/')] = new Uint8Array(readFileSync(path))
  }
  return out
}

/** Numbers to 9 decimals, so float noise in computed vectors doesn't churn the snapshot. */
function rounded(v: unknown): unknown {
  if (typeof v === 'number') {
    const r = Math.round(v * 1e9) / 1e9
    return Object.is(r, -0) ? 0 : r
  }
  if (Array.isArray(v)) return v.map(rounded)
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rounded(x)]))
  }
  return v
}

/** What Spoolmark makes of a sample folder, zipped as a `.spoolmark` file. */
function openSample(dir: string): Json {
  const files = folderFiles(dir)
  delete files['expected.json']
  const project = JSON.parse(strFromU8(files['project.json']!)) as Json
  const validAgainstSchema = validate(project) === true
  let opened: SpoolmarkProject
  try {
    opened = readProjectBytes(zipSync(files))
  } catch (e) {
    return { validAgainstSchema, opens: false, error: (e as Error).message }
  }
  const written = unzipSync(packProject(opened))
  return {
    validAgainstSchema,
    opens: true,
    entries: Object.keys(written).sort(),
    project: rounded(JSON.parse(strFromU8(written['project.json']!))),
  }
}

const samples = readdirSync(samplesDir).filter((n) => statSync(join(samplesDir, n)).isDirectory())
assert.ok(samples.length >= 10, 'sample folders found')
for (const name of samples) {
  const dir = join(samplesDir, name)
  const expectedPath = join(dir, 'expected.json')
  const actual = openSample(dir)
  if (update || !existsSync(expectedPath)) {
    writeFileSync(expectedPath, JSON.stringify(actual, null, 2) + '\n')
    continue
  }
  assert.deepEqual(actual, readJson(expectedPath), `sample ${name}`)
}

// The samples cover what they say they do.
{
  const expected = (name: string) => readJson(join(samplesDir, name, 'expected.json'))
  const stickersOf = (name: string) => (expected(name).project as Json).stickers as Json[]
  for (const name of ['minimal', 'default-up', 'wrap', 'flush', 'text', 'group', 'extensions', 'missing-image', 'missing-filament']) {
    assert.equal(expected(name).validAgainstSchema, true, `${name} passes the schema`)
  }
  assert.equal(expected('unknown-minor').validAgainstSchema, true)
  assert.equal(expected('unknown-minor').opens, true)
  assert.equal(expected('drawn').validAgainstSchema, true)
  assert.equal((expected('drawn').project as Json & { stickers: Json[] }).stickers.length, 3)
  assert.equal(expected('clamped').validAgainstSchema, false)
  assert.equal(expected('clamped').opens, true)
  assert.equal(expected('newer-major').opens, false)
  assert.deepEqual(stickersOf('minimal')[0]!.up, [0, 1, 0])
  assert.deepEqual(stickersOf('relief')[0]!.relief, { source: 'luminance', invert: true, baseMm: 0.3 })
  assert.deepEqual(stickersOf('relief')[1]!.relief, {
    source: 'image',
    imageFile: { path: 'images/1.png', type: 'image/png' },
  })
  assert.equal(stickersOf('relief')[2]!.relief, undefined)
  assert.deepEqual(stickersOf('missing-image').map((s) => s.id), ['kept'])
  assert.equal((expected('missing-image').project as Json).modelFile, undefined)
  // Ids that name no filament are kept as written; the app ignores them.
  const missing = expected('missing-filament').project as Json
  assert.equal(missing.baseFilamentId, 'gone')
  assert.equal(stickersOf('missing-filament')[0]!.solidFilamentId, 'gone')
  assert.deepEqual(stickersOf('missing-filament')[1]!.colorPins, {
    'white:1.0000': 'gone:1.0000',
    'gone:1.0000': 'black:1.0000',
  })
  assert.deepEqual(stickersOf('clamped').map((s) => s.id), ['big', 'off'])
  assert.equal(stickersOf('group').find((s) => s.id === 'c')!.groupId, undefined)
  assert.equal(stickersOf('clamped')[0]!.text, undefined)
  assert.deepEqual(
    (expected('extensions').project as Json).extensions,
    readJson(join(samplesDir, 'extensions', 'project.json')).extensions,
  )
}

console.log(`projectSchema tests passed (${samples.length} samples)`)
