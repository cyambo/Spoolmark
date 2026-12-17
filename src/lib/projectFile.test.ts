import assert from 'node:assert/strict'
import {
  convertLegacyStickers,
  parseProject,
  sanitizeFilaments,
  serializeProject,
  type SpoolmarkProject,
} from './projectFile.js'

const sample: SpoolmarkProject = {
  version: 2,
  slicerTarget: 'prusa',
  baseFilamentId: 'f1',
  filaments: [
    { id: 'f1', name: 'White', color: '#FFFFFF', source: 'manual' },
    { id: 'f2', name: 'Black', color: '#000000', source: 'manual', td: 0.4 },
  ],
  stickers: [
    {
      id: 's1',
      name: 'Logo',
      imageDataUrl: 'data:image/png;base64,abc',
      position: [1, 2, 3],
      normal: [0, 1, 0],
      rotation: 0.5,
      width: 12,
      height: 10,
      mode: 'raise',
      raiseMm: 0.4,
      shellMm: 0.4,
      maxColors: 8,
      wrapDeg: 100,
    },
  ],
  modelName: 'cube.stl',
  modelDataUrl: null,
}

{
  const json = serializeProject(sample)
  const parsed = parseProject(json)
  assert.equal(parsed.version, 2)
  assert.equal(parsed.legacyNormalized, false)
  assert.equal('colorMode' in parsed, false)
  assert.equal(parsed.slicerTarget, 'prusa')
  assert.equal(parseProject(serializeProject({ ...sample, slicerTarget: 'snapmaker' })).slicerTarget, 'snapmaker')
  assert.equal(parseProject(JSON.stringify({ ...sample, slicerTarget: 'cura' })).slicerTarget, 'orca')
  assert.equal(parsed.stickers.length, 1)
  assert.equal(parsed.stickers[0]!.name, 'Logo')
  assert.equal(parsed.stickers[0]!.wrapDeg, 100)
  assert.equal(parsed.filaments.length, 2)
  assert.equal(parsed.printUp, null, 'no print orientation: the file as it is')
}

// Print orientation is kept, normalized; junk reads as none.
{
  const parsed = parseProject(serializeProject({ ...sample, printUp: [2, 0, 0] }))
  assert.deepEqual(parsed.printUp, [1, 0, 0])
  assert.equal(parseProject(JSON.stringify({ ...sample, printUp: [0, 0, 0] })).printUp, null)
  assert.equal(parseProject(JSON.stringify({ ...sample, printUp: 'up' })).printUp, null)
}

// Model scale is kept; missing, junk or 1 reads as the file's size.
{
  assert.equal(parseProject(serializeProject({ ...sample, modelScale: 2.5 })).modelScale, 2.5)
  assert.equal(parseProject(serializeProject(sample)).modelScale, undefined)
  // Layer settings: kept when set, clamped, absent in older projects.
  const layered = parseProject(serializeProject({ ...sample, layerHeightMm: 0.12, mixSublayers: true }))
  assert.equal(layered.layerHeightMm, 0.12)
  assert.equal(layered.mixSublayers, true)
  assert.equal(parseProject(JSON.stringify({ ...sample, layerHeightMm: 9 })).layerHeightMm, 0.6)
  assert.equal(parseProject(serializeProject(sample)).layerHeightMm, undefined)
  assert.equal(parseProject(JSON.stringify({ ...sample, mixSublayers: 'yes' })).mixSublayers, undefined)
  assert.equal(parseProject(JSON.stringify({ ...sample, modelScale: 'big' })).modelScale, undefined)
  assert.equal(parseProject(JSON.stringify({ ...sample, modelScale: -1 })).modelScale, undefined)
}

{
  let threw = false
  try {
    parseProject('{"version":99}')
  } catch {
    threw = true
  }
  assert.equal(threw, true)
}

{
  const legacy = {
    version: 1,
    colorMode: 'standard',
    slicerTarget: 'orca',
    baseColor: '#111',
    baseFilamentId: null,
    filaments: [],
    stickers: [
      {
        id: 'x',
        name: 'old',
        imageDataUrl: 'data:image/png;base64,x',
        position: [0, 0, 0],
        normal: [0, 0, 1],
        width: 5,
        height: 5,
        mode: 'raise',
      },
    ],
    modelName: null,
    modelDataUrl: null,
  }
  const parsed = parseProject(JSON.stringify(legacy))
  assert.equal(parsed.legacyNormalized, true)
  // Projects saved with the old Standard mode still open; the mode and base colour are dropped.
  assert.equal('colorMode' in parsed, false)
  assert.equal('baseColor' in parsed, false)
  assert.equal(parsed.stickers[0]!.shellMm, 0.4)
  assert.equal(parsed.stickers[0]!.cellMm, undefined)
}

{
  // v1 stored stickers in a centered space scaled to 80 mm; map back to file mm.
  const [s] = convertLegacyStickers(
    [{ ...sample.stickers[0]!, position: [8, 0, -4], width: 16, height: 8 }],
    { center: { x: 100, y: 50, z: 10 }, scale: 0.4 },
  )
  assert.deepEqual(s!.position, [120, 50, 0])
  assert.equal(s!.width, 40)
  assert.equal(s!.height, 20)
  assert.equal(s!.shellMm, 0.4)
}

