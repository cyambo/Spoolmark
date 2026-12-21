import { useEffect, useRef, useState } from 'react'
import type * as THREE from 'three'
import type { AppStore } from '../hooks/useAppStore'
import { useExamplesAvailable } from '../hooks/useExamplesAvailable'
import { useGoogleFontsAllowed, useTagReaderEnabled, useTd1sEnabled } from '../hooks/usePreferences'
import { isWebSerialSupported } from '../lib/td1s'
import { resolveObjectFilament } from '../lib/objectFilament'
import { setGoogleFontsAllowed, setTagReaderEnabled, setTd1sEnabled } from '../lib/preferences'
import { FilamentSettings } from './sidebar/FilamentsPanel'
import { PrinterSettings } from './sidebar/PrinterPanel'
import type { OpenHelp } from './sidebar/ui'

/** What to do once the setup closes. */
export type SetupNext = 'tour' | 'model' | 'example'

const STEPS = ['printer', 'filaments', 'fonts', 'start'] as const
type StepId = (typeof STEPS)[number]

const TITLES: Record<StepId, string> = {
  printer: 'Your printer and slicer',
  filaments: 'Your filaments',
  fonts: 'Fonts from Google',
  start: "You're set up",
}

/**
 * First-visit setup, between the welcome notice and the tour: the printer and
 * slicer, the filaments (and whether the user has a TD-1S), whether Google Fonts may be used, and where to
 * start. Each step shows the same controls as its panel, so nothing here is
 * a separate setting, and every step can be skipped and changed later.
 */
export function SetupDialog({
  open,
  store,
  geometry,
  onHelp,
  onClose,
}: {
  open: boolean
  store: AppStore
  geometry: THREE.BufferGeometry | null
  onHelp: OpenHelp
  /** Called once when the setup closes, with where to go next. */
  onClose: (next: SetupNext) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const [index, setIndex] = useState(0)
  const step = STEPS[index]!
  // Not offered while the gallery is empty: it would open to "No examples yet".
  const haveExamples = useExamplesAvailable(open)
  // Esc and Skip setup both fall through to the tour, as before the setup existed.
  const nextOnClose = useRef<SetupNext>('tour')

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      nextOnClose.current = 'tour'
      setIndex(0)
      d.showModal()
    } else if (!open && d.open) d.close()
  }, [open])

  // Each step starts at its title, so a screen reader reads it and the
  // browser doesn't focus (and outline) the scrolling step body instead.
  useEffect(() => {
    if (open) titleRef.current?.focus()
  }, [open, index])

  const finish = (next: SetupNext) => {
    nextOnClose.current = next
    ref.current?.close()
  }

  const goNext = () => {
    // Going on from the filaments step says they are the user's own, which
    // ends the "set these to your spools first" notes in the panels.
    if (step === 'filaments' && store.filamentsNeedSetup) store.confirmFilaments()
    setIndex((i) => Math.min(STEPS.length - 1, i + 1))
  }

  const objectFilament = resolveObjectFilament(store.filaments, store.baseFilamentId)

  return (
    <dialog
      ref={ref}
      className="help-dialog setup-dialog"
      aria-labelledby="setup-title"
      onClose={(e) => {
        // React passes on close events from the dialogs inside (the too-big
        // warning, the filament pickers): only this dialog's own close ends it.
        if (e.target === e.currentTarget) onClose(nextOnClose.current)
      }}
    >
      {open ? (
        <div className="setup-body">
          <header className="setup-head">
            <p className="meta">
              Set up Spoolmark · step {index + 1} of {STEPS.length}
            </p>
            <h2 id="setup-title" ref={titleRef} tabIndex={-1}>
              {TITLES[step]}
            </h2>
          </header>
          <div className="setup-content panel" data-setup-step={step}>
            {step === 'printer' && (
              <>
                <p className="setup-lead">
                  Pick the printer you print on. Its maker's slicer is picked with it (Bambu Studio
                  for Bambu Lab, PrusaSlicer for Prusa, Snapmaker Orca for Snapmaker, Orca for the
                  rest); change it below if you use another. Then pick how it's fed (an AMS, MMU3
                  and so on), the nozzle and the layer height you slice with.
                </p>
                <PrinterSettings
                  store={store}
                  geometry={geometry}
                  idPrefix="setup-"
                  showSaved={false}
                />
              </>
            )}
            {step === 'filaments' && (
              <>
                <p className="setup-lead">
                  Set these to the spools you have. Sticker colors are mixed from them, so the
                  preview only looks like your print once they match. Choose the{' '}
                  <strong>object filament</strong> the model prints in, and add the others from{' '}
                  <strong>Browse FilamentColors…</strong>, your <strong>My filaments</strong> or by
                  hand.
                </p>
                <FilamentSettings
                  store={store}
                  objectFilament={objectFilament}
                  unusedIds={[]}
                  onHelp={onHelp}
                />
                <Td1sChoice />
                <TagReaderChoice />
              </>
            )}
            {step === 'fonts' && <FontsStep />}
            {step === 'start' && (
              <>
                <p className="setup-lead">
                  Everything here is in the Printer and Filaments panels, and the TD-1S scanner and
                  Google Fonts are in <strong>Preferences…</strong> (File menu), so you can change it
                  any time. Where would you like
                  to start?
                </p>
                <div className="setup-start">
                  <button type="button" className="btn primary" onClick={() => finish('tour')}>
                    Take the tour
                  </button>
                  <button type="button" className="btn" onClick={() => finish('model')}>
                    Open a model
                  </button>
                  {haveExamples && (
                    <button type="button" className="btn" onClick={() => finish('example')}>
                      Try an example
                    </button>
                  )}
                </div>
                <p className="hint">
                  The tour shows where everything is. You can take it any time from{' '}
                  <strong>Help</strong>.
                </p>
              </>
            )}
          </div>
          <footer className="tour-actions setup-actions">
            {step !== 'start' && (
              <button type="button" className="btn ghost tour-skip" onClick={() => finish('tour')}>
                Skip setup
              </button>
            )}
            <div className="tour-dots" aria-hidden="true">
              {STEPS.map((s, i) => (
                <span key={s} className={i === index ? 'on' : undefined} />
              ))}
            </div>
            {index > 0 && (
              <button type="button" className="btn ghost" onClick={() => setIndex(index - 1)}>
                Back
              </button>
            )}
            {step !== 'start' && (
              <button type="button" className="btn primary" onClick={goNext}>
                Next
              </button>
            )}
          </footer>
        </div>
      ) : null}
    </dialog>
  )
}

