import assert from 'node:assert/strict'
import * as THREE from 'three'
import { strFromU8, unzipSync } from 'fflate'
import {
  buildPrusaFullSpectrumJson,
  buildPrusaModelConfig,
  filamentColorHex,
  package3mf,
} from './export3mf'
import type { FilamentMix } from '../types'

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

const tests: [string, () => void][] = [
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
