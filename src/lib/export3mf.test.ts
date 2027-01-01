import { printRotation } from './printOrientation'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { strFromU8, unzipSync } from 'fflate'
import {
  buildBbsProjectSettings,
  buildPrusaFullSpectrumJson,
  buildSnapmakerMixedDefinitions,
  buildPrusaModelConfig,
  filamentColorHex,
  package3mf,
  resolveExportMixSlots,
  slicerSlotLimit,
} from './export3mf'
import { buildFilamentMixPalette, MIX_CANDIDATE_LIMIT } from './color'
import type { ResolvedStackLayer, StackLayerCell } from './stickerStack'
import type { Filament, FilamentMix } from '../types'
import { genericFilamentPreset, slicerFilamentType } from './slicerFilament'
import {
  bbsPrinterSettings,
  bedCenter,
  findPrinter,
  PRINTER_CATALOG,
  printerOverflow,
  printerPresetName,
  printersFor,
} from './printerProfiles'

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

function testNamesStayValidXml() {
  // A spool tag or another tool's project can name things with control characters.
  const xml = buildPrusaModelConfig('a\u0001b\u0000c\uFFFF', [])
  assert.ok(xml.includes('value="abc"'))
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
  assert.deepEqual(s.different_settings_to_system, ['layer_height', '', '', '', 'printable_height'])
  assert.match(String(s.print_settings_id), /@BBL X1C/)
  // No printer chosen: no printer keys, as before.
  const none = buildBbsProjectSettings([], slots, 'bambu')
  assert.equal(none.printer_settings_id, undefined)
  assert.equal(none.different_settings_to_system, undefined)
  // No 0.2 preset for the MK4S in Orca: falls back to 0.4.
  assert.equal(printerPresetName(findPrinter('prusa-mk4s', 'orca')!, 0.2), 'Prusa MK4S 0.4 nozzle')
  // Printers only listed where that slicer has a preset.
  assert.equal(findPrinter('creality-k2-plus', 'bambu'), null)
  assert.ok(findPrinter('creality-k2-plus', 'orca'))
  assert.equal(new Set(PRINTER_CATALOG.map((p) => p.id)).size, PRINTER_CATALOG.length)
}

function testSlicerFilamentType() {
  assert.equal(slicerFilamentType(undefined), 'PLA')
  assert.equal(slicerFilamentType(''), 'PLA')
  assert.equal(slicerFilamentType('petg'), 'PETG')
  assert.equal(slicerFilamentType('Silk PLA'), 'PLA')
  assert.equal(slicerFilamentType('PolyLite PETG'), 'PETG')
  assert.equal(slicerFilamentType('PETG Carbon Fiber'), 'PETG-CF')
  assert.equal(slicerFilamentType('Carbon Fiber PLA'), 'PLA-CF')
  assert.equal(slicerFilamentType('TPU / TPE'), 'TPU')
  assert.equal(slicerFilamentType('Flexfill TPU 98A'), 'TPU')
  assert.equal(slicerFilamentType('Nylon'), 'PA')
  assert.equal(slicerFilamentType('CPE HG100'), 'PETG')
  assert.equal(slicerFilamentType('PCTG'), 'PCTG')
  assert.equal(slicerFilamentType('PC Blend'), 'PC')
  assert.equal(slicerFilamentType('Panchroma Starlight'), 'PLA')
  assert.equal(slicerFilamentType('Mystery goo'), 'PLA')
  assert.equal(genericFilamentPreset('PETG', 'orca'), 'Generic PETG')
  assert.equal(genericFilamentPreset('PCTG', 'orca'), 'Generic PCTG')
  // Bambu has no Generic PCTG; nor does either have a Generic PLA-CF.
  assert.equal(genericFilamentPreset('PCTG', 'bambu'), 'Generic PLA')
  assert.equal(genericFilamentPreset('PLA-CF', 'orca'), 'Generic PLA')
}

