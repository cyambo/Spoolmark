import type * as THREE from 'three'
import type { AppStore } from '../../hooks/useAppStore'
import { useFilamentChanges } from '../../hooks/useFilamentChanges'
import { buildDirectionForStore } from '../../hooks/useStickerCheck'
import type { Filament } from '../../types'
import { formatDuration } from '../../lib/filamentChanges'

/** The color changes the print needs, kept in sight while editing. */
export function ChangeCount({
  store,
  geometry,
  objectFilament,
}: {
  store: AppStore
  geometry: THREE.BufferGeometry | null
  objectFilament: Filament | null
}) {
  const changes = useFilamentChanges({
    stickers: store.stickers,
    geometry,
    filaments: store.filaments,
    objectFilament,
    layerHeightMm: store.layerHeightMm,
    build: buildDirectionForStore(store),
    paint: store.paint,
  })
  if (!changes || (!store.stickers.length && !store.paint.length)) return null
  return (
    <p className="hint change-count" data-testid="change-count">
      {changes.changes === 0
        ? 'No color changes'
        : `About ${changes.changes} color ${changes.changes === 1 ? 'change' : 'changes'} · ${formatDuration(changes.changes * store.changeSeconds)} swapping`}
    </p>
  )
}
