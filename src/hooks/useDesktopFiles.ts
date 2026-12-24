import { useEffect, useEffectEvent } from 'react'
import { openModelOrProject } from '../components/appActions'
import { desktopBridge } from '../lib/desktopMenu'
import type { AppStore } from './useAppStore'

/**
 * Desktop app: open the files the operating system hands over (double-click,
 * "Open with"). The app holds them until `ready`, so the last session's restore
 * can't finish afterwards and replace the file.
 */
export function useDesktopFiles(store: AppStore, ready: boolean, onOpened: () => void) {
  const open = useEffectEvent((name: string, bytes: Uint8Array<ArrayBuffer>) => {
    if (openModelOrProject(store, new File([bytes], name))) onOpened()
  })
  useEffect(() => {
    if (ready) desktopBridge()?.onOpenFile((name, bytes) => open(name, bytes))
  }, [ready])
}
