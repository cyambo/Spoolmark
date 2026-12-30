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
  onColor,
  onEdit,
  onDelete,
  onMove,
  onToggleHidden,
  onToggleLocked,
}: {
  sticker: AppStore['stickers'][number]
  /** How many copies the row stands for (1 = a sticker on its own). */
  copies: number
  /** Place in the print stack, 0 = bottom. The list shows the top first. */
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
  /** Open the sticker's Color or Edit window. */
  onColor: () => void
  onEdit: () => void
  /** Delete the row: every copy of a group. */
  onDelete: () => void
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
      <div className="sticker-row">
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
            · {index === total - 1 ? 'top' : index === 0 ? 'bottom' : `L${index + 1}`}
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
        <div className="stepper-btns sticker-order">
          <button
            type="button"
            className="stepper-btn"
            disabled={index >= total - 1}
            onClick={() => onMove(1)}
            title="Move up: prints over the sticker above"
            aria-label="Move up"
          >
            <svg viewBox="0 0 10 6" aria-hidden="true">
              <path d="M1 5 L5 1 L9 5" fill="none" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </button>
          <button
            type="button"
            className="stepper-btn"
            disabled={index <= 0}
            onClick={() => onMove(-1)}
            title="Move down: prints under the sticker below"
            aria-label="Move down"
          >
            <svg viewBox="0 0 10 6" aria-hidden="true">
              <path d="M1 1 L5 5 L9 1" fill="none" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </button>
        </div>
      </div>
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
          disabled={!!sticker.locked}
          onClick={onColor}
          title={sticker.locked ? 'Unlock to change colors' : 'Mix colors, smoothing and filaments'}
        >
          Color
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={!!sticker.locked}
          onClick={onEdit}
          title={sticker.locked ? 'Unlock to change settings' : 'Name, surface, height and image'}
        >
          Settings
        </button>
        <button
          type="button"
          className="btn ghost danger"
          disabled={!!sticker.locked}
          onClick={onDelete}
          title={
            sticker.locked
              ? 'Unlock to delete'
              : copies > 1
                ? `Delete all ${copies} copies`
                : 'Delete'
          }
        >
          Delete
        </button>
      </div>
    </li>
  )
}