{
  // Malformed filaments used to reach the palette code and crash the app.
  const parsed = parseProject(
    JSON.stringify({
      ...sample,
      filaments: [{}, { color: 5 }, null, { id: 'x', color: 'abc', td: -1, source: 'bogus' }],
    }),
  )
  assert.equal(parsed.filaments.length, 1)
  const [f] = parsed.filaments
  assert.equal(f!.color, '#AABBCC')
  assert.equal(f!.td, undefined, 'non-positive TD dropped')
  assert.equal(f!.source, 'manual')
  assert.equal(f!.name, 'Filament 1')
}

{
  // Valid filaments keep their fields; duplicate ids are made unique.
  const out = sanitizeFilaments([
    { id: 'f', name: 'A', color: '#112233', td: 1.5, tdApprox: true, source: 'filamentcolors', libraryId: 7 },
    { id: 'f', name: 'B', color: '#445566', source: 'td1s', material: ' PETG ', brand: 'Polymaker' },
  ])
  assert.equal(out.length, 2)
  assert.deepEqual(out[0], {
    id: 'f',
    name: 'A',
    color: '#112233',
    td: 1.5,
    tdApprox: true,
    source: 'filamentcolors',
    libraryId: 7,
  })
  assert.notEqual(out[1]!.id, 'f')
  assert.equal(out[1]!.material, 'PETG')
  assert.equal(out[1]!.brand, 'Polymaker')
  assert.deepEqual(sanitizeFilaments('nope'), [])
}

{
  // Stickers need three finite numbers for position and normal, and a size.
  const bad = [
    { ...sample.stickers[0]!, id: 'a', position: [1, 2] },
    { ...sample.stickers[0]!, id: 'b', normal: [0, 'x', 1] },
    { ...sample.stickers[0]!, id: 'c', width: 0 },
    { ...sample.stickers[0]!, id: 'd', name: undefined },
  ]
  const parsed = parseProject(JSON.stringify({ ...sample, stickers: bad }))
  assert.deepEqual(parsed.stickers.map((s) => s.id), ['d'])
  assert.equal(parsed.stickers[0]!.name, 'Sticker 1')
}

{
  // Colour pins, hidden and locked round-trip; junk values are dropped.
  const stickers = [
    {
      ...sample.stickers[0]!,
      id: 'p',
      colorPins: { 'a:1.0000': 'b:1.0000', bad: 3, same: 'same' },
      hidden: true,
      locked: true,
    },
    { ...sample.stickers[0]!, id: 'q', colorPins: ['x'], hidden: 'yes', locked: 1 },
  ]
  const parsed = parseProject(JSON.stringify({ ...sample, stickers }))
  assert.deepEqual(parsed.stickers[0]!.colorPins, { 'a:1.0000': 'b:1.0000' })
  assert.equal(parsed.stickers[0]!.hidden, true)
  assert.equal(parsed.stickers[0]!.locked, true)
  assert.equal(parsed.stickers[1]!.colorPins, undefined)
  assert.equal(parsed.stickers[1]!.hidden, undefined)
  assert.equal(parsed.stickers[1]!.locked, undefined)
}

// Old colour stickers open as On top (raise). An old project with two
// different thicknesses keeps the one its mode printed with.
{
  const stickers = [
    { ...sample.stickers[0]!, id: 'c', mode: 'color' as never, shellMm: 0.6, raiseMm: 2 },
    { ...sample.stickers[0]!, id: 'r', mode: 'raise', shellMm: 0.6, raiseMm: 2 },
  ]
  const parsed = parseProject(JSON.stringify({ ...sample, stickers }))
  assert.equal(parsed.stickers[0]!.mode, 'raise')
  assert.equal(parsed.stickers[0]!.shellMm, 0.6)
  assert.equal(parsed.stickers[0]!.raiseMm, 0.6)
  assert.equal(parsed.stickers[1]!.shellMm, 2)
  assert.equal(parsed.stickers[1]!.raiseMm, 2)
}

// Text stickers keep their text and font so they can be redrawn; junk is dropped.
{
  const text = { text: 'Hi\nthere', color: '#ff0000', bold: false, fontSource: 'google', fontName: 'Bebas Neue' }
  const stickers = [
    { ...sample.stickers[0]!, id: 't', text },
    { ...sample.stickers[0]!, id: 'bad', text: { text: '', fontSource: 'builtin', fontName: 'x' } },
    { ...sample.stickers[0]!, id: 'odd', text: { text: 'x', fontSource: 'nope', fontName: 'x' } },
  ]
  const parsed = parseProject(JSON.stringify({ ...sample, stickers }))
  assert.deepEqual(parsed.stickers[0]!.text, { ...text, color: '#FF0000' })
  assert.equal(parsed.stickers[1]!.text, undefined)
  assert.equal(parsed.stickers[2]!.text, undefined)
}

console.log('projectFile.test.ts: ok')