function testBbsFilamentMaterialBrandTd() {
  const filaments: Filament[] = [
    { id: 'a', name: 'White', color: '#F2F2F0', source: 'manual' },
    { id: 'b', name: 'Black', color: '#1A1A1A', td: 0.4, source: 'td1s', material: 'PETG', brand: 'Polymaker' },
    { id: 'c', name: 'Red', color: '#C0392B', td: 2, source: 'filamentcolors', material: 'Silk PLA', brand: 'Polymaker' },
  ]
  const slots = [
    sampleMix({ id: 'p0', color: '#F2F2F0' }),
    sampleMix({ id: 'p1', color: '#1A1A1A', components: [{ filamentIndex: 1, ratio: 1 }] }),
    sampleMix({ id: 'p2', color: '#C0392B', components: [{ filamentIndex: 2, ratio: 1 }] }),
    // Same brand, Red the larger part.
    sampleMix({
      id: 'm12',
      color: '#6E2A22',
      isPure: false,
      components: [
        { filamentIndex: 1, ratio: 0.25 },
        { filamentIndex: 2, ratio: 0.75 },
      ],
    }),
    // Brands differ: Generic.
    sampleMix({
      id: 'm02',
      color: '#D99088',
      isPure: false,
      components: [
        { filamentIndex: 0, ratio: 0.5 },
        { filamentIndex: 2, ratio: 0.5 },
      ],
    }),
  ]
  const s = buildBbsProjectSettings(filaments, slots, 'orca')
  assert.deepEqual(s.filament_type, ['PLA', 'PETG', 'PLA', 'PLA', 'PLA'])
  assert.deepEqual(s.filament_settings_id, [
    'Generic PLA',
    'Generic PETG',
    'Generic PLA',
    'Generic PLA',
    'Generic PLA',
  ])
  assert.deepEqual(s.filament_vendor, ['Generic', 'Polymaker', 'Polymaker', 'Polymaker', 'Generic'])
  const td = s.filament_transmission_distance as string[]
  // Strings, one per slot: a slicer that knows the key parses it as a list.
  assert.equal(td.length, slots.length)
  for (const v of td) assert.equal(typeof v, 'string')
  assert.equal(td[1], '0.4')
  assert.equal(td[2], '2')
  // Blend: optical depths add, 1 / (0.25/0.4 + 0.75/2) = 1.
  assert.equal(td[3], '1')
  // Unscanned White: estimated from its color, a positive number.
  assert.ok(Number(td[0]) > 0)
  const physical = s.spoolmark_physical_filaments as { material: string | null; brand: string | null }[]
  assert.deepEqual(physical.map((f) => [f.material, f.brand]), [
    [null, null],
    ['PETG', 'Polymaker'],
    ['Silk PLA', 'Polymaker'],
  ])
}

/** Printers people may have saved before the list was generated keep their ids. */
function testPrinterCatalogKeepsIds() {
  const older = [
    'bambu-lab-a1-mini', 'bambu-lab-a1', 'bambu-lab-a2l', 'bambu-lab-p1p', 'bambu-lab-p1s',
    'bambu-lab-p2s', 'bambu-lab-x1', 'bambu-lab-x1-carbon', 'bambu-lab-x1e', 'bambu-lab-x2d',
    'bambu-lab-h2s', 'bambu-lab-h2d', 'bambu-lab-h2d-pro', 'bambu-lab-h2c',
  ]
  for (const id of older) {
    assert.ok(findPrinter(id, 'bambu'), `${id} in Bambu Studio`)
    assert.ok(findPrinter(id, 'orca'), `${id} in Orca`)
  }
  for (const id of ['prusa-mk4s', 'prusa-mk3s', 'prusa-core-one', 'prusa-xl', 'prusa-mini']) {
    assert.ok(findPrinter(id, 'orca'), `${id} in Orca`)
    assert.ok(findPrinter(id, 'prusa'), `${id} in PrusaSlicer`)
  }
  for (const id of ['creality-k1c', 'creality-k2-plus', 'creality-ender-3-v3', 'elegoo-centauri-carbon']) {
    assert.ok(findPrinter(id, 'orca'), `${id} in Orca`)
  }
  // Every slicer printer has a 0.4 mm (or at least one) preset and a real bed.
  for (const slicer of ['orca', 'bambu'] as const) {
    for (const p of printersFor(slicer)) {
      assert.ok(p.nozzles.length, `${p.id} has presets`)
      assert.ok(p.bed[0] > 0 && p.bed[1] > 0 && p.height > 0, `${p.id} has a bed`)
    }
  }
}

