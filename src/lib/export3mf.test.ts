import assert from 'node:assert/strict'
import * as THREE from 'three'
import { strFromU8, unzipSync } from 'fflate'
import {
  buildBbsProjectSettings,
  buildPrusaFullSpectrumJson,
  buildPrusaModelConfig,
  filamentColorHex,
  package3mf,
} from './export3mf'
import type { FilamentMix } from '../types'
import { findPrinter, PRINTER_PROFILES, printerOverflow, printerPresetName } from './printerProfiles'

function sampleMix(overrides: Partial<FilamentMix> & Pick<FilamentMix, 'id' | 'color'>): FilamentMix {
  return {
    apparentColor: overrides.color,
    components: [{ filamentIndex: 0, ratio: 1 }],
    isPure: true,
    ...overrides,
  }
}

function testFilamentColorHex() {
  assert.equal(filamentColorHex('#aabbcc'), '#AABBCC')
  assert.equal(filamentColorHex('ff0000'), '#FF0000')
  assert.equal(filamentColorHex('nope'), '#CCCCCC')
}

function testPrusaModelConfig() {
  const xml = buildPrusaModelConfig('Benchy', [
    { name: 'Base', extruder: 1, firstTriangle: 0, lastTriangle: 11 },
    { name: 'Logo_Red', extruder: 2, firstTriangle: 12, lastTriangle: 23 },
  ])
  // One object, split into volumes by triangle range.
  assert.equal(xml.match(/<object /g)?.length, 1)
  assert.match(xml, /<volume firstid="12" lastid="23">/)
  assert.match(xml, /key="volume_type" value="ModelPart"/)
  assert.match(xml, /type="volume" key="extruder" value="2"/)
  assert.match(xml, /key="name" value="Logo_Red"/)
}

function testPrusaFullSpectrumSolidSlots() {
  const slots = [
    sampleMix({ id: 'p0', color: '#F2F2F0', isPure: true }),
    sampleMix({
      id: 'm1',
      color: '#A08070',
      isPure: false,
      components: [
        { filamentIndex: 0, ratio: 0.5 },
        { filamentIndex: 1, ratio: 0.5 },
      ],
    }),
  ]
  const json = JSON.parse(buildPrusaFullSpectrumJson(slots)) as {
    version: number
    physical_extruders: { id: number; color: string }[]
    virtual_extruders: unknown[]
  }
  assert.equal(json.version, 1)
  assert.equal(json.virtual_extruders.length, 0)
  assert.deepEqual(json.physical_extruders, [
    { id: 1, color: '#F2F2F0' },
    { id: 2, color: '#A08070' },
  ])
}

/**
 * Inset relies on part order: every slicer lets the later part carve the
 * earlier one, so the base must come first and the sunk sticker after it, both
 * as ordinary parts (a negative volume would also cut the sticker if the
 * slicer re-sorts volumes by type).
 */
function testInsetPartFollowsBase() {
  const base = new THREE.BoxGeometry(20, 20, 4)
  const inset = new THREE.BoxGeometry(5, 5, 0.8)
  inset.translate(0, 0, 2 - 0.4 + 0.02) // sunk into the top face, flush
  const parts = [
    { name: 'Base', extruder: 1, geometry: base },
    { name: 'Logo_Red', extruder: 2, geometry: inset },
  ]
  for (const slicer of ['orca', 'bambu', 'prusa'] as const) {
    const files = unzipSync(package3mf({ objectName: 'Base', parts, slicer }))
    if (slicer === 'prusa') {
      const config = strFromU8(files['Metadata/Slic3r_PE_model.config'])
      const names = [...config.matchAll(/key="name" value="([^"]+)"/g)].map((m) => m[1])
      assert.deepEqual(names, ['Base', 'Base', 'Logo_Red']) // object name, then volumes in order
      assert.doesNotMatch(config, /NegativeVolume/)
    } else {
      const model = strFromU8(files['3D/3dmodel.model'])
      const order = [...model.matchAll(/<component objectid="(\d+)"/g)].map((m) => m[1])
      assert.deepEqual(order, ['1', '2'])
      const settings = strFromU8(files['Metadata/model_settings.config'])
      assert.match(settings, /<part id="1" subtype="normal_part">\s*<metadata key="name" value="Base"/)
      assert.match(settings, /<part id="2" subtype="normal_part">\s*<metadata key="name" value="Logo_Red"/)
      assert.doesNotMatch(settings, /negative_part/)
    }
  }
}

