import { useEffect, useId, useRef } from 'react'
import { useGoogleFontsAllowed } from '../hooks/usePreferences'
import { setGoogleFontsAllowed } from '../lib/preferences'

/**
 * File › Preferences…: choices for this browser that aren't part of a
 * project. Changes apply at once; Done just closes it.
 */
export function PreferencesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const googleFonts = useGoogleFontsAllowed()

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      className="import-dialog preferences-dialog"
      aria-labelledby={titleId}
      onClose={() => {
        if (open) onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {open ? (
        <form
          method="dialog"
          className="import-dialog-body preferences-body"
          onSubmit={(e) => {
            e.preventDefault()
            onClose()
          }}
        >
          <h2 id={titleId}>Preferences</h2>
          <fieldset className="plain-fieldset preferences-group">
            <legend>Privacy</legend>
            <label className="inline-label">
              <input
                type="checkbox"
                checked={googleFonts}
                onChange={(e) => setGoogleFontsAllowed(e.target.checked)}
              />
              Allow Google Fonts
            </label>
            <p className="hint">
              Text stickers can use any font from Google Fonts. Loading one downloads it from
              Google's servers, which see your IP address and browser and can log the request.
              It is the only outside service Spoolmark can contact. Turn this off and it never
              will; built-in fonts, fonts installed on your computer and font files still work.
            </p>
          </fieldset>
          <div className="dialog-actions">
            <button type="submit" className="btn primary" autoFocus>
              Done
            </button>
          </div>
        </form>
      ) : null}
    </dialog>
  )
}
