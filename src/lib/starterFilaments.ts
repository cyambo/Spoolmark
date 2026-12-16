import type { Filament } from '../types'

/** Colours given to filaments Spoolmark adds itself, in slot order. */
export const STARTER_COLORS = [
  '#F2F2F0',
  '#1A1A1A',
  '#C0392B',
  '#2471A3',
  '#27AE60',
  '#F1C40F',
  '#8E44AD',
  '#E67E22',
] as const

const STARTER_NAMES = ['White', 'Black', 'Red']

/** Name Spoolmark gives the filament in slot i (counted from 0). */
export function starterName(i: number): string {
  return STARTER_NAMES[i] ?? `Filament ${i + 1}`
}

/** Colour Spoolmark gives the filament in slot i (counted from 0). */
export function starterColor(i: number): string {
  return STARTER_COLORS[i % STARTER_COLORS.length]!
}

/**
 * First-run filaments: white for the object, black for outlines and text,
 * red for a bold accent. Between them the mixes give greys, pinks and dark
 * reds, enough to try most logos before loading real spools. The first is
 * the object filament.
 */
export function starterFilaments(): Filament[] {
  return [0, 1, 2].map((i) => ({
    id: crypto.randomUUID(),
    name: starterName(i),
    color: starterColor(i),
    source: 'manual' as const,
  }))
}

/**
 * Whether these are still the filaments Spoolmark made up (the first-run set,
 * maybe with more slots it added): nothing renamed, recoloured, scanned,
 * picked from the library, or given a TD, material or brand. Stickers are matched to the
 * filaments, so with these they won't look like the user's print.
 */
export function isStarterFilamentSet(filaments: readonly Filament[]): boolean {
  return (
    filaments.length > 0 &&
    filaments.every(
      (f, i) =>
        f.source === 'manual' &&
        f.td == null &&
        f.libraryId == null &&
        f.material == null &&
        f.brand == null &&
        f.name === starterName(i) &&
        f.color.toUpperCase() === starterColor(i),
    )
  )
}
