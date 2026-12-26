import assert from 'node:assert/strict'
import { strFromU8, unzipSync } from 'fflate'
import { planCalibration, recipeLabel } from './calibrationPlan'
import { buildCalibrationZip, digitRects } from './calibrationPrint'
import type { Filament } from '../types'

const filament = (name: string, color: string): Filament => ({ id: name, name, color, source: 'manual' })
const set = [filament('White', '#F4F4F0'), filament('Cyan', '#00A3E0'), filament('Magenta', '#D6007E'), filament('Yellow', '#F7D117')]

// Every pair at three ratios, within 16 slots a plate, numbered without gaps.
const plan = planCalibration(set, set[0]!, 'orca', 0.2)
assert.ok('plates' in plan)
const mixes = plan.plates.flatMap((p) => p.filter((s) => !s.mix.isPure))
assert.equal(mixes.length, 6 * 3)
assert.equal(new Set(mixes.map((s) => s.mix.id)).size, 18)
assert.deepEqual(mixes.map((s) => s.number), Array.from({ length: 18 }, (_, i) => i + 5))
for (const p of plan.plates) {
  assert.ok(p.length <= 16)
  assert.equal(p.filter((s) => s.mix.isPure).length, 4)
}
assert.equal(recipeLabel(plan.plates[0]![0]!.mix, set), 'White')
assert.match(recipeLabel(mixes[0]!.mix, set), /^\w+ \d+% \+ \w+ \d+%$/)

// Snapmaker Orca has room for all of them on one plate.
const snap = planCalibration(set, set[0]!, 'snapmaker', 0.2)
assert.ok('plates' in snap && snap.plates.length === 1)

// No print where it couldn't mean anything or wouldn't fit.
assert.ok('unavailable' in planCalibration(set, set[0]!, 'prusa', 0.2))
assert.ok('unavailable' in planCalibration(set.slice(0, 1), set[0]!, 'orca', 0.2))
const many = Array.from({ length: 16 }, (_, i) => filament(`F${i}`, '#808080'))
assert.ok('unavailable' in planCalibration(many, many[0]!, 'orca', 0.2))

// A 1 is unbroken from top to bottom, and a second digit sits to the right.
const one = digitRects(1, 0, 0)
assert.deepEqual([...new Set(one.map((r) => Math.abs(r[1]).toFixed(1)))], ['3.2', '2.4', '1.6', '0.8', '0.0'])
assert.ok(Math.min(...digitRects(11, 0, 0).slice(one.length).map((r) => r[0])) > Math.max(...one.map((r) => r[2])))

const zip = buildCalibrationZip({ filaments: set, objectFilament: set[0]!, slicer: 'orca', layerHeightMm: 0.2 })
const files = unzipSync(zip.bytes)
assert.equal(zip.plates, 2)
assert.deepEqual(Object.keys(files).sort(), ['calibration-1-of-2.3mf', 'calibration-2-of-2.3mf', 'expected-colors.svg'])
const plate = unzipSync(files['calibration-1-of-2.3mf']!)
assert.ok(plate['3D/3dmodel.model'])
const settings = JSON.parse(strFromU8(plate['Metadata/project_settings.config']!))
assert.equal(settings.filament_colour.length, 16)
assert.match(strFromU8(files['expected-colors.svg']!), /5\. /)

console.log('calibrationPrint.test.ts passed')