/**
 * Whether the user has a TD-1S: the same switch as Use a TD-1S scanner in
 * Preferences. Ticking it shows Scan with TD-1 (USB) in the Filaments panel.
 */
function Td1sChoice() {
  const enabled = useTd1sEnabled()
  return (
    <label className="setup-choice">
      <input type="checkbox" checked={enabled} onChange={(e) => setTd1sEnabled(e.target.checked)} />
      <span>
        <strong>I have a TD-1S scanner</strong>
        <span className="hint">
          Shows <strong>Scan with TD-1 (USB)</strong> in the Filaments panel, to read a spool's
          color and TD over USB.
          {isWebSerialSupported() ? '' : ' Scanning needs Chrome or Edge on a desktop computer.'}{' '}
          Preferences (File menu) can change it later.
        </span>
      </span>
    </label>
  )
}

/**
 * Whether the user has an NFC tag reader: the same switch as Use an NFC tag
 * reader in Preferences. Ticking it shows Scan tag (USB) beside the TD-1 buttons.
 */
function TagReaderChoice() {
  const enabled = useTagReaderEnabled()
  return (
    <label className="setup-choice">
      <input type="checkbox" checked={enabled} onChange={(e) => setTagReaderEnabled(e.target.checked)} />
      <span>
        <strong>I have an NFC tag reader</strong>
        <span className="hint">
          Shows <strong>Scan tag (USB)</strong> in the Filaments panel, to read a spool's tag
          (OpenSpool, TigerTag or Bambu Lab) with a PN532 reader.
          {isWebSerialSupported() ? '' : ' Scanning needs Chrome or Edge on a desktop computer.'}{' '}
          Preferences (File menu) can change it later.
        </span>
      </span>
    </label>
  )
}

/**
 * Ask once whether Spoolmark may download fonts from Google Fonts: the same
 * switch as Allow Google Fonts in Preferences, shown with its current value.
 */
function FontsStep() {
  const allowed = useGoogleFontsAllowed()
  const setAllowed = setGoogleFontsAllowed
  return (
    <>
      <p className="setup-lead">
        Text stickers can use the built-in font, fonts installed on this computer, a font file, or
        any family from Google Fonts. Spoolmark runs in your browser and sends nothing anywhere;
        Google Fonts is the one exception. Loading a font from it downloads it from Google's
        servers, which see your IP address, as with any website.
      </p>
      <div className="setup-choices" role="radiogroup" aria-label="Google Fonts">
        <label className="setup-choice">
          <input type="radio" name="setup-google-fonts" checked={!allowed} onChange={() => setAllowed(false)} />
          <span>
            <strong>Don't use Google Fonts</strong>
            <span className="hint">
              Spoolmark never contacts Google. Preferences (File menu) can turn it on later.
            </span>
          </span>
        </label>
        <label className="setup-choice">
          <input type="radio" name="setup-google-fonts" checked={allowed} onChange={() => setAllowed(true)} />
          <span>
            <strong>Allow Google Fonts</strong>
            <span className="hint">A font is only downloaded when you load it for a text sticker.</span>
          </span>
        </label>
      </div>
    </>
  )
}
