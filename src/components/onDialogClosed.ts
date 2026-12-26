import type { SyntheticEvent } from 'react'

/**
 * `onClose` for a <dialog>. Chromium sends the close event with the next
 * frame, so on a slow machine it can arrive after the dialog has been opened
 * again (Cancel, then the same file once more) and would cancel the new one:
 * an event for a dialog that is open is old news. React also passes on the
 * close events of dialogs inside, which aren't this one's.
 */
export function onDialogClosed(closed: () => void) {
  return (e: SyntheticEvent<HTMLDialogElement>) => {
    if (e.target === e.currentTarget && !e.currentTarget.open) closed()
  }
}