/** Presets named their own way, and beds that don't start at 0,0 (Snapmaker U1). */
function testSnapmakerU1Preset() {
  const u1 = findPrinter('snapmaker-u1', 'orca')!
  assert.ok(u1)
  assert.equal(u1.brand, 'Snapmaker')
  assert.equal(printerPresetName(u1, 0.4), 'Snapmaker U1 (0.4 nozzle)')
  assert.equal(printerPresetName(u1, 0.6), 'Snapmaker U1 (0.6 nozzle)')
  const s = bbsPrinterSettings(u1, 0.4, 4)
  assert.equal(s.printer_settings_id, 'Snapmaker U1 (0.4 nozzle)')
  assert.equal(s.printer_model, 'Snapmaker U1')
  assert.deepEqual(s.printable_area, ['0.5x1', '270.5x1', '270.5x271', '0.5x271'])
  assert.equal(s.printable_height, '270.05')
  assert.deepEqual(u1.origin, [0.5, 1])
  assert.deepEqual(u1.bed, [270, 270])
  assert.deepEqual(bedCenter(u1, 'orca'), [135.5, 136])
}

function testPlacementOnPrinterBed() {
  const geometry = new THREE.BoxGeometry(10, 10, 10)
  const mini = findPrinter('bambu-lab-a1-mini', 'orca')!
  const files = unzipSync(
    package3mf({ objectName: 'Cube', parts: [{ name: 'Cube', extruder: 1, geometry }], slicer: 'orca', printer: mini }),
  )
  const model = strFromU8(files['3D/3dmodel.model'])
  // 180 mm bed: centered at 90,90 and sat on the plate.
  assert.match(model, /transform="1 0 0 0 1 0 0 0 1 90 90 5"/)
  geometry.dispose()
}

function testPrintSpinTurnsTheExport() {
  // A 10 × 20 box turned a quarter lies 20 mm wide, and a corner at +X +Y goes to -X +Y.
  const geometry = new THREE.BoxGeometry(10, 20, 30)
  const files = unzipSync(
    package3mf({
      objectName: 'Box',
      parts: [{ name: 'Box', extruder: 1, geometry }],
      slicer: 'orca',
      printSpin: 90,
    }),
  )
  const model = strFromU8(files['3D/3dmodel.model'])
  const xs = [...model.matchAll(/<vertex x="([^"]*)"/g)].map((m) => Number(m[1]))
  const width = Math.max(...xs) - Math.min(...xs)
  assert.ok(Math.abs(width - 20) < 1e-3, `turned box is 20 mm wide, got ${width}`)
  const turned = new THREE.Vector3(1, 1, 0).applyQuaternion(printRotation(null, 90))
  assert.ok(turned.distanceTo(new THREE.Vector3(-1, 1, 0)) < 1e-6, 'counterclockwise from above')
  geometry.dispose()
}

function testPrintUpTurnsTheExport() {
  // 10 × 20 × 30 box: with +X facing up it lies 10 mm tall on the bed.
  const geometry = new THREE.BoxGeometry(10, 20, 30)
  const files = unzipSync(
    package3mf({
      objectName: 'Box',
      parts: [{ name: 'Box', extruder: 1, geometry }],
      slicer: 'orca',
      printUp: [1, 0, 0],
    }),
  )
  const model = strFromU8(files['3D/3dmodel.model'])
  const zs = [...model.matchAll(/<vertex x="[^"]*" y="[^"]*" z="([^"]*)"/g)].map((m) => Number(m[1]))
  assert.ok(zs.length > 0)
  const height = Math.max(...zs) - Math.min(...zs)
  assert.ok(Math.abs(height - 10) < 1e-3, `turned box is 10 mm tall, got ${height}`)
  geometry.dispose()
}

/**
 * Snapmaker Orca's reading of `mixed_filament_definitions`, cut down from its
 * MixedFilamentManager (load_custom_entries, mixed_index_from_filament_id):
 * mixes are numbered after the physical filaments, counting enabled rows that
 * aren't deleted, in order; a row naming a filament past the physical ones is
 * dropped.
 */
