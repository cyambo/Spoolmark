import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { AppStore } from '../hooks/useAppStore'
import { groupSets, type StickerRow } from '../lib/stickerGroups'
import { onDialogClosed } from './onDialogClosed'
import { TextStickerForm } from './sidebar/TextStickerForm'
import { HelpLink, type OpenHelp } from './sidebar/ui'
import type { StickerWindow } from './stickerWindow'
import { useCancelEdits } from './useCancelEdits'

/** Stickers menu windows: Add text sticker and Group stickers. */
export function StickerWindows({
  open,
  store,
  onClose,
  onHelp,
}: {
  open: StickerWindow | null
  store: AppStore
  onClose: () => void
  onHelp: OpenHelp
}) {
  const revert = useCancelEdits(store, open === 'group')
  if (!open) return null
  if (open === 'text') {
    return (
      <Window title="Add text sticker" onCancel={onClose} onClose={onClose} onHelp={onHelp}>
        <TextStickerForm
          submitLabel="Place text"
          onSubmit={(text, css) => {
            onClose()
            return store
              .beginPlaceTextSticker(text, css)
              .catch((err) => store.setStatus(err instanceof Error ? err.message : 'Text failed'))
          }}
        />
      </Window>
    )
  }
  return (
    <Window
      title="Group stickers"
      done="Done"
      onCancel={() => {
        revert()
        onClose()
      }}
      onClose={onClose}
      onHelp={onHelp}
    >
      <GroupStickers store={store} />
    </Window>
  )
}

/** A modal box with a title, a help link, Cancel and, when it edits, Done. */
function Window({
  title,
  done,
  onClose,
  onCancel,
  onHelp,
  children,
}: {
  title: string
  done?: string
  onClose: () => void
  onCancel: () => void
  onHelp: OpenHelp
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="import-dialog filament-window"
      aria-labelledby="sticker-window-title"
      onClose={onDialogClosed(onClose)}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="filament-window-body">
        <div className="colour-pick-head">
          <h2 id="sticker-window-title">{title}</h2>
          <HelpLink topic="stickers" onHelp={onHelp} label={title} />
        </div>
        {children}
        <div className="colour-pick-actions">
          <button type="button" className="btn ghost" onClick={onCancel}>
            Cancel
          </button>
          {done && (
            <button type="button" className="btn ghost" onClick={onClose}>
              {done}
            </button>
          )}
        </div>
      </div>
    </dialog>
  )
}

function GroupStickers({ store }: { store: AppStore }) {
  const sets = groupSets(store.stickers)
  if (!sets.length) {
    return (
      <p className="hint">
        Nothing to group yet. A group is made of stickers that use the same image: stamp one more
        than once, or duplicate it.
      </p>
    )
  }
  return (
    <>
      <p className="hint">
        Stickers with the same image can share one group. Edits then apply to every copy, and each
        keeps its own place.
      </p>
      {sets.map((rows) => (
        <GroupSet key={rows[0]!.lead.id} store={store} rows={rows} />
      ))}
    </>
  )
}

/** One image's stickers: tick which to group, or split a group. */
function GroupSet({ store, rows }: { store: AppStore; rows: StickerRow[] }) {
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set())
  const picked = rows.filter((r) => !r.lead.locked && !skipped.has(r.lead.id))
  // The group takes these settings: the selected sticker's when it is ticked.
  const lead =
    picked.find((r) => r.members.some((m) => m.id === store.selectedStickerId)) ?? picked[0]
  return (
    <fieldset className="plain-fieldset group-set">
      <legend className="visually-hidden">Stickers like {rows[0]!.lead.name}</legend>
      <img src={rows[0]!.lead.imageDataUrl} alt="" />
      <div className="group-set-rows">
        {rows.map((r) => (
          <div key={r.lead.id} className="group-set-row">
            <label className="inline-label">
              <input
                type="checkbox"
                disabled={!!r.lead.locked}
                checked={!r.lead.locked && !skipped.has(r.lead.id)}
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
              {r.lead.locked ? ' · locked' : ''}
            </label>
            {r.members.length > 1 && (
              <button
                type="button"
                className="btn ghost"
                aria-label={`Ungroup ${r.lead.name}`}
                onClick={() => store.ungroupSticker(r.lead.id)}
              >
                Ungroup
              </button>
            )}
          </div>
        ))}
        {lead && picked.length > 1 && (
          <span className="meta">They take the settings of {lead.lead.name}.</span>
        )}
        <button
          type="button"
          className="btn"
          disabled={picked.length < 2}
          onClick={() =>
            store.groupStickerWith(
              lead!.lead.id,
              picked.filter((r) => r !== lead).map((r) => r.lead.id),
            )
          }
        >
          Group
        </button>
      </div>
    </fieldset>
  )
}
