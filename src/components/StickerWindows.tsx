import { useEffect, useRef, type ReactNode } from 'react'
import type { AppStore } from '../hooks/useAppStore'
import { onDialogClosed } from './onDialogClosed'
import { PatternStickerForm } from './sidebar/PatternStickerForm'
import { QrStickerForm } from './sidebar/QrStickerForm'
import { TextStickerForm } from './sidebar/TextStickerForm'
import { HelpLink, type OpenHelp } from './sidebar/ui'
import type { StickerWindow } from './stickerWindow'

const TITLES: Record<StickerWindow, string> = {
  text: 'Add text sticker',
  qr: 'Add QR code',
  pattern: 'Add pattern',
}

/** Add text, QR code or pattern, from the Stickers menu or panel. */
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
  const report = (fallback: string) => (err: unknown) =>
    store.notify(err instanceof Error ? err.message : fallback)
  return (
    <Window key={open} title={TITLES[open]} onClose={onClose} onHelp={onHelp}>
      {open === 'text' && (
        <TextStickerForm
          submitLabel="Add"
          store={store}
          onCancel={onClose}
          onSubmit={(text, css, filamentId) => {
            onClose()
            return store.beginPlaceTextSticker(text, css, filamentId).catch(report('Text failed'))
          }}
        />
      )}
      {open === 'qr' && (
        <QrStickerForm
          submitLabel="Add"
          onCancel={onClose}
          onSubmit={(qr) => {
            onClose()
            store.beginPlaceQrSticker(qr)
          }}
        />
      )}
      {open === 'pattern' && (
        <PatternStickerForm
          submitLabel="Add"
          onCancel={onClose}
          onError={store.notify}
          onSubmit={(pattern) => {
            onClose()
            void store.beginPlacePatternSticker(pattern).catch(report('Pattern failed'))
          }}
        />
      )}
    </Window>
  )
}

/** A modal box with a title and a help link; its content brings its own Cancel. */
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
      </div>
    </dialog>
  )
}