function snapmakerVirtualFilaments(definitions: string, physicalCount: number) {
  const out: { a: number; b: number; percentB: number; ids: number[]; weights: number[]; mode: number }[] = []
  for (const row of definitions.split(';').filter(Boolean)) {
    const t = row.split(',')
    const [a, b, enabled, , mix] = t.slice(0, 5).map(Number)
    assert.ok(Number.isInteger(a) && Number.isInteger(b) && a > 0 && b > 0, `row ${row}`)
    const tag = (k: string) => t.slice(5).find((x) => x.startsWith(k))?.slice(k.length) ?? ''
    const g = tag('g')
    const ids = g.includes('/') ? g.split('/').map(Number) : [...g].map(Number)
    const w = tag('w')
    const deleted = tag('d') === '1'
    if (a > physicalCount || b > physicalCount || a === b) continue
    if (ids.some((id) => id > physicalCount)) continue
    if (!enabled || deleted) continue
    out.push({
      a,
      b,
      percentB: mix!,
      ids,
      weights: w ? w.split('/').map(Number) : [],
      mode: Number(tag('m')),
    })
  }
  return out
}

function testSnapmakerMixedDefinitions() {
  const mixes = [
    sampleMix({
      id: 'm01',
      color: '#888888',
      isPure: false,
      components: [
        { filamentIndex: 0, ratio: 0.625 },
        { filamentIndex: 1, ratio: 0.375 },
      ],
    }),
    sampleMix({
      id: 'm012',
      color: '#777777',
      isPure: false,
      components: [
        { filamentIndex: 0, ratio: 0.5 },
        { filamentIndex: 1, ratio: 0.25 },
        { filamentIndex: 2, ratio: 0.25 },
      ],
    }),
    sampleMix({
      id: 'm23',
      color: '#666666',
      isPure: false,
      components: [
        { filamentIndex: 2, ratio: 1 / 3 },
        { filamentIndex: 3, ratio: 2 / 3 },
      ],
    }),
  ]
  const defs = buildSnapmakerMixedDefinitions(4, mixes)
  const rows = defs.split(';')
  // Snapmaker Orca's own six 50/50 pairs, deleted, then the three mixes.
  assert.equal(rows.length, 6 + 3)
  for (const r of rows.slice(0, 6)) assert.match(r, /^\d,\d,0,0,50,.*,d1,o1,/)
  // Every row has a stable id of its own.
  const uids = rows.map((r) => r.match(/,u(\d+)/)?.[1])
  assert.equal(new Set(uids).size, rows.length)

  // Filament 5 is the first mix, 6 the second, 7 the third: the slots the
  // parts are given (physical filaments first, then mixes in order).
  const virt = snapmakerVirtualFilaments(defs, 4)
  assert.equal(virt.length, 3)
  assert.deepEqual([virt[0]!.a, virt[0]!.b, virt[0]!.percentB, virt[0]!.mode], [1, 2, 38, 2])
  assert.deepEqual(virt[0]!.ids, [1, 2])
  assert.deepEqual([virt[1]!.ids, virt[1]!.weights, virt[1]!.mode], [[1, 2, 3], [2, 1, 1], 0])
  assert.deepEqual([virt[2]!.a, virt[2]!.b, virt[2]!.percentB], [3, 4, 67])
  assert.match(rows[6]!, /,cm2$/)

  // Ten or more filaments: ids separated by '/'.
  const wide = buildSnapmakerMixedDefinitions(12, [
    sampleMix({
      id: 'w',
      color: '#555555',
      isPure: false,
      components: [
        { filamentIndex: 1, ratio: 1 / 3 },
        { filamentIndex: 9, ratio: 1 / 3 },
        { filamentIndex: 11, ratio: 1 / 3 },
      ],
    }),
  ])
  const wideVirt = snapmakerVirtualFilaments(wide, 12)
  assert.deepEqual([wideVirt[0]!.ids, wideVirt[0]!.weights], [[2, 10, 12], [1, 1, 1]])
}

