import { describe, expect, it } from 'vitest'
import {
  createFilament,
  defaultLibrary,
  exportLibraryJson,
  mergeImportedLibrary,
  normalizeHex,
  parseLibrary,
} from './filamentLibrary'

describe('filament library', () => {
  it('normalizes hex colors', () => {
    expect(normalizeHex('#c45')).toBe('#CC4455')
    expect(normalizeHex('c45c26')).toBe('#C45C26')
  })

  it('parses a versioned library and a legacy array', () => {
    const filament = createFilament({ name: 'Lime', color: '#7CB342', td: 2.4, source: 'td1s' })
    const parsed = parseLibrary({
      version: 1,
      filaments: [filament],
      activeIds: [filament.id],
      baseFilamentId: filament.id,
    })
    expect(parsed?.filaments[0]?.name).toBe('Lime')
    expect(parsed?.filaments[0]?.td).toBe(2.4)

    const legacy = parseLibrary([{ name: 'Old Red', color: '#c00' }])
    expect(legacy?.filaments).toHaveLength(1)
    expect(legacy?.filaments[0]?.color).toBe('#CC0000')
    expect(legacy?.activeIds).toEqual([legacy!.filaments[0].id])
  })

  it('round-trips export JSON', () => {
    const lib = defaultLibrary()
    const again = parseLibrary(JSON.parse(exportLibraryJson(lib)))
    expect(again?.filaments.map((f) => f.name)).toEqual(lib.filaments.map((f) => f.name))
  })

  it('merges imported filaments without dropping existing ones', () => {
    const current = defaultLibrary()
    const extra = createFilament({ name: 'TD Green', color: '#2ECC71', source: 'td1s', td: 5 })
    const incoming = {
      version: 1 as const,
      filaments: [extra],
      activeIds: [extra.id],
      baseFilamentId: extra.id,
      updatedAt: extra.updatedAt,
    }
    const merged = mergeImportedLibrary(current, incoming, 'merge')
    expect(merged.filaments.some((f) => f.id === extra.id)).toBe(true)
    expect(merged.filaments.length).toBe(current.filaments.length + 1)
    expect(merged.activeIds).toContain(extra.id)
    expect(merged.baseFilamentId).toBe(current.baseFilamentId)
  })
})
