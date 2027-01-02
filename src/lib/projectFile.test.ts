import assert from 'node:assert/strict'
import {
  FORMAT_VERSION,
  parseProject,
  parseProjectValue,
  sanitizeFilaments,
  serializeProject,
  type SpoolmarkProject,
} from './projectFile.js'
import type { Sticker } from '../types.js'
import { stickerUpVector } from './stickerFrame.js'

const sample: SpoolmarkProject = {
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
      maxColors: 8,
      wrapDeg: 100,
    },
  ],
  modelName: 'cube.stl',
  modelDataUrl: null,
}

/** The sample in file form, and a file with some top-level fields changed. */
const sampleJson = JSON.parse(serializeProject(sample)) as Record<string, unknown>
const fileSticker = (sampleJson.stickers as Record<string, unknown>[])[0]!
const file = (patch: Record<string, unknown>) => JSON.stringify({ ...sampleJson, ...patch })

{
  const json = serializeProject(sample)
  const raw = JSON.parse(json)
  assert.equal(raw.format, 'spoolmark')
  assert.equal(raw.version, FORMAT_VERSION)
  const parsed = parseProject(json)
  assert.equal(parsed.slicerTarget, 'prusa')
  assert.equal(parseProject(serializeProject({ ...sample, slicerTarget: 'snapmaker' })).slicerTarget, 'snapmaker')
  assert.equal(parseProject(file({ slicerTarget: 'cura' })).slicerTarget, 'orca')
  assert.equal(parsed.stickers.length, 1)
  assert.equal(parsed.stickers[0]!.name, 'Logo')
  assert.equal(parsed.stickers[0]!.wrapDeg, 100)
  assert.equal(parsed.filaments.length, 2)
  assert.equal(parsed.printUp, null, 'no print orientation: the file as it is')
}

// Stickers in file form: sizes carry their unit, the image's top is a
// direction (no rotation), and editor-only state sits in `editor`.
{
  const s = (JSON.parse(serializeProject({ ...sample, stickers: [{ ...sample.stickers[0]!, hidden: true }] }))
    .stickers as Record<string, unknown>[])[0]!
  assert.equal(s.widthMm, 12)
  assert.equal(s.heightMm, 10)
  for (const gone of ['width', 'height', 'rotation', 'hidden', 'locked', 'shellMm']) {
    assert.equal(gone in s, false, `${gone} is not in the file`)
  }
  assert.deepEqual(s.editor, { hidden: true })
  assert.equal('editor' in fileSticker, false, 'no editor state: no editor object')
  const up = s.up as number[]
  const n = sample.stickers[0]!.normal
  assert.ok(Math.abs(Math.hypot(...up) - 1) < 1e-8, 'up is a unit vector')
  assert.ok(Math.abs(up[0]! * n[0] + up[1]! * n[1] + up[2]! * n[2]) < 1e-8, 'up lies across the surface')
}

// Rotation survives the round trip through `up`, on every kind of face,
// including near the axis where the app's internal basis switches.
{
  const normals: [number, number, number][] = [
    [0, 0, 1],
    [0, 0, -1],
    [1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0.3, 0.95, 0.1],
    [0.2, 0.89, -0.4],
    [-0.5, 0.2, 0.8],
  ]
  for (const normal of normals) {
    for (const rotation of [0, 0.5, -2, 3]) {
      const st: Sticker = { ...sample.stickers[0]!, normal, rotation }
      const back = parseProject(serializeProject({ ...sample, stickers: [st] })).stickers[0]!
      const d = Math.atan2(Math.sin(back.rotation - rotation), Math.cos(back.rotation - rotation))
      assert.ok(Math.abs(d) < 1e-9, `rotation ${rotation} on ${normal} came back as ${back.rotation}`)
    }
  }
  // A missing or unusable up reads as no rotation.
  const noUp = { ...fileSticker }
  delete noUp.up
  assert.equal(parseProject(file({ stickers: [noUp] })).stickers[0]!.rotation, 0)
  const nearNormal = { ...fileSticker, up: [0.05, 1, 0] }
  assert.equal(parseProject(file({ stickers: [nearNormal] })).stickers[0]!.rotation, 0)
  // The spec's default up: the file's +Y across the surface, +X on faces
  // that point almost along ±Y.
  const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]!) < 1e-9)
  assert.ok(near(stickerUpVector([0, 0, 1], 0), [0, 1, 0]))
  assert.ok(near(stickerUpVector([1, 0, 1], 0), [0, 1, 0]))
  assert.ok(near(stickerUpVector([0, 1, 0], 0), [1, 0, 0]))
  assert.ok(near(stickerUpVector([0, -1, 0], 0), [1, 0, 0]))
}

