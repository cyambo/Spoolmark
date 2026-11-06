import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  FILAMENTCOLORS_ATTRIBUTION,
  filamentColorsDisplayName,
  filterSnapshotSwatches,
  parseFilamentColorsSwatch,
  resetFilamentColorsSnapshotCache,
  searchFilamentColors,
  swatchToFilament,
  type FilamentColorsSwatch,
} from './filamentColors'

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
  assert.equal(s.tdIndex, 12)
  assert.equal(s.url, 'https://filamentcolors.xyz/swatch/42/')
})

test('parseFilamentColorsSwatch rejects missing hex', () => {
  assert.equal(
    parseFilamentColorsSwatch({ id: 1, hex_color: 'not-a-color' }),
    null,
  )
})

test('swatchToFilament never copies FilamentColors TD index as mm', () => {
  const filament = swatchToFilament({
    id: 7,
    slug: 'x',
    manufacturer: 'Bambu Lab',
    colorName: 'Basic Red',
    filamentType: 'PLA',
    hex: '#C12E1E',
    tdIndex: 55,
    url: 'https://filamentcolors.xyz/swatch/7/',
  })
  assert.equal(filament.source, 'filamentcolors')
  assert.equal(filament.color, '#C12E1E')
  assert.equal(filament.td, undefined)
  assert.equal(filament.libraryId, 7)
  assert.equal(
    filamentColorsDisplayName({
      id: 7,
      slug: 'x',
      manufacturer: 'Bambu Lab',
      colorName: 'Basic Red',
      filamentType: 'PLA',
      hex: '#C12E1E',
      tdIndex: 55,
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
      tdIndex: null,
      url: 'https://filamentcolors.xyz/swatch/1/',
    },
    {
      id: 2,
      slug: 'b',
      manufacturer: 'Polymaker',
      colorName: 'PolyTerra Red',
      filamentType: 'PLA',
      hex: '#AA0000',
      tdIndex: null,
      url: 'https://filamentcolors.xyz/swatch/2/',
    },
  ]
  const hits = filterSnapshotSwatches(catalog, 'bambu red', 10)
  assert.equal(hits.length, 1)
  assert.equal(hits[0].id, 1)
})

test('searchFilamentColors uses bundled snapshot via fetchImpl', async () => {
  assert.match(FILAMENTCOLORS_ATTRIBUTION, /CC BY 4\.0/)
  resetFilamentColorsSnapshotCache()
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input)
    assert.match(url, /filamentcolors-swatches\.json/)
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
            tdIndex: 8,
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }

  const results = await searchFilamentColors({
    query: 'polymaker white',
    fetchImpl,
  })
  assert.equal(results.length, 1)
  assert.equal(results[0].hex, '#F4F1EA')
  assert.equal(results[0].manufacturer, 'Polymaker')
})

test('searchFilamentColors returns empty for blank query', async () => {
  const results = await searchFilamentColors({ query: '   ' })
  assert.deepEqual(results, [])
})
