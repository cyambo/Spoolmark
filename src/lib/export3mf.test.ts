import assert from 'node:assert/strict'
import {
  buildPrusaFullSpectrumJson,
  buildPrusaModelConfig,
  filamentColorHex,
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
  const xml = buildPrusaModelConfig([
    { objectId: 1, name: 'Base', extruder: 1 },
    { objectId: 2, name: 'Logo_Red', extruder: 2 },
  ])
  assert.match(xml, /Slic3r|config/)
  assert.match(xml, /<object id="1" instances_count="1">/)
  assert.match(xml, /key="extruder" value="2"/)
  assert.match(xml, /key="name" value="Logo_Red"/)
  assert.match(xml, /type="object"/)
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

const tests: [string, () => void][] = [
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
