import { useEffect, useRef, useState } from 'react'
import { ISSUES_NEW_URL } from '../lib/bugReport'

const SEEN_KEY = 'spoolmark.alphaNoticeSeen'
const MOBILE_SEEN_KEY = 'spoolmark.mobileNoticeSeen'

/** A small screen, or a touch-only device (phones and tablets). */
const MOBILE_QUERY = '(max-width: 900px), (hover: none) and (pointer: coarse)'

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

function isMobileDevice(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.(MOBILE_QUERY).matches
}

/**
 * Shown on a first visit: Spoolmark is alpha software; report bugs on GitHub.
 * On a phone or tablet it also warns that Spoolmark isn't made for them, once
 * per browser, even if the alpha notice was already seen.
 */
export function AlphaNotice({ onDone }: { onDone?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const okRef = useRef<HTMLButtonElement>(null)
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
  useEffect(() => {
    if (!open) onDone?.()
  }, [open, onDone])

  const dismiss = () => {
    if (showAlpha) markSeen(SEEN_KEY)
    if (showMobile) markSeen(MOBILE_SEEN_KEY)
    ref.current?.close()
    setOpen(false)
  }

  if (!open) return null

  return (
    <dialog
      ref={ref}
      className="help-dialog alpha-notice"
      aria-labelledby="alpha-notice-title"
      onClose={dismiss}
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
              Spoolmark is <strong>alpha software</strong>. Things may break, change or behave
              unexpectedly. Your work is saved in this browser as you go, but keep a copy of your
              models and use Save project for anything you don't want to lose.
            </p>
            <p>
              Spoolmark is <strong>free and open source</strong> (AGPL-3.0), with no account and no
              tracking. Anything you make with it is yours, for any use, with no attribution. It
              was <strong>built with AI</strong>: Claude wrote most of the code, under human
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
          </>
        )}
        <div className="alpha-notice-actions">
          <button type="button" ref={okRef} className="btn primary" onClick={dismiss}>
            {showMobile ? 'Continue anyway' : 'Got it'}
          </button>
        </div>
      </div>
    </dialog>
  )
}