function testBbsPrinterPreset() {
  const x1c = findPrinter('bambu-lab-x1-carbon', 'bambu')!
  assert.ok(x1c)
  const slots = [
    sampleMix({ id: 'p0', color: '#F2F2F0' }),
    sampleMix({ id: 'p1', color: '#1A1A1A' }),
    sampleMix({ id: 'p2', color: '#C0392B' }),
  ]
  const s = buildBbsProjectSettings([], slots, 'bambu', x1c, 0.6)
  assert.equal(s.printer_settings_id, 'Bambu Lab X1 Carbon 0.6 nozzle')
  assert.equal(s.printer_model, 'Bambu Lab X1 Carbon')
  assert.equal(s.printer_variant, '0.6')
  assert.equal(s.printable_height, '250')
  // [print, ...filaments, printer]: only the printer entry names a key, so
  // the slicer takes everything else from the system preset.
  assert.deepEqual(s.different_settings_to_system, ['', '', '', '', 'printable_height'])
  // No printer chosen: no printer keys, as before.
  const none = buildBbsProjectSettings([], slots, 'bambu')
  assert.equal(none.printer_settings_id, undefined)
  assert.equal(none.different_settings_to_system, undefined)
  // No 0.2 preset for the MK4S in Orca: falls back to 0.4.
  assert.equal(printerPresetName(findPrinter('prusa-mk4s', 'orca')!, 0.2), 'Prusa MK4S 0.4 nozzle')
  // Printers only listed where that slicer has a preset.
  assert.equal(findPrinter('creality-k2-plus', 'bambu'), null)
  assert.equal(findPrinter('bambu-lab-p3c', 'orca'), null)
  assert.equal(findPrinter('bambu-lab-p3c', 'bambu')?.model, 'Bambu Lab P3C')
  assert.equal(findPrinter('creality-k1c', 'bambu')?.model, 'Creality K1C')
  assert.equal(new Set(PRINTER_PROFILES.map((p) => p.id)).size, PRINTER_PROFILES.length)
}

function testPlacementOnPrinterBed() {
  const geometry = new THREE.BoxGeometry(10, 10, 10)
  const mini = findPrinter('bambu-lab-a1-mini', 'orca')!
  const files = unzipSync(
    package3mf({ objectName: 'Cube', parts: [{ name: 'Cube', extruder: 1, geometry }], slicer: 'orca', printer: mini }),
  )
  const model = strFromU8(files['3D/3dmodel.model'])
  // 180 mm bed: centred at 90,90 and sat on the plate.
  assert.match(model, /transform="1 0 0 0 1 0 0 0 1 90 90 5"/)
  geometry.dispose()
}

function testPrinterOverflow() {
  const mini = findPrinter('bambu-lab-a1-mini', 'bambu')!
  assert.deepEqual(printerOverflow(mini, [180, 180, 180]), [])
  assert.deepEqual(
    printerOverflow(mini, [200, 100, 190]).map((o) => o.axis),
    ['width', 'height'],
  )
}

const tests: [string, () => void][] = [
  ['printerOverflow', testPrinterOverflow],
  ['bbsPrinterPreset', testBbsPrinterPreset],
  ['placementOnPrinterBed', testPlacementOnPrinterBed],
  ['insetPartFollowsBase', testInsetPartFollowsBase],
  ['filamentColorHex', testFilamentColorHex],
  ['prusaModelConfig', testPrusaModelConfig],
  ['prusaFullSpectrumSolidSlots', testPrusaFullSpectrumSolidSlots],
]

let failed = 0
for (const [name, fn] of tests) {
  try {
    fn()
    console.log(`ok - ${name}`)
  } catch (err) {
    failed++
    console.error(`fail - ${name}`)
    console.error(err)
  }
}
if (failed) {
  console.error(`${failed} failed`)
  process.exit(1)
}
console.log(`All ${tests.length} passed`)