// Print orientation is kept, normalized; junk reads as none.
{
  const parsed = parseProject(serializeProject({ ...sample, printUp: [2, 0, 0] }))
  assert.deepEqual(parsed.printUp, [1, 0, 0])
  assert.equal(parseProject(file({ printUp: [0, 0, 0] })).printUp, null)
  assert.equal(parseProject(file({ printUp: 'up' })).printUp, null)
  // Rotation on the bed: wrapped into -180…180, and left out at 0.
  assert.equal(parseProject(serializeProject({ ...sample, printSpin: 45 })).printSpin, 45)
  assert.equal(parseProject(file({ printSpin: 270 })).printSpin, -90)
  assert.equal(parseProject(file({ printSpin: 360 })).printSpin, undefined)
  assert.equal(parseProject(file({ printSpin: 'x' })).printSpin, undefined)
}

// Model scale is kept; missing, junk or 1 reads as the file's size.
{
  assert.equal(parseProject(serializeProject({ ...sample, modelScale: 2.5 })).modelScale, 2.5)
  assert.equal(parseProject(serializeProject(sample)).modelScale, undefined)
  assert.equal('modelScale' in JSON.parse(serializeProject({ ...sample, modelScale: 1 })), false)
  // Layer settings: kept when set, clamped, absent when not saved.
  const layered = parseProject(serializeProject({ ...sample, layerHeightMm: 0.12, mixSublayers: true }))
  assert.equal(layered.layerHeightMm, 0.12)
  assert.equal(layered.mixSublayers, true)
  assert.equal(parseProject(file({ layerHeightMm: 9 })).layerHeightMm, 0.6)
  assert.equal(parseProject(serializeProject(sample)).layerHeightMm, undefined)
  assert.equal(parseProject(file({ mixSublayers: 'yes' })).mixSublayers, undefined)
  assert.equal(parseProject(file({ modelScale: 'big' })).modelScale, undefined)
  assert.equal(parseProject(file({ modelScale: -1 })).modelScale, undefined)
}

// Format and version: any minor of this major opens; anything else is refused.
{
  assert.equal(parseProject(file({ version: '1.7' })).stickers.length, 1, 'a newer minor opens')
  assert.throws(() => parseProject(file({ version: '2.0' })), /needs a newer version of Spoolmark/)
  assert.throws(() => parseProject(file({ version: '0.9' })), /Unsupported project version: 0.9/)
  assert.throws(() => parseProject(file({ version: 2 })), /Unsupported project version: 2/)
  assert.throws(() => parseProject(file({ version: undefined })), /Unsupported project version/)
  assert.throws(() => parseProject(file({ format: 'other' })), /Not a Spoolmark project/)
  assert.throws(() => parseProject(file({ format: undefined })), /Not a Spoolmark project/)
  assert.throws(() => parseProject('[]'), /Invalid project file/)
}

// Extensions (other tools' data) are kept and written back unchanged, at
// the project and on stickers. Unknown fields outside them are dropped.
{
  const ext = { otherTool: { a: [1, 2], b: { c: 'd' } } }
  const json = file({ extensions: ext, unknownTop: 1, stickers: [{ ...fileSticker, extensions: ext, unknown: 2 }] })
  const parsed = parseProject(json)
  assert.deepEqual(parsed.extensions, ext)
  assert.deepEqual(parsed.stickers[0]!.extensions, ext)
  assert.equal('unknown' in parsed.stickers[0]!, false)
  assert.equal('unknownTop' in parsed, false)
  const again = JSON.parse(serializeProject(parsed))
  assert.deepEqual(again.extensions, ext)
  assert.deepEqual(again.stickers[0].extensions, ext)
  // Junk or empty extensions are dropped.
  assert.equal(parseProject(file({ extensions: [1] })).extensions, undefined)
  assert.equal(parseProject(file({ extensions: {} })).extensions, undefined)
}

