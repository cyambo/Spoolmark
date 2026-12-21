import type { Filament } from '../types'

/**
 * The object filament (the model's own color): the filament with this id, or
 * the first one when the id is missing or names no filament. A project file
 * can name a filament it doesn't hold, so every caller resolves it here.
 */
export function resolveObjectFilament(filaments: Filament[], id: string | null | undefined): Filament | null {
  return filaments.find((f) => f.id === id) ?? filaments[0] ?? null
}