/** Snapmaker Orca: physical filaments only in the filament lists; mixes as its own definitions. */
function testSnapmakerProjectSettings() {
  const filaments: Filament[] = [
    { id: 'a', name: 'White', color: '#F2F2F0', source: 'manual' },
    { id: 'b', name: 'Cyan', color: '#00A0E0', source: 'manual', material: 'PETG' },
    { id: 'c', name: 'Magenta', color: '#D0006F', source: 'manual' },
  ]
  const slots = [
    sampleMix({ id: 'p0', color: '#F2F2F0' }),
    sampleMix({ id: 'p1', color: '#00A0E0', components: [{ filamentIndex: 1, ratio: 1 }] }),
    sampleMix({ id: 'p2', color: '#D0006F', components: [{ filamentIndex: 2, ratio: 1 }] }),
    sampleMix({
      id: 'm12',
      color: '#6050A0',
      isPure: false,
      components: [
        { filamentIndex: 1, ratio: 0.5 },
        { filamentIndex: 2, ratio: 0.5 },
      ],
    }),
  ]
  const u1 = findPrinter('snapmaker-u1', 'snapmaker')!
  assert.ok(u1, 'Snapmaker Orca lists the U1')
  const s = buildBbsProjectSettings(filaments, slots, 'snapmaker', u1, 0.4)
  assert.deepEqual(s.filament_colour, ['#F2F2F0', '#00A0E0', '#D0006F'])
  assert.deepEqual(s.filament_type, ['PLA', 'PETG', 'PLA'])
  assert.deepEqual(s.filament_settings_id, ['Generic PLA', 'Generic PETG', 'Generic PLA'])
  // The Orca / Bambu mix slots would read as more physical filaments here.
  assert.equal(s.filament_is_mixed, undefined)
  assert.equal(s.filament_mixed_components, undefined)
  const virt = snapmakerVirtualFilaments(s.mixed_filament_definitions as string, 3)
  assert.deepEqual(virt.map((v) => [v.a, v.b, v.percentB]), [[2, 3, 50]])
  assert.equal(s.printer_settings_id, 'Snapmaker U1 (0.4 nozzle)')
  assert.equal((s.different_settings_to_system as string[]).length, 3 + 2)
  // A named process preset keeps the prime tower and speeds; only the layer heights are ours.
  assert.equal(s.print_settings_id, '0.20mm Standard @Snapmaker U1 (0.4 nozzle)')
  assert.equal(s.layer_height, '0.2')
  assert.equal(s.initial_layer_print_height, '0.2')
  assert.equal((s.different_settings_to_system as string[])[0], 'layer_height;initial_layer_print_height')
  const fine = buildBbsProjectSettings(filaments, slots, 'snapmaker', u1, 0.6, 0.12)
  assert.equal(fine.print_settings_id, '0.30 Standard @Snapmaker U1 (0.6 nozzle)')
  assert.equal(fine.layer_height, '0.12')

  // Orca keeps its preset's own first layer.
  const orca = buildBbsProjectSettings(filaments, slots, 'orca', findPrinter('snapmaker-u1', 'orca'), 0.4, 0.16)
  assert.equal(orca.print_settings_id, '0.20 Standard @Snapmaker U1 (0.4 nozzle)')
  assert.equal(orca.layer_height, '0.16')
  assert.equal(orca.initial_layer_print_height, undefined)
  assert.equal((orca.different_settings_to_system as string[])[0], 'layer_height')
  assert.equal(buildBbsProjectSettings(filaments, slots, 'orca').print_settings_id, undefined)

  // Mixes before a physical filament would number the parts wrongly.
  assert.throws(() => buildBbsProjectSettings(filaments, [slots[3]!, ...slots.slice(0, 3)], 'snapmaker'))

  assert.equal(slicerSlotLimit('snapmaker'), 64)
  assert.equal(slicerSlotLimit('orca'), 16)
}

