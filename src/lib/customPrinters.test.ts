import assert from 'node:assert/strict'
import {
  customPrinterProfile,
  isCustomPrinterId,
  parseFilamentCount,
  parsePrinterMm,
  sanitizeCustomPrinters,
  upsertCustomPrinter,
} from './customPrinters'
import { bbsPrinterSettings, bedCenter, findPrinter, printerOverflow } from './printerProfiles'
import { defaultSetup, findSetup, setupCapacity, setupsFor } from './printerSetups'
import { buildBbsProjectSettings } from './export3mf'

// Sizes: in range, to 0.1 mm, commas accepted; counts clamped to 1–16.
assert.equal(parsePrinterMm('220,55'), 220.6)
assert.equal(parsePrinterMm('5'), null)
assert.equal(parsePrinterMm('abc'), null)
assert.equal(parsePrinterMm(3000), null)
assert.equal(parseFilamentCount('40'), 16)
assert.equal(parseFilamentCount('0'), 1)
assert.equal(parseFilamentCount('2.5'), null)

// Good entries survive with a custom- id; ones without a name or bed are dropped.
{
  const list = sanitizeCustomPrinters([
    { id: 'custom-a', name: ' Voron 2.4 ', bed: [350, 350], height: 340, filaments: 8 },
    { id: 'bambu-lab-x1-carbon', name: 'Bad id', bed: [200, 200], height: 200 },
    { id: 'custom-a', name: 'Dup', bed: [100, 100], height: 100, filaments: 1 },
    { name: '', bed: [100, 100], height: 100 },
    { name: 'No bed', height: 100 },
  ])
  assert.equal(list.length, 3)
  assert.equal(list[0]!.name, 'Voron 2.4')
  assert.ok(isCustomPrinterId(list[1]!.id), 'catalog ids are replaced')
  assert.equal(list[1]!.filaments, 1)
  assert.notEqual(list[2]!.id, 'custom-a', 'duplicate ids are replaced')
  assert.deepEqual(sanitizeCustomPrinters('nope'), [])

  const edited = upsertCustomPrinter(list, { ...list[0]!, name: 'V2.4' })
  assert.equal(edited.length, 3)
  assert.equal(edited[0]!.name, 'V2.4')
}

// The profile: found for every slicer, centered on its bed, no preset in the 3MF.
{
  const voron = customPrinterProfile({
    id: 'custom-v',
    name: 'Voron',
    bed: [350, 300],
    height: 340,
    filaments: 8,
  })
  for (const slicer of ['orca', 'bambu', 'prusa'] as const) {
    assert.equal(findPrinter('custom-v', slicer, [voron]), voron)
  }
  assert.equal(findPrinter('custom-v', 'orca'), null, 'not found without the custom list')
  assert.ok(findPrinter('bambu-lab-x1-carbon', 'bambu', [voron]), 'catalog still found')
  assert.deepEqual(bedCenter(voron, 'orca'), [175, 150])
  assert.deepEqual(bbsPrinterSettings(voron, 0.4, 4), {})
  const settings = buildBbsProjectSettings([], [], 'orca', voron, 0.4)
  assert.equal(settings.printer_settings_id, undefined)
  assert.equal(settings.different_settings_to_system, undefined)
  assert.deepEqual(
    printerOverflow(voron, [360, 100, 100]).map((o) => o.axis),
    ['width'],
  )

  // Its one setup holds the filament count it was given.
  assert.equal(setupsFor(voron).length, 1)
  assert.equal(defaultSetup(voron, 2).id, 'own')
  assert.equal(setupCapacity(findSetup(voron, 'own')), 8)
  assert.equal(findSetup(voron, 'ams'), null)
}

console.log('customPrinters tests passed')
