import { useEffect, useId, useRef } from 'react'
import type { AppStore } from '../hooks/useAppStore'
import {
  useGoogleFontsAllowed,
  useHiddenSlicers,
} from '../hooks/usePreferences'
import { bugReportUrl } from '../lib/bugReport'
import { desktopBridge } from '../lib/desktopMenu'
import { isNeutralAdjust } from '../lib/imageAdjust'
import { stickerHasRelief } from '../lib/stickerRelief'
import { isWebSerialSupported } from '../lib/td1s'
import { resetSpoolmark } from './appActions'
import { onDialogClosed } from './onDialogClosed'
import { HelpLink, type OpenHelp } from './sidebar/ui'

/**
 * Help › System…: the latest status message, Reset Spoolmark and the license
 * line. It stays mounted while shut, so the status is always in the page.
 */
export function SystemDialog({
  open,
  onClose,
  store,
  unusedFilamentCount,
  onHelp,
}: {
  open: boolean
  onClose: () => void
  store: AppStore
  unusedFilamentCount: number
  onHelp: OpenHelp
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const googleFonts = useGoogleFontsAllowed()
  const hiddenSlicers = useHiddenSlicers()

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      className="import-dialog system-dialog"
      aria-labelledby={titleId}
      onClose={onDialogClosed(() => {
        if (open) onClose()
      })}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="import-dialog-body system-body">
        <div className="system-head">
          <h2 id={titleId}>System</h2>
          <HelpLink
            topic="system"
            label="System"
            // Help opens in place of this dialog, not under it.
            onHelp={(topic) => {
              onClose()
              onHelp(topic)
            }}
          />
          <button type="button" className="btn ghost icon" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        {store.status ? (
          <p className="status" role="status">
            {store.status}
          </p>
        ) : (
          <p className="hint">No messages yet.</p>
        )}
        <button
          type="button"
          className="btn ghost danger tiny system-reset"
          title="Forget every saved setting, filament and printer in this browser and start fresh"
          onClick={resetSpoolmark}
        >
          Reset Spoolmark
        </button>
        <div className="dialog-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
        <p className="system-legal">
          Free and open source under{' '}
          <a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noreferrer">
            AGPL-3.0-or-later
          </a>
          {' · Built with Claude · '}
          <a href="https://github.com/cyambo/Spoolmark" target="_blank" rel="noreferrer">
            Source code
          </a>
          {' · '}
          <a
            href="https://github.com/cyambo/Spoolmark/discussions"
            target="_blank"
            rel="noreferrer"
            title="Ask a question, share a print or suggest an idea on GitHub"
          >
            Discussions
          </a>
          {' · '}
          <a
            href={bugReportUrl({
              version: __APP_VERSION__,
              commit: __APP_COMMIT__,
              slicerTarget: store.slicerTarget,
              layerHeightMm: store.layerHeightMm,
              mixSublayers: store.mixSublayers,
              changeSeconds: store.changeSecondsCustom ? store.changeSeconds : null,
              modelKind: store.modelKind,
              stickerCount: store.stickers.length,
              adjustedStickerCount: store.stickers.filter((s) => !isNeutralAdjust(s.adjust)).length,
              reliefStickerCount: store.stickers.filter((s) => stickerHasRelief(s)).length,
              filamentCount: store.filaments.length,
              unusedFilamentCount,
              userAgent: navigator.userAgent,
              webSerial: isWebSerialSupported(),
              googleFonts,
              hiddenSlicers,
              desktop: !!desktopBridge(),
              offlineCopy: !!navigator.serviceWorker?.controller,
              location: window.location.origin + window.location.pathname,
            })}
            target="_blank"
            rel="noreferrer"
            title="Opens a new GitHub issue with diagnostics filled in. Nothing is sent until you submit it."
          >
            Report a bug
          </a>
          {' · '}
          <a href="https://buymeacoffee.com/_cristiana" target="_blank" rel="noreferrer">
            Buy me a coffee
          </a>
          {' · '}
          <a
            href={`${import.meta.env.BASE_URL}THIRD_PARTY_NOTICES.md`}
            target="_blank"
            rel="noreferrer"
          >
            Notices
          </a>
          {' · '}
          <span className="app-version" title={`Build ${__APP_COMMIT__}`}>
            v{__APP_VERSION__}
          </span>
        </p>
      </div>
    </dialog>
  )
}
