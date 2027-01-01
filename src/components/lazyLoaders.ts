import { useState } from 'react'

/*
 * Dialogs a visit may never open are split out of the first download, so
 * the page starts sooner. Each loads the first time it opens, and
 * preloadLazyParts fetches them all once the page is idle, so opening one
 * later doesn't wait on the network.
 */

export const loaders = {
  help: () => import('./HelpDialog'),
  tour: () => import('./Tour'),
  setup: () => import('./SetupDialog'),
  preferences: () => import('./PreferencesDialog'),
  gallery: () => import('./ExampleGallery'),
  icons: () => import('./IconPickerDialog'),
  printPhoto: () => import('./PrintPhotoPanel'),
  editImage: () => import('./sidebar/EditImageDialog'),
}

/**
 * Fetch every split-out part once the browser is idle (or after a short
 * wait where requestIdleCallback is missing, as in Safari). Failures are
 * ignored: the part loads again when it is opened.
 */
export function preloadLazyParts(): () => void {
  const run = () => {
    for (const load of Object.values(loaders)) load().catch(() => {})
  }
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(run, { timeout: 4000 })
    return () => window.cancelIdleCallback(id)
  }
  const id = window.setTimeout(run, 1500)
  return () => window.clearTimeout(id)
}

/**
 * True from the first time `open` is true. A lazy dialog is mounted from
 * then on, so it keeps its state and its close behavior as before; until
 * then nothing waits on its code.
 */
export function useOpenedOnce(open: boolean): boolean {
  const [opened, setOpened] = useState(open)
  if (open && !opened) setOpened(true)
  return opened || open
}
