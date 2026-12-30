import { useMemo, useState } from 'react'
import type { BufferGeometry } from 'three'
import type { AppStore } from '../hooks/useAppStore'
import { usePosterizedImage } from '../hooks/usePosterizedImage'
import { buildDirectionForStore } from '../hooks/useStickerCheck'
import { resolveObjectFilament } from '../lib/objectFilament'
import { groupCandidates } from '../lib/stickerGroups'
import { stickerMatchThicknessMm } from '../lib/stickerFrame'
import { linkedSize, SIZE_MAX, SIZE_MIN, wrapRotation } from '../lib/stickerSize'
import type { Sticker } from '../types'
import { SliderField, WidthHeightFields } from './sidebar/ui'
import { MOD_KEY } from './sidebar/uiState'

/**
 * The selected sticker's everyday controls, in a line under the menus:
 * its preview, Move, Duplicate, size, rotation and grouping with copies, with
 * its name on a tab below.
 */
export function StickerBar({
  store,
  sticker,
  geometry,
}: {
  store: AppStore
  sticker: Sticker
  /** The loaded model's prepared geometry, or null. */
  geometry: BufferGeometry | null
}) {
  // The same arguments as the sticker list's row, so the two previews match.
  const thumb = usePosterizedImage(
    sticker.imageDataUrl,
    store.filaments,
    sticker.maxColors,
    true,
    resolveObjectFilament(store.filaments, store.baseFilamentId),
    stickerMatchThicknessMm(sticker),
    {
      stickers: store.stickers,
      stickerId: sticker.id,
      baseGeometry: geometry,
      print: buildDirectionForStore(store).print,
    },
  )
  /** When on, width and height stay proportional (equal when square). */
  const [lockAspect, setLockAspect] = useState(true)
  const record = () => store.checkpointHistory()
  const deg = (sticker.rotation * 180) / Math.PI
  const rotate = (next: number) =>
    store.updateSticker(sticker.id, { rotation: wrapRotation((next * Math.PI) / 180) })
  const step = (by: number) => {
    record()
    rotate(deg + by)
  }
  return (
    <div className="sticker-bar-wrap">
      <fieldset
        className="plain-fieldset sticker-bar"
        aria-label="Selected sticker"
        disabled={!!sticker.locked}
      >
        <img className={`sticker-bar-thumb ${sticker.hidden ? 'is-hidden' : ''}`} src={thumb} alt="" />
        <div className="sticker-bar-clip">
          <div className="sticker-bar-sections">
            <div className="sticker-bar-actions">
              <button
                type="button"
                className="btn ghost"
                disabled={!store.modelUrl}
                onClick={() => store.beginRepositionSticker(sticker.id)}
                title="Move: click the model where it should go (R). You can also drag the sticker in the 3D view."
              >
                Move
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => store.duplicateSticker(sticker.id)}
                title={`Duplicate (${MOD_KEY}+D)`}
              >
                Duplicate
              </button>
            </div>
            <WidthHeightFields
              width={sticker.width}
              height={sticker.height}
              min={SIZE_MIN}
              max={SIZE_MAX}
              step={0.5}
              unit="mm"
              compact
              locked={lockAspect}
              onToggleLock={() => setLockAspect((v) => !v)}
              onStart={record}
              onChange={(next, axis) =>
                store.updateSticker(
                  sticker.id,
                  lockAspect ? linkedSize(next, sticker.width, sticker.height, axis) : { [axis]: next },
                )
              }
            />
            <div className="sticker-bar-rotate">
              <SliderField
                label="↻"
                ariaName="Rotate (°)"
                value={Math.round(deg)}
                min={-180}
                max={180}
                step={1}
                onStart={record}
                onChange={rotate}
              />
              <button type="button" className="btn ghost" title="Turn 15° (,)" onClick={() => step(-15)}>
                −15°
              </button>
              <button type="button" className="btn ghost" title="Turn 15° (.)" onClick={() => step(15)}>
                +15°
              </button>
            </div>
            <GroupWith key={sticker.id} store={store} sticker={sticker} />
          </div>
        </div>
      </fieldset>
      <div className="sticker-bar-name" title={sticker.name}>
        {sticker.name}
      </div>
    </div>
  )
}

/**
 * Group with copies: other stickers showing the same image (stamps kept
 * separate, duplicates) can join this one's group afterwards, as if they had
 * been merged when stamped. Every candidate starts ticked.
 */
function GroupWith({ store, sticker }: { store: AppStore; sticker: Sticker }) {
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
  if (!candidates.length) return ungroup ? <div className="sticker-bar-group">{ungroup}</div> : null
  const copies = candidates.reduce((n, r) => n + r.members.length, 0)
  const picked = candidates.filter((r) => !skipped.has(r.lead.id))
  if (!open) {
    return (
      <div className="sticker-bar-group">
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
    <div className="sticker-bar-group group-with-picker">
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
