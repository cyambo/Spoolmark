import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import Ajv2020Module from 'ajv/dist/2020.js'
import {
  CHANGE_SECONDS_KEY,
  FILAMENT_KEY,
  NOZZLE_KEY,
  OBJECT_FILAMENT_KEY,
  PRINTER_KEY,
  SLICER_KEY,
  STAMP_GROUP_KEY,
  AUTO_ALIGN_KEY,
} from '../hooks/appSettingsStorage'
import type { Filament } from '../types'
import { CUSTOM_PRINTERS_KEY } from './customPrinters'
import { IMAGE_PRESETS_KEY, loadImagePresets } from './imagePresets'
import { MY_FILAMENTS_KEY } from './myFilaments'
import {
  GOOGLE_FONTS_KEY,
  HIDDEN_SLICERS_KEY,
  hiddenSlicers,
  THEME_KEY,
} from './preferences'
import { SAVED_PRINTERS_KEY } from './savedPrinters'
import { COLLAPSED_SIDEBARS_KEY, OPEN_SECTIONS_KEY, SIDEBAR_WIDTHS_KEY, WELCOME_SEEN_KEY } from './layoutKeys'
import { TOUR_SEEN_KEY } from './tourSeen'
import { TAG_READER_PORT_KEY } from './tagScanner'
import {
  applyBrowserLayout,
  applyBrowserPreferences,
  BACKED_UP_KEYS,
  describeRestore,
  parseSettingsBackup,
  pickGroups,
  readSettings,
  readSettingsFile,
  serializeSettings,
  settingsFileName,
  settingsToJson,
  SETTINGS_FORMAT,
} from './settingsBackup'

const docs = new URL('../../docs/', import.meta.url)
const readJson = (name: string) => JSON.parse(readFileSync(new URL(name, docs), 'utf8')) as Record<string, unknown>
// ajv is CommonJS: under tsx its class may arrive as the module or as its default.
const Ajv2020 = ((Ajv2020Module as unknown as { default?: unknown }).default ??
  Ajv2020Module) as typeof Ajv2020Module
