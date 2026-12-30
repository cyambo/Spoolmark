import { useMemo, useState } from 'react'
import type { AppStore } from '../../hooks/useAppStore'
import { groupCandidates } from '../../lib/stickerGroups'
import type { Sticker } from '../../types'

/**
 * Group with copies: other stickers showing the same image (stamps kept
 * separate, duplicates) can join this one's group afterwards, as if they had
 * been merged when stamped. Every candidate starts ticked.
 */
export function GroupWith({ store, sticker }: { store: AppStore; sticker: Sticker }) {
  const candidates = useMemo(() => groupCandidates(store.stickers, sticker.id), [store.stickers, sticker.id])
  const [open, setOpen] = useState(false)
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set())
  const grouped = sticker.groupId
    ? store.stickers.filter((s) => s.groupId === sticker.groupId).length
    : 0
  const ungroup = grouped > 1 && (
    <>
      <span
        className="meta"
        title="Edits apply to every copy. Move (R) and delete (Del) act on the copy you picked in the view."
      >
        Group of {grouped}
      </span>
      <button type="button" className="btn ghost" onClick={() => store.ungroupSticker(sticker.id)}>
        Ungroup
      </button>
    </>
  )
  if (!candidates.length) return ungroup ? <div className="group-with">{ungroup}</div> : null
  const copies = candidates.reduce((n, r) => n + r.members.length, 0)
  const picked = candidates.filter((r) => !skipped.has(r.lead.id))
  if (!open) {
    return (
      <div className="group-with">
        {ungroup}
        <span className="meta">
          {copies === 1 ? '1 other sticker uses' : `${copies} other stickers use`} this image.
        </span>
        <button type="button" className="btn ghost" onClick={() => setOpen(true)}>
          Group with copies…
        </button>
      </div>
    )
  }
  return (
    <div className="group-with group-with-picker">
      <span className="meta">
        Group with these copies. They take this sticker's settings and keep their own place.
      </span>
      {candidates.map((r) => (
        <label key={r.lead.id} className="inline-label">
          <input
            type="checkbox"
            checked={!skipped.has(r.lead.id)}
            onChange={(e) =>
              setSkipped((prev) => {
                const next = new Set(prev)
                if (e.target.checked) next.delete(r.lead.id)
                else next.add(r.lead.id)
                return next
              })
            }
          />
          {r.lead.name}
          {r.members.length > 1 ? ` ×${r.members.length}` : ''}
        </label>
      ))}
      <div className="mode-row">
        <button
          type="button"
          className="btn"
          disabled={!picked.length}
          onClick={() => {
            store.groupStickerWith(
              sticker.id,
              picked.map((r) => r.lead.id),
            )
            setOpen(false)
          }}
        >
          Group
        </button>
        <button type="button" className="btn ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  )
}
