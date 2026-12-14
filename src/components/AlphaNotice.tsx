import { useEffect, useRef, useState } from 'react'
import { ISSUES_NEW_URL } from '../lib/bugReport'

const SEEN_KEY = 'spoolmark.alphaNoticeSeen'

function alreadySeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1'
  } catch {
    return false
  }
}

/** Shown on a first visit: Spoolmark is alpha software; report bugs on GitHub. */
export function AlphaNotice() {
  const ref = useRef<HTMLDialogElement>(null)
  const okRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(() => !alreadySeen())

  useEffect(() => {
    const d = ref.current
    if (open && d && !d.open) {
      d.showModal()
      okRef.current?.focus()
    }
  }, [open])

  const dismiss = () => {
    try {
      localStorage.setItem(SEEN_KEY, '1')
    } catch {
      // Storage may be unavailable (private mode); the notice shows again next visit.
    }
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
        <h2 id="alpha-notice-title">Welcome to Spoolmark</h2>
        <p>
          Spoolmark is <strong>alpha software</strong>. Things may break, change or behave
          unexpectedly, so keep a copy of your models and save your project often.
        </p>
        <p>
          If something goes wrong, please{' '}
          <a href={`${ISSUES_NEW_URL}?template=bug_report.yml`} target="_blank" rel="noreferrer">
            submit a bug report
          </a>{' '}
          on GitHub. You can also use <strong>Report a bug</strong> at the bottom of the left
          column, which fills in details about your setup for you.
        </p>
        <div className="alpha-notice-actions">
          <button type="button" ref={okRef} className="btn primary" onClick={dismiss}>
            Got it
          </button>
        </div>
      </div>
    </dialog>
  )
}