/** Snapmaker Orca opens the 3MF as a project only for its own (or Bambu's) Application tag. */
function testSnapmakerApplicationTag() {
  const geometry = new THREE.BoxGeometry(10, 10, 10)
  const files = unzipSync(
    package3mf({ objectName: 'Cube', parts: [{ name: 'Cube', extruder: 5, geometry }], slicer: 'snapmaker' }),
  )
  const model = strFromU8(files['3D/3dmodel.model'])
  assert.match(model, /<metadata name="Application">Snapmaker_Orca-\d+\.\d+\.\d+<\/metadata>/)
  assert.doesNotMatch(model, /OrcaSlicer-/)
  assert.match(strFromU8(files['Metadata/model_settings.config']), /key="extruder" value="5"/)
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

const slotFilaments: Filament[] = [
  { id: 'w', name: 'White', color: '#F2F2F0', source: 'manual' },
  { id: 'r', name: 'Red', color: '#C81E1E', source: 'manual' },
  { id: 'b', name: 'Blue', color: '#1E3CC8', source: 'manual' },
]
const slotPaletteMixes = buildFilamentMixPalette(slotFilaments, MIX_CANDIDATE_LIMIT).filter((m) => !m.isPure)

/** A stack layer whose cells print `mixes[mixIndex]` at the given alpha. */
function slotLayer(mixes: FilamentMix[], cells: ([number, number] | null)[]): ResolvedStackLayer {
  return {
    mixes,
    cells: cells.map((c) => (c ? ({ mixIndex: c[0], alpha: c[1] } as StackLayerCell) : null)),
  } as unknown as ResolvedStackLayer
}

const slotIds = (slots: FilamentMix[]) => slots.map((m) => m.id)

function testSlotsPhysicalFilamentsFirst() {
  // Every physical filament gets a slot, in filament order, even unused:
  // filament i must be slot i + 1 for the object filament and the bbs recipes.
  const [m] = slotPaletteMixes
  const slots = resolveExportMixSlots(slotFilaments, [slotLayer([m], [[0, 255]])])
  assert.equal(slots.length, 4)
  slots.slice(0, 3).forEach((s, i) => {
    assert.equal(s.isPure, true)
    assert.deepEqual(s.components, [{ filamentIndex: i, ratio: 1 }])
  })
  assert.equal(slots[3].id, m.id)
  assert.deepEqual(resolveExportMixSlots([], []), [])
  assert.equal(resolveExportMixSlots(slotFilaments, []).length, 3)
}

function testSlotsOnlyMixesAPrintedCellUses() {
  const [used, faint, unused] = slotPaletteMixes
  const layer = slotLayer([used, faint, unused], [[0, 255], [1, 23], null, [0, 24]])
  // `faint` only covers a cell below the print alpha (24); `unused` none.
  assert.deepEqual(slotIds(resolveExportMixSlots(slotFilaments, [layer])).slice(3), [used.id])
}

function testSlotsMixesInPaletteOrderOnce() {
  const [first, second, third] = slotPaletteMixes
  // Layers list them out of order, and two layers share one: palette order, once each.
  const a = slotLayer([third, first], [[0, 255], [1, 255]])
  const b = slotLayer([second, third], [[0, 255], [1, 255]])
  assert.deepEqual(slotIds(resolveExportMixSlots(slotFilaments, [a, b])).slice(3), [
    first.id,
    second.id,
    third.id,
  ])
}

function testSlotsPinnedMixAfterPalette() {
  // A pinned color not in the palette comes after every palette mix.
  const [palette] = slotPaletteMixes
  const pinned: FilamentMix = {
    id: 'pin:0:0.1234|2:0.8766',
    color: '#334455',
    apparentColor: '#334455',
    components: [
      { filamentIndex: 0, ratio: 0.1234 },
      { filamentIndex: 2, ratio: 0.8766 },
    ],
    isPure: false,
  }
  const layer = slotLayer([pinned, palette], [[0, 255], [1, 255]])
  assert.deepEqual(slotIds(resolveExportMixSlots(slotFilaments, [layer])).slice(3), [palette.id, pinned.id])
}

const tests: [string, () => void][] = [
  ['slotsPhysicalFilamentsFirst', testSlotsPhysicalFilamentsFirst],
  ['slotsOnlyMixesAPrintedCellUses', testSlotsOnlyMixesAPrintedCellUses],
  ['slotsMixesInPaletteOrderOnce', testSlotsMixesInPaletteOrderOnce],
  ['slotsPinnedMixAfterPalette', testSlotsPinnedMixAfterPalette],
  ['printerOverflow', testPrinterOverflow],
  ['bbsPrinterPreset', testBbsPrinterPreset],
  ['slicerFilamentType', testSlicerFilamentType],
  ['bbsFilamentMaterialBrandTd', testBbsFilamentMaterialBrandTd],
  ['printerCatalogKeepsIds', testPrinterCatalogKeepsIds],
  ['snapmakerU1Preset', testSnapmakerU1Preset],
  ['snapmakerMixedDefinitions', testSnapmakerMixedDefinitions],
  ['snapmakerProjectSettings', testSnapmakerProjectSettings],
  ['snapmakerApplicationTag', testSnapmakerApplicationTag],
  ['placementOnPrinterBed', testPlacementOnPrinterBed],
  ['printSpinTurnsTheExport', testPrintSpinTurnsTheExport],
  ['printUpTurnsTheExport', testPrintUpTurnsTheExport],
  ['insetPartFollowsBase', testInsetPartFollowsBase],
  ['filamentColorHex', testFilamentColorHex],
  ['prusaModelConfig', testPrusaModelConfig],
  ['namesStayValidXml', testNamesStayValidXml],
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
