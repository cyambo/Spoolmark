import { useEffect, useId, useRef } from 'react'
import { useGoogleFontsAllowed, useHiddenSlicers, useTagReaderEnabled, useTd1sEnabled } from '../hooks/usePreferences'
import { setGoogleFontsAllowed, setSlicerShown, setTagReaderEnabled, setTd1sEnabled } from '../lib/preferences'
import { isWebSerialSupported } from '../lib/td1s'
import { SLICER_NAMES, SLICER_TARGETS } from '../types'
import { onDialogClosed } from './onDialogClosed'

/**
 * File › Preferences…: choices for this browser that aren't part of a
 * project. Changes apply at once; Done just closes it.
 */
export function PreferencesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const googleFonts = useGoogleFontsAllowed()
  const hidden = useHiddenSlicers()
  const td1s = useTd1sEnabled()
  const tagReader = useTagReaderEnabled()
  const shownCount = SLICER_TARGETS.length - hidden.length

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
      onClose={onDialogClosed(() => {
        if (open) onClose()
      })}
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
            <legend>Slicers</legend>
            {SLICER_TARGETS.map((t) => {
              const shown = !hidden.includes(t)
              return (
                <label key={t} className="inline-label">
                  <input
                    type="checkbox"
                    checked={shown}
                    // One slicer always stays, or there would be nothing to export for.
                    disabled={shown && shownCount === 1}
                    onChange={(e) => setSlicerShown(t, e.target.checked)}
                  />
                  {SLICER_NAMES[t]}
                </label>
              )
            })}
            <p className="hint">
              Untick the slicers you don't use to hide them in the Printer panel. Picking a printer
              whose maker's slicer is hidden asks whether to turn it on.
            </p>
          </fieldset>
          <fieldset className="plain-fieldset preferences-group">
            <legend>Filaments</legend>
            <label className="inline-label">
              <input
                type="checkbox"
                checked={td1s}
                onChange={(e) => setTd1sEnabled(e.target.checked)}
              />
              Use a TD-1S scanner
            </label>
            <p className="hint">
              Shows <strong>Scan with TD-1 (USB)</strong> in the Filaments panel and wherever you
              add or change a filament, to read a spool's color and TD over USB.
              {isWebSerialSupported()
                ? ''
                : ' This browser can’t connect to USB devices: scanning needs Chrome or Edge on a desktop computer.'}
            </p>
            <label className="inline-label">
              <input
                type="checkbox"
                checked={tagReader}
                onChange={(e) => setTagReaderEnabled(e.target.checked)}
              />
              Use an NFC tag reader
            </label>
            <p className="hint">
              Shows <strong>Scan tag (USB)</strong> beside the TD-1 buttons, to read a spool's NFC tag
              (OpenSpool, TigerTag or Bambu Lab) with a PN532 reader over USB.
              {isWebSerialSupported()
                ? ''
                : ' This browser can’t connect to USB devices: scanning needs Chrome or Edge on a desktop computer.'}
            </p>
          </fieldset>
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
