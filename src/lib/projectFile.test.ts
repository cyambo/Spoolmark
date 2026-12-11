import assert from 'node:assert/strict'
import {
  convertLegacyStickers,
  parseProject,
  serializeProject,
  type SpoolmarkProject,
} from './projectFile.js'

const sample: SpoolmarkProject = {
  version: 2,
  colorMode: 'filament',
  slicerTarget: 'prusa',
  baseColor: '#AABBCC',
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
      mode: 'color',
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
  assert.equal(parsed.colorMode, 'filament')
  assert.equal(parsed.slicerTarget, 'prusa')
  assert.equal(parsed.stickers.length, 1)
  assert.equal(parsed.stickers[0]!.name, 'Logo')
  assert.equal(parsed.stickers[0]!.wrapDeg, 100)
  assert.equal(parsed.filaments.length, 2)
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

console.log('projectFile.test.ts: ok')

{
  // Layer settings round-trip; older files without them leave them unset.
  const withLayers = parseProject(serializeProject({ ...sample, layerHeightMm: 0.12, mixSublayers: true }))
  assert.equal(withLayers.layerHeightMm, 0.12)
  assert.equal(withLayers.mixSublayers, true)
  const old = parseProject(serializeProject(sample))
  assert.equal(old.layerHeightMm, undefined)
  assert.equal(old.mixSublayers, undefined)
  console.log('ok - layerSettingsRoundTrip')
}
