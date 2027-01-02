import { useEffect, useEffectEvent } from 'react'
import { sharedProjectBytes } from '../lib/shareLink'
import type { AppStore } from './useAppStore'

/**
 * Opens the project a share link carries, once the last session is back, so
 * that replacing it is asked about as opening any project file is.
 */
export function useShareLink(store: AppStore, ready: boolean, dismissRestored: () => void) {
  const openShared = useEffectEvent(() => {
    const { hash, pathname, search } = window.location
    let bytes: Uint8Array | null = null
    try {
      bytes = sharedProjectBytes(hash)
    } catch {
      store.notify('That share link is cut off or damaged')
    }
    if (!bytes && !hash.startsWith('#project=')) return
    // Once: a reload mustn't open it again over later work.
    window.history.replaceState(null, '', pathname + search)
    if (!bytes) return
    dismissRestored()
    store.openProjectFile(new File([bytes as BlobPart], 'Shared project.spoolmark'))
  })
  useEffect(() => {
    if (!ready) return
    openShared()
    // A link pasted into this tab only changes the part after the #.
    const onHashChange = () => openShared()
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [ready])
}
