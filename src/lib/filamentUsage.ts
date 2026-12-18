import type { Filament } from '../types'
import { assignmentsForLayer, type ResolvedStackLayer } from './stickerStack'

/**
 * Indices of the filaments a resolved sticker layer prints with: the
 * components of every mix a printed cell is assigned to. It reads the same
 * assignment the 3MF export splits into parts (assignmentsForLayer), so a
 * filament counts as used here exactly when some exported part needs it.
 */
export function filamentsUsedByLayer(
  layer: Pick<ResolvedStackLayer, 'cells' | 'lifts' | 'mixes'>,
): Set<number> {
  const used = new Set<number>()
  const { indices } = assignmentsForLayer(layer as ResolvedStackLayer)
  const seen = new Set<number>()
  for (const mixIndex of indices) {
    if (mixIndex < 0 || seen.has(mixIndex)) continue
    seen.add(mixIndex)
    for (const c of layer.mixes[mixIndex]?.components ?? []) {
      if (c.ratio > 0) used.add(c.filamentIndex)
    }
  }
  return used
}

/**
 * Ids of the filaments nothing in the print uses: not the object filament
 * (the model, and any Level top risers, print in it) and in no sticker's
 * printed colours. With no stickers nothing is reported, since then every
 * other filament is unused only because no sticker is placed yet.
 */
export function unusedFilamentIds(
  filaments: Pick<Filament, 'id'>[],
  objectFilamentId: string | null,
  layers: Pick<ResolvedStackLayer, 'cells' | 'lifts' | 'mixes'>[],
): string[] {
  if (layers.length === 0) return []
  const used = new Set<number>()
  for (const layer of layers) for (const i of filamentsUsedByLayer(layer)) used.add(i)
  return filaments
    .filter((f, i) => f.id !== objectFilamentId && !used.has(i))
    .map((f) => f.id)
}
