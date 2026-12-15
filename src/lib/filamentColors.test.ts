import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  FILAMENTCOLORS_ATTRIBUTION,
  backfillLibraryTd,
  catalogFacets,
  topBrands,
  loadFilamentColorsCatalog,
  materialFamily,
  filamentColorsDisplayName,
  filterSnapshotSwatches,
  parseFilamentColorsSwatch,
  resetFilamentColorsSnapshotCache,
  swatchToFilament,
  type FilamentColorsSwatch,
} from './filamentColors'
import type { Filament } from '../types'

test('parseFilamentColorsSwatch normalizes hex and nested fields', () => {
  const s = parseFilamentColorsSwatch({
    id: 42,
    slug: 'prusa-orange',
    manufacturer: { name: 'Prusament' },
    color_name: 'Orange',
    filament_type: { name: 'PLA', parent_type: { name: 'PLA' } },
    hex_color: 'ff6600',
    td: 12,
  })
  assert.ok(s)
  assert.equal(s.hex, '#FF6600')
  assert.equal(s.manufacturer, 'Prusament')
  assert.equal(s.colorName, 'Orange')
  assert.equal(s.td, 12)
  assert.equal(s.url, 'https://filamentcolors.xyz/swatch/42/')
})

test('parseFilamentColorsSwatch rejects missing hex', () => {
  assert.equal(
    parseFilamentColorsSwatch({ id: 1, hex_color: 'not-a-color' }),
    null,
  )
})

test('swatchToFilament imports FilamentColors TD as approximate mm', () => {
  const filament = swatchToFilament({
    id: 7,
    slug: 'x',
    manufacturer: 'Bambu Lab',
    colorName: 'Basic Red',
    filamentType: 'PLA',
    hex: '#C12E1E',
    td: 2.8,
    url: 'https://filamentcolors.xyz/swatch/7/',
  })
  assert.equal(filament.source, 'filamentcolors')
  assert.equal(filament.color, '#C12E1E')
  assert.equal(filament.td, 2.8)
  assert.equal(filament.tdApprox, true)
  assert.equal(filament.libraryId, 7)
  assert.equal(filament.material, 'PLA')
  const petg = swatchToFilament({
    id: 8,
    slug: 'y',
    manufacturer: 'Polymaker',
    colorName: 'Blue',
    filamentType: 'PolyLite PETG',
    hex: '#1E3CC8',
    td: null,
    url: 'https://filamentcolors.xyz/swatch/8/',
  })
  assert.equal(petg.material, 'PETG')
  assert.equal(swatchToFilament({ ...{ id: 9, slug: 'z', manufacturer: 'X', colorName: 'Y', hex: '#111111', td: null, url: '' }, filamentType: 'Mystery' }).material, undefined)
  assert.equal(
    filamentColorsDisplayName({
      id: 7,
      slug: 'x',
      manufacturer: 'Bambu Lab',
      colorName: 'Basic Red',
      filamentType: 'PLA',
      hex: '#C12E1E',
      td: 55,
      url: 'https://filamentcolors.xyz/swatch/7/',
    }),
    'Bambu Lab Basic Red',
  )
})

test('filterSnapshotSwatches ranks brand+color matches', () => {
  const catalog: FilamentColorsSwatch[] = [
    {
      id: 1,
      slug: 'a',
      manufacturer: 'Bambu Lab',
      colorName: 'Basic Red',
      filamentType: 'PLA',
      hex: '#C12E1E',
      td: null,
      url: 'https://filamentcolors.xyz/swatch/1/',
    },
    {
      id: 2,
      slug: 'b',
      manufacturer: 'Polymaker',
      colorName: 'PolyTerra Red',
      filamentType: 'PLA',
      hex: '#AA0000',
      td: null,
      url: 'https://filamentcolors.xyz/swatch/2/',
    },
  ]
  const hits = filterSnapshotSwatches(catalog, 'bambu red', 10)
  assert.equal(hits.length, 1)
  assert.equal(hits[0].id, 1)
})

