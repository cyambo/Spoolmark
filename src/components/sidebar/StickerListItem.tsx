import { useState } from 'react'
import { createPortal } from 'react-dom'
import * as THREE from 'three'
import type { AppStore } from '../../hooks/useAppStore'
import { usePosterizedImage } from '../../hooks/usePosterizedImage'
import { useStickerCheck, type BuildDirection } from '../../hooks/useStickerCheck'
import { describePrintCheck, hasPrintIssues } from '../../lib/printCheck'
import { stickerMatchThicknessMm } from '../../lib/stickerFrame'
import { ColorIcon, EyeIcon, SettingsIcon } from './StickerIcons'
import { LockIcon } from './ui'

export function StickerListItem({
  sticker,
  copies,
  index,
  total,
  active,
  members,
  selectedIds,
  onSelectMember,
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
  /** How many stickers the row stands for (1 = a sticker on its own). */
  copies: number
  /** Place in the print stack, 0 = bottom. The list shows the top first. */
  index: number
  total: number
  active: boolean
  /** The row's group, listed under it while selected so one can be picked. */
  members: AppStore['stickers']
  selectedIds: string[]
  onSelectMember: (id: string, toggle: boolean) => void
  filaments: AppStore['filaments']
  objectFilament: AppStore['filaments'][number] | null
  stickers: AppStore['stickers']
  geometry: THREE.BufferGeometry | null
  nozzleMm: number
  build?: BuildDirection
  onSelect: (toggle?: boolean) => void
  /** Open the sticker's Color or Edit window. */
  onColor: () => void
  onEdit: () => void
  /** Delete the row: every sticker of a group. */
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

  // Where the pointed-at preview is, while its bigger copy shows beside it.
  const [zoom, setZoom] = useState<DOMRect | null>(null)

  const place = index === total - 1 ? 'top' : index === 0 ? 'bottom' : `L${index + 1}`
  const hideLabel = sticker.hidden ? 'Show' : 'Hide'
  const lockLabel = sticker.locked ? 'Unlock' : 'Lock'

  return (
    <li className={`${active ? 'active' : ''} ${sticker.hidden ? 'is-hidden' : ''}`}>
      <button
        type="button"
        className={`sticker-item ${active ? 'active' : ''}`}
        aria-current={active || undefined}
        onClick={(e) => onSelect(e.shiftKey || e.ctrlKey || e.metaKey)}
      >
        <img
          src={thumb}
          alt=""
          onPointerEnter={(e) => setZoom(e.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setZoom(null)}
        />
        <span className="sticker-name" title={sticker.name}>
          {sticker.name}
        </span>
        {copies > 1 && (
          <span className="group-count" title={`Group of ${copies} stickers`}>
            ×{copies}
          </span>
        )}
        {warn && (
          <span className="print-warn-badge" title={describePrintCheck(check!.check).join('\n')}>
            ⚠ print check
          </span>
        )}
      </button>
      <div className="sticker-tools">
        <span className="meta">
          {place}
          {sticker.text ? ' · text' : ''}
        </span>
        <button
          type="button"
          className={`btn ghost icon ${sticker.hidden ? 'toggled' : ''}`}
          aria-label={hideLabel}
          aria-pressed={!!sticker.hidden}
          onClick={onToggleHidden}
          title={sticker.hidden ? 'Show in the view (H)' : 'Hide in the view, still exported (H)'}
        >
          <EyeIcon hidden={!!sticker.hidden} />
        </button>
        <button
          type="button"
          className={`btn ghost icon ${sticker.locked ? 'toggled' : ''}`}
          aria-label={lockLabel}
          aria-pressed={!!sticker.locked}
          onClick={onToggleLocked}
          title={sticker.locked ? 'Unlock (L)' : 'Lock: no clicks, moves, edits or deletes (L)'}
        >
          <LockIcon locked={!!sticker.locked} />
        </button>
        <button
          type="button"
          className="btn ghost icon"
          aria-label="Color"
          disabled={!!sticker.locked}
          onClick={onColor}
          title={
            sticker.locked ? 'Unlock to change colors' : 'Color: mix colors, smoothing and filaments'
          }
        >
          <ColorIcon />
        </button>
        <button
          type="button"
          className="btn ghost icon"
          aria-label="Settings"
          disabled={!!sticker.locked}
          onClick={onEdit}
          title={
            sticker.locked ? 'Unlock to change settings' : 'Settings: name, surface, height and image'
          }
        >
          <SettingsIcon />
        </button>
        <button
          type="button"
          className="btn ghost icon"
          aria-label="Delete"
          disabled={!!sticker.locked}
          onClick={onDelete}
          title={
            sticker.locked
              ? 'Unlock to delete'
              : copies > 1
                ? `Delete all ${copies} stickers`
                : 'Delete'
          }
        >
          ×
        </button>
      </div>
      {active && members.length > 1 && (
        <div className="group-members" role="group" aria-label={`Stickers in ${sticker.name}’s group`}>
          {members.map((m, n) => {
            const on = selectedIds.includes(m.id)
            return (
              <button
                key={m.id}
                type="button"
                className={`chip ${on ? 'active' : ''}`}
                aria-pressed={on}
                title="Select just this one (Shift or Ctrl/⌘ click: add or remove it)"
                onClick={(e) => onSelectMember(m.id, e.shiftKey || e.ctrlKey || e.metaKey)}
              >
                {n + 1}. {m.name}
              </button>
            )
          })}
        </div>
      )}
      <div className="sticker-order">
        <button
          type="button"
          className="btn ghost icon"
          disabled={index >= total - 1}
          onClick={() => onMove(1)}
          title="Raise: prints over the sticker above"
          aria-label="Raise"
        >
          <svg viewBox="0 0 10 6" aria-hidden="true" width="10" height="6">
            <path d="M1 5 L5 1 L9 5" fill="none" stroke="currentColor" strokeWidth="1.4" />
          </svg>
        </button>
        <button
          type="button"
          className="btn ghost icon"
          disabled={index <= 0}
          onClick={() => onMove(-1)}
          title="Lower: prints under the sticker below"
          aria-label="Lower"
        >
          <svg viewBox="0 0 10 6" aria-hidden="true" width="10" height="6">
            <path d="M1 1 L5 5 L9 1" fill="none" stroke="currentColor" strokeWidth="1.4" />
          </svg>
        </button>
      </div>
      {zoom &&
        // On the body, so the list's scrolling box doesn't clip it.
        createPortal(
          <img
            className="sticker-zoom"
            // The sticker's own picture or text, not the print preview.
            src={sticker.imageDataUrl}
            alt=""
            style={{
              right: window.innerWidth - zoom.left + 12,
              // Centered on the row's preview, but never off the screen.
              top: `clamp(8px, calc(${zoom.top + zoom.height / 2}px - 9rem), calc(100vh - 18rem - 8px))`,
            }}
          />,
          document.body,
        )}
    </li>
  )
}
