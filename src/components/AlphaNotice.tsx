import { useEffect, useRef, useState } from 'react'
import { ISSUES_NEW_URL } from '../lib/bugReport'
import { MOBILE_NOTICE_SEEN_KEY, WELCOME_SEEN_KEY } from '../lib/layoutKeys'
import { isMobileDevice } from '../lib/mobileDevice'
import { onDialogClosed } from './onDialogClosed'

const SEEN_KEY = WELCOME_SEEN_KEY
const MOBILE_SEEN_KEY = MOBILE_NOTICE_SEEN_KEY

function seen(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function markSeen(key: string) {
  try {
    localStorage.setItem(key, '1')
  } catch {
    // Storage may be unavailable (private mode); the notice shows again next visit.
  }
}

/** What the visitor chose on the welcome card; undefined when it never showed or was dismissed. */
export type WelcomeChoice = 'demo' | 'model'

/**
 * Shown on a first visit. It leads with what Spoolmark does and two ways in:
 * see a demo (a finished sticker on a model, one click) or open your own
 * model. The alpha, AI and license details are one fold away so they don't
 * bury that. On a phone or tablet it warns once per browser that Spoolmark
 * isn't made for them, even if the welcome was already seen.
 */
export function AlphaNotice({ onDone }: { onDone?: (choice?: WelcomeChoice) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const okRef = useRef<HTMLButtonElement>(null)
  const choice = useRef<WelcomeChoice | undefined>(undefined)
  const [showAlpha] = useState(() => !seen(SEEN_KEY))
  const [showMobile] = useState(() => isMobileDevice() && !seen(MOBILE_SEEN_KEY))
  const [open, setOpen] = useState(showAlpha || showMobile)

  useEffect(() => {
    const d = ref.current
    if (open && d && !d.open) {
      d.showModal()
      okRef.current?.focus()
    }
  }, [open])

  // Tell the app once the notice is out of the way (at once if it never showed).
  // Only once: the app's callback changes with its state, and running it again
  // would reopen the demo or the file picker on every render.
  const told = useRef(false)
  useEffect(() => {
    if (open || told.current) return
    told.current = true
    onDone?.(choice.current)
  }, [open, onDone])

  const dismiss = () => {
    if (showAlpha) markSeen(SEEN_KEY)
    if (showMobile) markSeen(MOBILE_SEEN_KEY)
    ref.current?.close()
    setOpen(false)
  }

  const choose = (next: WelcomeChoice) => {
    choice.current = next
    dismiss()
  }

  if (!open) return null

  return (
    <dialog
      ref={ref}
      className="help-dialog alpha-notice"
      aria-labelledby="alpha-notice-title"
      onClose={(e) => onDialogClosed(dismiss)(e)}
    >
      <div className="alpha-notice-body">
        <h2 id="alpha-notice-title">
          {showAlpha ? 'Welcome to Spoolmark' : 'Spoolmark on a phone or tablet'}
        </h2>
        {showMobile && (
          <p className="alpha-notice-warn">
            <strong>Spoolmark isn't optimized for phones and tablets.</strong> The layout may not fit
            your screen and some features may not work. For the best results, use a desktop or
            laptop browser.
          </p>
        )}
        {showAlpha && (
          <>
            <p>
              Put images and text on your 3D prints, in the colors of your own filaments. It all
              runs in your browser: nothing is uploaded.
            </p>
            <details className="alpha-notice-more">
              <summary>About this alpha</summary>
              <p>
                Spoolmark is <strong>alpha software</strong>. Things may break, change or behave
                unexpectedly. Your work is saved in this browser as you go, but keep a copy of your
                models and use Save project for anything you don't want to lose.
              </p>
              <p>
                Spoolmark is <strong>free and open source</strong> (AGPL-3.0), with no account and
                no tracking. Anything you make with it is yours, for any use, with no attribution.
                It was <strong>built with AI</strong>: Claude wrote most of the code, under human
                direction and testing.
              </p>
              <p>
                If something goes wrong, please{' '}
                <a href={`${ISSUES_NEW_URL}?template=bug_report.yml`} target="_blank" rel="noreferrer">
                  submit a bug report
                </a>{' '}
                on GitHub. You can also use <strong>Report a bug</strong> in the{' '}
                <strong>System</strong> panel at the bottom of the right column, which fills in
                details about your setup for you.
              </p>
            </details>
          </>
        )}
        <div className="alpha-notice-actions">
          {showMobile || !showAlpha ? (
            <button type="button" ref={okRef} className="btn primary" onClick={dismiss}>
              Continue anyway
            </button>
          ) : (
            <>
              <button type="button" className="btn" onClick={() => choose('model')}>
                Open my model
              </button>
              <button type="button" ref={okRef} className="btn primary" onClick={() => choose('demo')}>
                See a demo
              </button>
            </>
          )}
        </div>
      </div>
    </dialog>
  )
}
