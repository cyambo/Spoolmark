import assert from 'node:assert/strict'
import { parseProject, serializeProject, type SpoolmarkProject } from './projectFile.js'

const sample: SpoolmarkProject = {
  version: 1,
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
      projectRes: 20,
    },
  ],
  modelName: 'cube.stl',
  modelDataUrl: null,
}

{
  const json = serializeProject(sample)
  const parsed = parseProject(json)
  assert.equal(parsed.version, 1)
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
  assert.equal(parsed.stickers[0]!.shellMm, 0.4)
  assert.equal(parsed.stickers[0]!.projectRes, 24)
}

console.log('projectFile.test.ts: ok')
