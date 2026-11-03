import type { Filament } from '../types'

export const LIBRARY_STORAGE_KEY = 'stick-stl-filament-library-v1'
export const LEGACY_FILAMENTS_KEY = 'stick-stl-filaments'

export const LIBRARY_VERSION = 1 as const

export interface FilamentLibrary {
  version: typeof LIBRARY_VERSION
  filaments: Filament[]
  /** Filaments used for sticker matching and multi-material export */
  activeIds: string[]
  baseFilamentId: string | null
  updatedAt: string
}

export function nowIso(): string {
  return new Date().toISOString()
}

export function normalizeHex(color: string): string {
  const raw = color.trim().replace(/^#/, '')
  if (/^[0-9A-Fa-f]{3}$/.test(raw)) {
    return `#${raw
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase()}`
  }
  if (/^[0-9A-Fa-f]{6}$/.test(raw)) return `#${raw.toUpperCase()}`
  return '#888888'
}

export function createFilament(
  input: Omit<Filament, 'id' | 'createdAt' | 'updatedAt'> & {
    id?: string
    createdAt?: string
    updatedAt?: string
  },
): Filament {
  const stamp = nowIso()
  return {
    id: input.id ?? crypto.randomUUID(),
    name: input.name.trim() || 'Untitled filament',
    color: normalizeHex(input.color),
    td: typeof input.td === 'number' && Number.isFinite(input.td) ? input.td : undefined,
    brand: input.brand?.trim() || undefined,
    material: input.material?.trim() || undefined,
    source: input.source === 'td1s' ? 'td1s' : 'manual',
    createdAt: input.createdAt ?? stamp,
    updatedAt: input.updatedAt ?? stamp,
  }
}

export function defaultLibrary(): FilamentLibrary {
  const filaments = [
    createFilament({ name: 'Base Clay', color: '#C8B8A4', td: 5, source: 'manual' }),
    createFilament({ name: 'Black', color: '#1A1A1A', td: 0.6, source: 'manual' }),
    createFilament({ name: 'Signal Red', color: '#C0392B', td: 1.4, source: 'manual' }),
    createFilament({ name: 'Ocean Blue', color: '#2471A3', td: 2.2, source: 'manual' }),
  ]
  return {
    version: LIBRARY_VERSION,
    filaments,
    activeIds: filaments.map((f) => f.id),
    baseFilamentId: filaments[0]?.id ?? null,
    updatedAt: nowIso(),
  }
}

function asFilament(value: unknown): Filament | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Partial<Filament>
  if (typeof row.name !== 'string' || typeof row.color !== 'string') return null
  return createFilament({
    id: typeof row.id === 'string' ? row.id : undefined,
    name: row.name,
    color: row.color,
    td: typeof row.td === 'number' ? row.td : undefined,
    brand: typeof row.brand === 'string' ? row.brand : undefined,
    material: typeof row.material === 'string' ? row.material : undefined,
    source: row.source === 'td1s' ? 'td1s' : 'manual',
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : undefined,
    updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : undefined,
  })
}

export function parseLibrary(raw: unknown): FilamentLibrary | null {
  if (!raw || typeof raw !== 'object') return null

  // Legacy: bare filament array
  if (Array.isArray(raw)) {
    const filaments = raw.map(asFilament).filter((f): f is Filament => !!f)
    if (!filaments.length) return null
    return {
      version: LIBRARY_VERSION,
      filaments,
      activeIds: filaments.map((f) => f.id),
      baseFilamentId: filaments[0]?.id ?? null,
      updatedAt: nowIso(),
    }
  }

  const data = raw as Partial<FilamentLibrary> & { filaments?: unknown }
  if (!Array.isArray(data.filaments)) return null
  const filaments = data.filaments.map(asFilament).filter((f): f is Filament => !!f)
  if (!filaments.length) return null

  const ids = new Set(filaments.map((f) => f.id))
  const activeIds = (Array.isArray(data.activeIds) ? data.activeIds : filaments.map((f) => f.id))
    .filter((id): id is string => typeof id === 'string' && ids.has(id))

  const baseFilamentId =
    typeof data.baseFilamentId === 'string' && ids.has(data.baseFilamentId)
      ? data.baseFilamentId
      : (activeIds[0] ?? filaments[0].id)

  return {
    version: LIBRARY_VERSION,
    filaments,
    activeIds: activeIds.length ? activeIds : filaments.map((f) => f.id),
    baseFilamentId,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : nowIso(),
  }
}

export function loadLibrary(storage: Storage = localStorage): FilamentLibrary {
  try {
    const current = storage.getItem(LIBRARY_STORAGE_KEY)
    if (current) {
      const parsed = parseLibrary(JSON.parse(current))
      if (parsed) return parsed
    }
    const legacy = storage.getItem(LEGACY_FILAMENTS_KEY)
    if (legacy) {
      const parsed = parseLibrary(JSON.parse(legacy))
      if (parsed) {
        saveLibrary(parsed, storage)
        return parsed
      }
    }
  } catch {
    /* fall through to defaults */
  }
  return defaultLibrary()
}

export function saveLibrary(library: FilamentLibrary, storage: Storage = localStorage): void {
  const next: FilamentLibrary = {
    ...library,
    version: LIBRARY_VERSION,
    updatedAt: nowIso(),
  }
  storage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(next))
}

export function activeFilaments(library: FilamentLibrary): Filament[] {
  const active = new Set(library.activeIds)
  const selected = library.filaments.filter((f) => active.has(f.id))
  return selected.length ? selected : library.filaments
}

export function exportLibraryJson(library: FilamentLibrary): string {
  return JSON.stringify(
    {
      version: LIBRARY_VERSION,
      updatedAt: library.updatedAt,
      activeIds: library.activeIds,
      baseFilamentId: library.baseFilamentId,
      filaments: library.filaments,
    },
    null,
    2,
  )
}

export function mergeImportedLibrary(
  current: FilamentLibrary,
  incoming: FilamentLibrary,
  mode: 'replace' | 'merge' = 'merge',
): FilamentLibrary {
  if (mode === 'replace') return incoming

  const byId = new Map(current.filaments.map((f) => [f.id, f]))
  for (const filament of incoming.filaments) {
    const existing = byId.get(filament.id)
    if (existing) {
      byId.set(filament.id, {
        ...existing,
        ...filament,
        id: existing.id,
        createdAt: existing.createdAt,
        updatedAt: nowIso(),
      })
    } else {
      byId.set(filament.id, filament)
    }
  }

  const filaments = [...byId.values()]
  const ids = new Set(filaments.map((f) => f.id))
  const activeIds = [...new Set([...current.activeIds, ...incoming.activeIds])].filter((id) =>
    ids.has(id),
  )

  return {
    version: LIBRARY_VERSION,
    filaments,
    activeIds: activeIds.length ? activeIds : filaments.map((f) => f.id),
    baseFilamentId:
      current.baseFilamentId && ids.has(current.baseFilamentId)
        ? current.baseFilamentId
        : (incoming.baseFilamentId ?? filaments[0]?.id ?? null),
    updatedAt: nowIso(),
  }
}