{
  const minimal = {
    format: 'spoolmark',
    version: '1.0',
    filaments: [],
    stickers: [
      {
        id: 'x',
        imageDataUrl: 'data:image/png;base64,x',
        position: [0, 0, 0],
        normal: [0, 0, 1],
        widthMm: 5,
        heightMm: 5,
      },
    ],
  }
  // A sticker with only the required fields gets the defaults.
  const parsed = parseProject(JSON.stringify(minimal))
  const [s] = parsed.stickers
  assert.equal(s!.name, 'Sticker 1')
  assert.equal(s!.mode, 'raise')
  assert.equal(s!.mapping, 'project')
  assert.equal(s!.raiseMm, 0.4)
  assert.equal(s!.maxColors, 8)
  assert.equal(s!.wrapDeg, 110)
  assert.equal(s!.rotation, 0)
  assert.equal(s!.cellMm, undefined)
  assert.equal(parsed.slicerTarget, 'orca')
  assert.equal(parsed.modelName, null)
}

{
  // Malformed filaments used to reach the palette code and crash the app.
  const parsed = parseProject(
    file({ filaments: [{}, { color: 5 }, null, { id: 'x', color: 'abc', td: -1, source: 'bogus' }] }),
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
  // Stickers need three finite numbers for position and a non-zero normal, and a size.
  const bad = [
    { ...fileSticker, id: 'a', position: [1, 2] },
    { ...fileSticker, id: 'b', normal: [0, 'x', 1] },
    { ...fileSticker, id: 'z', normal: [0, 0, 0] },
    { ...fileSticker, id: 'c', widthMm: 0 },
    { ...fileSticker, id: 'w', widthMm: undefined, width: 12 },
    { ...fileSticker, id: 'd', name: undefined },
  ]
  const parsed = parseProject(file({ stickers: bad }))
  assert.deepEqual(parsed.stickers.map((s) => s.id), ['d'])
  assert.equal(parsed.stickers[0]!.name, 'Sticker 1')
}

{
  // Color pins, hidden and locked round-trip; junk values are dropped.
  const stickers = [
    {
      ...fileSticker,
      id: 'p',
      colorPins: { 'a:1.0000': 'b:1.0000', bad: 3, same: 'same' },
      editor: { hidden: true, locked: true },
    },
    { ...fileSticker, id: 'q', colorPins: ['x'], editor: { hidden: 'yes', locked: 1 } },
  ]
  const parsed = parseProject(file({ stickers }))
  assert.deepEqual(parsed.stickers[0]!.colorPins, { 'a:1.0000': 'b:1.0000' })
  assert.equal(parsed.stickers[0]!.hidden, true)
  assert.equal(parsed.stickers[0]!.locked, true)
  assert.equal(parsed.stickers[1]!.colorPins, undefined)
  assert.equal(parsed.stickers[1]!.hidden, undefined)
  assert.equal(parsed.stickers[1]!.locked, undefined)
}

// Unknown modes open as On top (raise).
{
  const stickers = [
    { ...fileSticker, id: 'c', mode: 'color', raiseMm: 2 },
    { ...fileSticker, id: 'i', mode: 'inset', insetMm: 0.8 },
  ]
  const parsed = parseProject(file({ stickers }))
  assert.equal(parsed.stickers[0]!.mode, 'raise')
  assert.equal(parsed.stickers[0]!.raiseMm, 2)
  assert.equal(parsed.stickers[1]!.mode, 'inset')
  assert.equal(parsed.stickers[1]!.insetMm, 0.8)
}

// Text stickers keep their text and font so they can be redrawn; junk is dropped.
{
  const text = { text: 'Hi\nthere', color: '#ff0000', bold: false, fontSource: 'google', fontName: 'Bebas Neue' }
  const stickers = [
    { ...fileSticker, id: 't', text },
    { ...fileSticker, id: 'bad', text: { text: '', fontSource: 'builtin', fontName: 'x' } },
    { ...fileSticker, id: 'odd', text: { text: 'x', fontSource: 'nope', fontName: 'x' } },
  ]
  const parsed = parseProject(file({ stickers }))
  assert.deepEqual(parsed.stickers[0]!.text, { ...text, color: '#FF0000' })
  assert.equal(parsed.stickers[1]!.text, undefined)
  assert.equal(parsed.stickers[2]!.text, undefined)
}

// Settings are clamped to the ranges the spec lists (the app's slider
// ranges), so a hand-written file can't reach values the app never sets.
{
  const read = (patch: Record<string, unknown>) =>
    parseProject(file({ stickers: [{ ...fileSticker, ...patch }] })).stickers[0]!
  const high = read({
    raiseMm: 9,
    insetMm: 9,
    maxColors: 99,
    wrapDeg: 400,
    cellMm: 9,
    smoothing: 9,
    speckMm2: 9,
    chamferMm: 9,
  })
  assert.equal(high.raiseMm, 3)
  assert.equal(high.insetMm, 2)
  assert.equal(high.maxColors, 32)
  assert.equal(high.wrapDeg, 180)
  assert.equal(high.cellMm, 2)
  assert.equal(high.smoothing, 4)
  assert.equal(high.speckMm2, 2)
  assert.equal(high.chamferMm, 3)
  const low = read({ raiseMm: 0.01, insetMm: 0.01, maxColors: 0, wrapDeg: 10, cellMm: 0.01, smoothing: 0.2 })
  assert.equal(low.raiseMm, 0.1)
  assert.equal(low.insetMm, 0.2)
  assert.equal(low.maxColors, 1)
  assert.equal(low.wrapDeg, 45)
  assert.equal(low.cellMm, 0.1)
  assert.equal(low.smoothing, undefined, 'smoothing under half a pass is off')
  // Whole-number settings are rounded; zero or less means off or the default.
  const odd = read({ maxColors: 6.6, smoothing: 2.4, raiseMm: -1, insetMm: 0, chamferMm: 0, speckMm2: -1 })
  assert.equal(odd.maxColors, 7)
  assert.equal(odd.smoothing, 2)
  assert.equal(odd.raiseMm, 0.4)
  assert.equal(odd.insetMm, undefined)
  assert.equal(odd.chamferMm, undefined)
  assert.equal(odd.speckMm2, undefined)
  // Values in range are kept exactly.
  const ok = read({ raiseMm: 0.65, insetMm: 0.8, wrapDeg: 97.5, cellMm: 0.25, speckMm2: 0.3, chamferMm: 0.5 })
  assert.deepEqual(
    [ok.raiseMm, ok.insetMm, ok.wrapDeg, ok.cellMm, ok.speckMm2, ok.chamferMm],
    [0.65, 0.8, 97.5, 0.25, 0.3, 0.5],
  )
}

// Two stickers of one id would be edited and deleted as one.
{
  const s = { id: 'a', imageDataUrl: 'data:,', position: [0, 0, 0], normal: [0, 0, 1], widthMm: 1, heightMm: 1 }
  const ids = parseProjectValue({
    format: 'spoolmark',
    version: '1.6',
    filaments: [],
    stickers: [s, s, { ...s, id: '' }],
  }).stickers.map((x) => x.id)
  assert.equal(ids[0], 'a')
  assert.equal(new Set(ids.filter(Boolean)).size, 3)
}

// A version that can't be made a string is still refused in words.
assert.throws(
  () => parseProjectValue({ format: 'spoolmark', version: { toString: 1 }, filaments: [], stickers: [] }),
  /Unsupported project version/,
)

console.log('projectFile.test.ts: ok')
