import { useEffect, useRef, type ReactNode } from 'react'
import type { AppStore } from '../hooks/useAppStore'
import { onDialogClosed } from './onDialogClosed'
import { TextStickerForm } from './sidebar/TextStickerForm'
import { HelpLink, type OpenHelp } from './sidebar/ui'
import type { StickerWindow } from './stickerWindow'

/** Add text sticker, from the Stickers menu or panel. */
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
  if (!open) return null
  return (
    <Window title="Add text sticker" onClose={onClose} onHelp={onHelp}>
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

/** A modal box with a title, a help link and Cancel. */
function Window({
  title,
  onClose,
  onHelp,
  children,
}: {
  title: string
  onClose: () => void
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
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </dialog>
  )
}