test('loadFilamentColorsCatalog reads the bundled snapshot via fetchImpl', async () => {
  assert.match(FILAMENTCOLORS_ATTRIBUTION, /CC BY 4\.0/)
  resetFilamentColorsSnapshotCache()
  const urls: string[] = []
  const fetchImpl: typeof fetch = async (input) => {
    urls.push(String(input))
    return new Response(
      JSON.stringify({
        license: 'CC BY 4.0',
        attribution: FILAMENTCOLORS_ATTRIBUTION,
        swatches: [
          {
            id: 9,
            slug: 'polyterra-cotton-white',
            manufacturer: 'Polymaker',
            colorName: 'Cotton White',
            filamentType: 'PLA',
            hex: '#F4F1EA',
            td: 8,
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }

  const catalog = await loadFilamentColorsCatalog(fetchImpl)
  // Only the bundled file — never the FilamentColors API.
  assert.deepEqual(urls, ['/data/filamentcolors-swatches.json'])
  const results = filterSnapshotSwatches(catalog, 'polymaker white')
  assert.equal(results.length, 1)
  assert.equal(results[0].hex, '#F4F1EA')
  assert.equal(results[0].td, 8)
  resetFilamentColorsSnapshotCache()
})

test('swatchToFilament leaves TD unset when the swatch has none', () => {
  const filament = swatchToFilament({
    id: 3,
    slug: 'c',
    manufacturer: 'COEX',
    colorName: 'Pumpkin Orange',
    filamentType: 'PLA',
    hex: '#E87336',
    td: null,
    url: 'https://filamentcolors.xyz/swatch/3/',
  })
  assert.equal(filament.td, undefined)
  assert.equal(filament.tdApprox, undefined)
})

test('parseFilamentColorsSwatch clamps TD to 100 and drops non-positive TD', () => {
  const base = { id: 5, hex_color: '#ffffff' }
  assert.equal(parseFilamentColorsSwatch({ ...base, td: 140 })?.td, 100)
  assert.equal(parseFilamentColorsSwatch({ ...base, td: 0 })?.td, null)
  assert.equal(parseFilamentColorsSwatch({ ...base, td: null })?.td, null)
})

test('materialFamily groups product lines into base materials', () => {
  assert.equal(materialFamily('PLA Extrafill'), 'PLA')
  assert.equal(materialFamily('Panchroma Starlight'), 'PLA')
  assert.equal(materialFamily('PolyLite PETG'), 'PETG')
  assert.equal(materialFamily('CPE HG100'), 'PETG')
  assert.equal(materialFamily('PCTG'), 'PCTG')
  assert.equal(materialFamily('Flexfill TPU 98A'), 'TPU')
  assert.equal(materialFamily('PLA/TPU'), 'TPU')
  assert.equal(materialFamily('rABS'), 'ABS')
  assert.equal(materialFamily('ASA Extrafill'), 'ASA')
  assert.equal(materialFamily('PC Blend'), 'PC')
  assert.equal(materialFamily('PAHT-CF'), 'Nylon')
  assert.equal(materialFamily('HIPS'), 'Other')
})

const browseCatalog: FilamentColorsSwatch[] = [
  { id: 1, slug: 'a', manufacturer: 'Prusament', colorName: 'Galaxy Black', filamentType: 'PLA', hex: '#222222', td: 0.4, url: 'u1' },
  { id: 2, slug: 'b', manufacturer: 'Prusament', colorName: 'Azure Blue', filamentType: 'PETG', hex: '#2255AA', td: null, url: 'u2' },
  { id: 3, slug: 'c', manufacturer: 'Bambu Lab', colorName: 'Basic Red', filamentType: 'PLA Basic', hex: '#C12E1E', td: 3.1, url: 'u3' },
  { id: 4, slug: 'd', manufacturer: 'Prusament', colorName: 'Army Green', filamentType: 'PLA', hex: '#445533', td: null, url: 'u4' },
]

test('filterSnapshotSwatches browses by brand without a query, sorted by colour', () => {
  const hits = filterSnapshotSwatches(browseCatalog, '', 10, { brand: 'Prusament' })
  assert.deepEqual(hits.map((s) => s.id), [4, 2, 1])
})

test('filterSnapshotSwatches combines material, has-TD and query filters', () => {
  assert.deepEqual(
    filterSnapshotSwatches(browseCatalog, '', 10, { family: 'PLA', withTd: true }).map((s) => s.id),
    [3, 1],
  )
  assert.deepEqual(
    filterSnapshotSwatches(browseCatalog, 'black', 10, { family: 'PLA' }).map((s) => s.id),
    [1],
  )
  assert.deepEqual(filterSnapshotSwatches(browseCatalog, '', 10), [])
})

test('catalogFacets counts brands, material families and TD coverage', () => {
  const f = catalogFacets(browseCatalog)
  assert.deepEqual(f.brands, [
    { name: 'Bambu Lab', count: 1 },
    { name: 'Prusament', count: 3 },
  ])
  assert.deepEqual(f.families, [
    { name: 'PLA', count: 3 },
    { name: 'PETG', count: 1 },
  ])
  assert.equal(f.withTd, 2)
})

test('catalogFacets narrows each facet by the other filters', () => {
  const f = catalogFacets(browseCatalog, { brand: 'Prusament', withTd: true })
  // Material counts: Prusament swatches with TD only.
  assert.deepEqual(f.families, [
    { name: 'PLA', count: 1 },
    { name: 'PETG', count: 0 },
  ])
  // Brand counts ignore the brand filter itself but keep the TD filter.
  assert.deepEqual(f.brands, [
    { name: 'Bambu Lab', count: 1 },
    { name: 'Prusament', count: 1 },
  ])
  assert.equal(f.withTd, 1)
  assert.equal(catalogFacets(browseCatalog, { family: 'PETG' }).withTd, 0)
})

test('topBrands ranks by swatch count', () => {
  assert.deepEqual(topBrands(browseCatalog, 1), ['Prusament'])
  assert.deepEqual(topBrands(browseCatalog), ['Prusament', 'Bambu Lab'])
})

test('snapshot loader still reads the legacy tdIndex key as mm', async () => {
  resetFilamentColorsSnapshotCache()
  const fetchImpl: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        swatches: [
          { id: 1, slug: 'x', manufacturer: 'A', colorName: 'B', filamentType: 'PLA', hex: '#111111', tdIndex: 0.3 },
        ],
      }),
      { status: 200 },
    )
  const rows = await loadFilamentColorsCatalog(fetchImpl)
  assert.equal(rows[0].td, 0.3)
  resetFilamentColorsSnapshotCache()
})

test('backfillLibraryTd fills only library filaments that have no TD', () => {
  const filaments: Filament[] = [
    { id: 'a', name: 'Old library', color: '#222222', source: 'filamentcolors', libraryId: 1 },
    { id: 'b', name: 'Typed TD', color: '#C12E1E', source: 'filamentcolors', libraryId: 3, td: 1.2 },
    { id: 'c', name: 'No library TD', color: '#2255AA', source: 'filamentcolors', libraryId: 2 },
    { id: 'd', name: 'Gone from catalog', color: '#ffffff', source: 'filamentcolors', libraryId: 999 },
    { id: 'e', name: 'Manual', color: '#222222', source: 'manual' },
    { id: 'f', name: 'Scanned', color: '#222222', source: 'td1s', td: 0.5 },
  ]
  const { filaments: out, filled } = backfillLibraryTd(filaments, browseCatalog)
  assert.equal(filled, 1)
  assert.deepEqual(out[0], { ...filaments[0], td: 0.4, tdApprox: true })
  assert.deepEqual(out.slice(1), filaments.slice(1))
})

test('backfillLibraryTd returns the same array when nothing changes', () => {
  const filaments: Filament[] = [{ id: 'e', name: 'Manual', color: '#222222', source: 'manual' }]
  const result = backfillLibraryTd(filaments, browseCatalog)
  assert.equal(result.filled, 0)
  assert.equal(result.filaments, filaments)
})