const ajv = new Ajv2020({ allErrors: true, strict: true })
ajv.addSchema(readJson('project-format.schema.json'))
const validate = ajv.compile(readJson('settings-backup.schema.json'))
const errors = () => (validate.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message}`).join('\n')

function memoryStorage(entries: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(entries))
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, String(v)),
  }
}

const white: Filament = { id: 'w', name: 'White', color: '#FFFFFF', source: 'manual', td: 4.2 }
const black: Filament = { id: 'k', name: 'Black', color: '#000000', source: 'td1s', td: 0.5, brand: 'Elegoo' }
const red: Filament = { id: 'r', name: 'Red', color: '#CC0000', source: 'manual' }
const silk: Filament = { id: 's', name: 'Silk Gold', color: '#D4AF37', source: 'filamentcolors', td: 3.4, tdApprox: true, material: 'Silk PLA' }

/** A browser someone has set up. */
function setUpBrowser(): Storage {
  return memoryStorage({
    [THEME_KEY]: 'dark',
    [GOOGLE_FONTS_KEY]: 'off',
    [HIDDEN_SLICERS_KEY]: JSON.stringify(['prusa']),
    [STAMP_GROUP_KEY]: 'merge',
    [AUTO_ALIGN_KEY]: '0',
    [SLICER_KEY]: 'bambu',
    [PRINTER_KEY]: JSON.stringify({ bambu: 'custom-1' }),
    [NOZZLE_KEY]: '0.6',
    [CHANGE_SECONDS_KEY]: '75',
    [CUSTOM_PRINTERS_KEY]: JSON.stringify([{ id: 'custom-1', name: 'Shop Voron', bed: [300, 300], height: 280, filaments: 4 }]),
    [SAVED_PRINTERS_KEY]: JSON.stringify([
      { id: 'p1', name: 'Shop', slicerTarget: 'bambu', printerId: 'custom-1', nozzleMm: 0.6 },
    ]),
    [FILAMENT_KEY]: JSON.stringify([white, black, red]),
    [OBJECT_FILAMENT_KEY]: 'k',
    [MY_FILAMENTS_KEY]: JSON.stringify([white, silk]),
    [TAG_READER_PORT_KEY]: JSON.stringify({ usbVendorId: 1659, usbProductId: 8963 }),
    [IMAGE_PRESETS_KEY]: JSON.stringify([{ id: 'ip1', name: 'Beach', adjust: { warmth: 30, fade: 10 } }]),
    [TOUR_SEEN_KEY]: '1',
    [WELCOME_SEEN_KEY]: '1',
    [SIDEBAR_WIDTHS_KEY]: JSON.stringify({ left: 300, right: 420 }),
    [COLLAPSED_SIDEBARS_KEY]: JSON.stringify({ left: true, right: false }),
    [OPEN_SECTIONS_KEY]: JSON.stringify({ system: true, export: false }),
    // Not a setting: the autosave key of another app on the same site.
    'other-app': 'x',
  })
}

const meta = { spoolmarkVersion: '0.1.0+abc1234', savedAt: new Date('2026-12-20T21:00:00Z') }

// Back up: every group, as this browser has it, in a file that passes the schema.
{
  const settings = readSettings(setUpBrowser())
  assert.deepEqual(settings.preferences, {
    theme: 'dark',
    googleFonts: false,
    hiddenSlicers: ['prusa'],
    stampGrouping: 'merge',
    autoAlign: false,
    tagReaderPort: { usbVendorId: 1659, usbProductId: 8963 },
    imagePresets: [{ id: 'ip1', name: 'Beach', adjust: { warmth: 30, fade: 10 } }],
  })
  assert.equal(settings.printer.slicer, 'bambu')
  assert.equal(settings.printer.nozzleMm, 0.6)
  assert.equal(settings.printer.changeSeconds, 75)
  assert.equal(settings.printer.customPrinters[0]!.name, 'Shop Voron')
  assert.deepEqual(settings.filaments.loaded.map((f) => f.name), ['White', 'Black', 'Red'])
  assert.equal(settings.filaments.objectFilamentId, 'k')
  assert.deepEqual(settings.myFilaments.map((f) => f.name), ['White', 'Silk Gold'])
  assert.deepEqual(settings.layout, {
    panelWidths: { left: 300, right: 420 },
    collapsedSidebars: { left: true, right: false },
    openPanels: { system: true, export: false },
    // Nothing stored: the Controls box starts collapsed.
    viewControlsHidden: true,
    keepAllFilaments: null,
    seen: { welcome: true, mobileNotice: false, setup: false, tour: true, filamentQuestion: false },
  })

  const file = settingsToJson(settings, meta)
  assert.equal(file.format, SETTINGS_FORMAT)
  assert.equal(file.version, '3.2')
  assert.equal(file.savedAt, '2026-12-20T21:00:00.000Z')
  assert.ok(validate(file), errors())
  const text = serializeSettings(settings, meta)
  assert.ok(!text.includes('other-app'))

  // A round trip through the file gives back the same settings.
  const { backup, info } = readSettingsFile(new TextEncoder().encode(text))
  assert.deepEqual(backup, settings)
  assert.equal(info.spoolmarkVersion, '0.1.0+abc1234')
  assert.equal(info.savedAt?.toISOString(), '2026-12-20T21:00:00.000Z')
  // A fresh browser's defaults pass the schema too, and come back the same.
  const fresh = readSettings(memoryStorage())
  assert.equal(fresh.printer.changeSeconds, null)
  assert.ok(validate(settingsToJson(fresh, meta)), errors())
  assert.deepEqual(readSettingsFile(new TextEncoder().encode(serializeSettings(fresh, meta))).backup, fresh)
}

// A 2.2 backup still restores, seconds per change and all; 3.0 and 3.1 had none.
{
  const old = { format: SETTINGS_FORMAT, version: '2.2', printer: { nozzleMm: 0.6, changeSeconds: 75 } }
  assert.ok(validate(old), errors())
  assert.deepEqual(parseSettingsBackup(old).backup.printer, { nozzleMm: 0.6, changeSeconds: 75 })
  assert.ok(!validate({ ...old, version: '3.0' }))
  assert.ok(!validate({ ...old, version: '3.1' }))
  assert.ok(validate({ ...old, version: '3.2' }), errors())
}

// A 3.0 backup has no hidden sidebars: restoring it leaves them as they are.
{
  const old = { format: SETTINGS_FORMAT, version: '3.0', layout: { viewControlsHidden: true } }
  assert.ok(validate(old), errors())
  assert.equal(parseSettingsBackup(old).backup.layout?.collapsedSidebars, undefined)
  const layout = { collapsedSidebars: { left: true, right: true } }
  const hidden = { format: SETTINGS_FORMAT, version: '3.0', layout }
  assert.ok(!validate(hidden), 'hidden sidebars came in 3.1')
  assert.ok(validate({ format: SETTINGS_FORMAT, version: '3.1', layout }), errors())
}

// A 3.1 backup doesn't say whether the filament question was answered.
{
  const layout = { seen: { tour: true, filamentQuestion: true } }
  assert.ok(!validate({ format: SETTINGS_FORMAT, version: '3.1', layout }), 'the question came in 3.2')
  assert.ok(validate({ format: SETTINGS_FORMAT, version: '3.2', layout }), errors())
  assert.deepEqual(parseSettingsBackup({ format: SETTINGS_FORMAT, version: '3.1', layout: { seen: { tour: true } } }).backup.layout?.seen, { tour: true })
}

// The file name carries the local date.
assert.equal(settingsFileName(new Date(2026, 0, 5, 9, 30)), 'spoolmark-settings-2026-01-05.json')

// Reading: not a backup, a damaged one, or a newer major version is refused with a message.
{
  assert.throws(() => readSettingsFile(new TextEncoder().encode('not json')), /isn’t readable JSON/)
  assert.throws(() => parseSettingsBackup({ format: 'spoolmark-filaments', version: '1.0' }), /Not a Spoolmark settings backup/)
  assert.throws(() => parseSettingsBackup([]), /Not a Spoolmark settings backup/)
  assert.throws(() => parseSettingsBackup({ format: SETTINGS_FORMAT, version: '4.0' }), /newer version of Spoolmark/)
  assert.throws(() => parseSettingsBackup({ format: SETTINGS_FORMAT, version: 'one' }), /Unsupported/)
  assert.throws(() => parseSettingsBackup({ format: SETTINGS_FORMAT, version: '1.0', printer: [] }), /printer is not an object/)
  assert.throws(() => parseSettingsBackup({ format: SETTINGS_FORMAT, version: '1.0', myFilaments: {} }), /not a list/)
  // A byte-order mark is fine.
  const bom = new TextEncoder().encode(`\uFEFF${JSON.stringify({ format: SETTINGS_FORMAT, version: '1.0' })}`)
  assert.deepEqual(readSettingsFile(bom).backup, {})
}

// Reading: a later minor version opens, unknown fields are ignored, and a
// field Spoolmark can't use is left out, so that setting stays as it is.
{
  const { backup } = parseSettingsBackup({
    format: SETTINGS_FORMAT,
    version: '1.3',
    futureGroup: { x: 1 },
    preferences: { theme: 'purple', googleFonts: true, hiddenSlicers: ['orca', 'bambu', 'snapmaker', 'prusa'], ink: 'yes' },
    printer: { nozzleMm: 0.5, layerHeightMm: 9, changeSeconds: null, slicer: 'cura', savedPrinters: [{ name: '' }] },
    filaments: { loaded: [white], objectFilamentId: 7 },
  })
  assert.deepEqual(backup.preferences, { googleFonts: true })
  // One filament isn't a usable list.
  assert.deepEqual(backup.filaments, {})
  assert.equal(backup.myFilaments, undefined)
}

// The example in docs/settings-backup.md passes the schema and reads back whole.
{
  const md = readFileSync(new URL('settings-backup.md', docs), 'utf8')
  const example = JSON.parse(/```json\n([\s\S]*?)\n```/.exec(md)![1]!) as Record<string, unknown>
  assert.ok(validate(example), errors())
  const { backup } = parseSettingsBackup(example)
  assert.equal(backup.printer?.printers?.bambu, 'bambu-lab-x1-carbon')
  assert.equal(backup.filaments?.loaded?.length, 2)
  assert.equal(backup.layout?.seen?.tour, true)
}

// The schema: 1.0, 1.1, 2.0, 2.1 and 2.2 are closed, later minors may add fields, every group is optional.
{
  const base = { format: SETTINGS_FORMAT, version: '1.0' }
  assert.ok(validate(base), errors())
  assert.ok(!validate({ ...base, preferences: { ink: true } }))
  assert.ok(!validate({ ...base, extra: 1 }))
  const presets = { imagePresets: [{ id: 'a', name: 'Beach', adjust: { warmth: 30 } }] }
  assert.ok(!validate({ ...base, preferences: presets }), 'image presets came in 1.1')
  assert.ok(validate({ ...base, version: '1.1', preferences: presets }), errors())
  assert.ok(!validate({ ...base, version: '1.1', extra: 1 }))
  assert.ok(!validate({ ...base, version: '1.1', preferences: { imagePresets: [{ name: '', adjust: {} }] } }))
  assert.ok(!validate({ ...base, version: '1.1', preferences: { imagePresets: [{ name: 'Hot', adjust: { warmth: 300 } }] } }))
  assert.ok(validate({ ...base, version: '1.2', extra: 1, preferences: { ink: true } }), errors())
  const switches = { td1s: true, tagReader: false }
  assert.ok(validate({ ...base, version: '1.1', preferences: switches }), errors())
  assert.ok(!validate({ ...base, version: '2.0', preferences: switches }), 'the scan switches went in 2.0')
  const layered = {
    savedPrinters: [{ name: 'A', slicerTarget: 'orca', printerId: 'x', nozzleMm: 0.4, layerHeightMm: 0.12 }],
  }
  assert.ok(!validate({ ...base, version: '2.0', printer: layered }), 'saved layer height came in 2.1')
  assert.ok(!validate({ ...base, version: '2.1', preferences: { autoAlign: false } }), 'auto align came in 2.2')
  assert.ok(validate({ ...base, version: '2.2', preferences: { autoAlign: false } }), errors())
  assert.ok(validate({ ...base, version: '2.1', printer: layered }), errors())
  assert.ok(!validate({ ...base, preferences: { hiddenSlicers: ['orca', 'bambu', 'snapmaker', 'prusa'] } }))
  assert.ok(!validate({ ...base, myFilaments: [{ color: '#FFFFFF' }] }))
}

// A 2.0 saved printer has no layer settings, and restores without them.
{
  const { backup } = parseSettingsBackup({
    format: SETTINGS_FORMAT,
    version: '2.0',
    printer: { savedPrinters: [{ id: 'a', name: 'Shop', slicerTarget: 'orca', printerId: 'x', nozzleMm: 0.4 }] },
  })
  assert.equal(backup.printer?.savedPrinters?.[0]?.layerHeightMm, undefined)
  assert.equal(backup.printer?.savedPrinters?.[0]?.mixSublayers, undefined)
}

// A 1.x backup still restores: the removed scan switches are skipped.
{
  const { backup } = parseSettingsBackup({
    format: SETTINGS_FORMAT,
    version: '1.1',
    preferences: { theme: 'dark', td1s: true, tagReader: true },
  })
  assert.deepEqual(backup.preferences, { theme: 'dark' })
}

// A 2.1 backup has no Auto align: restoring it leaves the choice alone.
{
  const { backup } = parseSettingsBackup({ format: SETTINGS_FORMAT, version: '2.1', preferences: { theme: 'dark' } })
  assert.equal(backup.preferences?.autoAlign, undefined)
}

// Restore: what each group would change, from a fresh browser.
{
  const backup = readSettings(setUpBrowser())
  const now = readSettings(memoryStorage())
  const groups = describeRestore(now, backup)
  assert.deepEqual(groups.map((g) => g.group), ['preferences', 'printer', 'filaments', 'myFilaments', 'layout'])
  const prefs = groups[0]!.changes
  assert.ok(prefs.includes('Theme: Auto → Dark'), prefs.join('\n'))
  assert.ok(prefs.includes('Allow Google Fonts: on → off'))
  assert.ok(prefs.includes('Hidden slicers: none → PrusaSlicer'))
  assert.ok(prefs.includes('After stamping copies: ask → always merge'))
  const printer = groups[1]!.changes
  assert.ok(printer.includes('Slicer: Orca Slicer → Bambu Studio'), printer.join('\n'))
  assert.ok(printer.includes('Printer for Bambu Studio: none → Shop Voron'), printer.join('\n'))
  assert.ok(printer.includes('Nozzle: 0.4 mm → 0.6 mm'))
  assert.ok(printer.includes('Seconds per change: typical for the setup → 75 s'))
  assert.ok(printer.includes('Saved printers: none → Shop'))
  assert.ok(printer.includes('Custom printers: none → Shop Voron'))
  const filaments = groups[2]!.changes
  assert.ok(filaments.some((c) => c.endsWith('→ White, Black, Red')), filaments.join('\n'))
  assert.ok(filaments.includes('Object filament: White → Black'), filaments.join('\n'))
  assert.deepEqual(groups[3]!.changes, ["Replaces your 0 spools with the backup's 2 spools", '2 new'])
  assert.ok(prefs.includes("NFC tag reader's USB port: none → the backup’s reader"), prefs.join('\n'))
  assert.ok(prefs.includes('Image presets: none → Beach'), prefs.join('\n'))
  assert.deepEqual(groups[4]!.changes, [
    'Sidebar widths: the defaults → 300 and 420 px',
    'Sidebars: both shown → left hidden',
    'Open and folded panels: different for 2 panels',
    'Welcome notice: not seen yet → seen',
    'Tour: not seen yet → seen',
  ])
}

// Restore: the same settings change nothing; My filaments says what it would add, change and remove.
{
  const settings = readSettings(setUpBrowser())
  assert.ok(describeRestore(settings, settings).every((g) => g.changes.length === 0))
  const changed = describeRestore(settings, {
    myFilaments: [{ ...white, id: 'other', td: 1 }, black],
  })
  assert.deepEqual(changed, [
    {
      group: 'myFilaments',
      name: 'My filaments',
      changes: [
        "Replaces your 2 spools with the backup's 2 spools",
        '1 new, 1 with other details, 1 of yours not in the backup, which would be removed',
      ],
    },
  ])
  // A group the file doesn't hold isn't listed.
  assert.deepEqual(describeRestore(settings, {}), [])
}

// Restore: only the ticked groups are applied.
{
  const backup = readSettings(setUpBrowser())
  const picked = pickGroups(backup, new Set(['printer', 'myFilaments'] as const))
  assert.deepEqual(Object.keys(picked), ['printer', 'myFilaments'])
  assert.deepEqual(pickGroups({ printer: {} }, new Set(['preferences'] as const)), {})
}

// Restore: the browser preferences are written where Preferences… keeps them.
{
  const storage = memoryStorage()
  applyBrowserPreferences({ googleFonts: false, hiddenSlicers: ['snapmaker'] }, storage)
  assert.equal(storage.getItem(GOOGLE_FONTS_KEY), 'off')
  assert.deepEqual(hiddenSlicers(storage), ['snapmaker'])
  applyBrowserPreferences({ googleFonts: true, hiddenSlicers: [] }, storage)
  assert.equal(storage.getItem(GOOGLE_FONTS_KEY), null)
  assert.equal(storage.getItem(HIDDEN_SLICERS_KEY), null)
}

// Restore: the layout and notices are written where the components read them.
{
  const storage = memoryStorage({ [TOUR_SEEN_KEY]: '1' })
  applyBrowserLayout(
    { panelWidths: { left: 280, right: 400 }, openPanels: { system: false }, viewControlsHidden: true, seen: { welcome: true, tour: false } },
    storage,
  )
  assert.equal(storage.getItem(SIDEBAR_WIDTHS_KEY), '{"left":280,"right":400}')
  assert.equal(storage.getItem(OPEN_SECTIONS_KEY), '{"system":false}')
  assert.equal(storage.getItem(WELCOME_SEEN_KEY), '1')
  assert.equal(storage.getItem(TOUR_SEEN_KEY), null)
  const layout = readSettings(storage).layout
  assert.equal(layout.viewControlsHidden, true)
  // Opened once: the key says so, and it reads back as shown.
  assert.equal(readSettings(memoryStorage({ 'spoolmark.viewControlsHidden': '0' })).layout.viewControlsHidden, false)
  applyBrowserPreferences({ tagReaderPort: null }, storage)
  assert.equal(storage.getItem(TAG_READER_PORT_KEY), null)
}

// Restore: saved image presets go back where the Edit image dialog reads them.
{
  const storage = memoryStorage()
  const { backup } = parseSettingsBackup({
    format: SETTINGS_FORMAT,
    version: '1.1',
    preferences: { imagePresets: [{ id: 'a', name: 'Beach', adjust: { warmth: 30 } }, { name: 'Empty', adjust: {} }] },
  })
  assert.deepEqual(backup.preferences?.imagePresets?.map((p) => p.name), ['Beach'], 'an all-zero preset is dropped')
  applyBrowserPreferences(backup.preferences!, storage)
  assert.deepEqual(loadImagePresets(storage).map((p) => p.adjust), [{ warmth: 30 }])
  applyBrowserPreferences({ imagePresets: [] }, storage)
  assert.equal(storage.getItem(IMAGE_PRESETS_KEY), null)
  // A 1.0 backup has none, and leaves the presets as they are.
  assert.equal(parseSettingsBackup({ format: SETTINGS_FORMAT, version: '1.0', preferences: {} }).backup.preferences?.imagePresets, undefined)
}

// Every key the app keeps in localStorage is in a backup. A new one fails
// here until it is added to a group in settingsBackup.ts (or listed below as
// not a storage key).
{
  const NOT_STORAGE_KEYS = new Set([
    'spoolmark-settings', // the backup's own format name
    'spoolmark.glb', // file names
    'spoolmark.3mf',
  ])
  const src = new URL('../', import.meta.url)
  const files: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = `${dir}/${name}`
      if (statSync(path).isDirectory()) walk(path)
      else if (/\.tsx?$/.test(name) && !name.includes('.test.')) files.push(path)
    }
  }
  walk(src.pathname.replace(/\/$/, ''))
  const found = new Set<string>()
  for (const file of files) {
    for (const m of readFileSync(file, 'utf8').matchAll(/['"`](spoolmark[-.][A-Za-z0-9-]+)['"`]/g)) found.add(m[1]!)
  }
  assert.ok(found.size > 20, `found only ${found.size} keys`)
  const missing = [...found].filter((k) => !BACKED_UP_KEYS.includes(k) && !NOT_STORAGE_KEYS.has(k))
  assert.deepEqual(missing, [], `Storage keys not in a settings backup: ${missing.join(', ')}`)
  // And every key it carries is one the app uses.
  for (const k of BACKED_UP_KEYS) assert.ok(found.has(k), k)
}

console.log('settingsBackup tests passed')

// A version that can't be made a string is still refused in words.
assert.throws(
  () => parseSettingsBackup({ format: 'spoolmark-settings', version: { toString: 1 } }),
  /Unsupported settings backup version/,
)
