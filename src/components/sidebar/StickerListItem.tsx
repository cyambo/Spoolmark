import * as THREE from 'three'
import type { AppStore } from '../../hooks/useAppStore'
import { usePosterizedImage } from '../../hooks/usePosterizedImage'
import { useStickerCheck, type BuildDirection } from '../../hooks/useStickerCheck'
import { describePrintCheck, hasPrintIssues } from '../../lib/printCheck'
import { stickerMatchThicknessMm } from '../../lib/stickerFrame'

export function StickerListItem({
  sticker,
  copies,
  index,
  total,
  active,
  filaments,
  objectFilament,
  stickers,
  geometry,
  nozzleMm,
  build,
  onSelect,
  onMove,
  onToggleHidden,
  onToggleLocked,
}: {
  sticker: AppStore['stickers'][number]
  /** How many copies the row stands for (1 = a sticker on its own). */
  copies: number
  index: number
  total: number
  active: boolean
  filaments: AppStore['filaments']
  objectFilament: AppStore['filaments'][number] | null
  stickers: AppStore['stickers']
  geometry: THREE.BufferGeometry | null
  nozzleMm: number
  build?: BuildDirection
  onSelect: () => void
  onMove: (delta: number) => void
  onToggleHidden: () => void
  onToggleLocked: () => void
}) {
  const check = useStickerCheck({
    sticker,
    stickers,
    geometry,
    filaments,
    objectFilament,
    nozzleMm,
    build,
  })
  const warn = hasPrintIssues(check?.check)
  const thumb = usePosterizedImage(
    sticker.imageDataUrl,
    filaments,
    sticker.maxColors,
    true,
    objectFilament,
    stickerMatchThicknessMm(sticker),
    { stickers, stickerId: sticker.id, baseGeometry: geometry, print: build?.print },
  )

  return (
    <li>
      <button
        type="button"
        className={`sticker-item ${active ? 'active' : ''} ${sticker.hidden ? 'is-hidden' : ''}`}
        onClick={onSelect}
      >
        <img src={thumb} alt="" />
        <span>
          {sticker.name}
          {copies > 1 && (
            <span className="group-count" title={`Group of ${copies} copies`}>
              {' '}×{copies}
            </span>
          )}
          <span className="meta">
            {' '}
            · {index === 0 ? 'bottom' : index === total - 1 ? 'top' : `L${index + 1}`}
            {sticker.text ? ' · text' : ''}
            {sticker.hidden ? ' · hidden' : ''}
            {sticker.locked ? ' · locked' : ''}
          </span>
          {warn && (
            <span className="print-warn-badge" title={describePrintCheck(check!.check).join('\n')}>
              ⚠ print check
            </span>
          )}
        </span>
      </button>
      <div className="mode-row">
        <button
          type="button"
          className={`btn ghost ${sticker.hidden ? 'toggled' : ''}`}
          aria-pressed={!!sticker.hidden}
          onClick={onToggleHidden}
          title={sticker.hidden ? 'Show in the view (H)' : 'Hide in the view, still exported (H)'}
        >
          {sticker.hidden ? 'Show' : 'Hide'}
        </button>
        <button
          type="button"
          className={`btn ghost ${sticker.locked ? 'toggled' : ''}`}
          aria-pressed={!!sticker.locked}
          onClick={onToggleLocked}
          title={sticker.locked ? 'Unlock (L)' : 'Lock: no clicks, moves, edits or deletes (L)'}
        >
          {sticker.locked ? 'Unlock' : 'Lock'}
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={index <= 0}
          onClick={() => onMove(-1)}
          title="Stack down: toward the bottom"
          aria-label="Stack down"
        >
          ↓
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={index >= total - 1}
          onClick={() => onMove(1)}
          title="Stack up: toward the top"
          aria-label="Stack up"
        >
          ↑
        </button>
      </div>
    </li>
  )
}
