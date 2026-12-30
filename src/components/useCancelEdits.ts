import { useCallback, useEffect, useEffectEvent, useRef } from 'react'
import type { AppStore } from '../hooks/useAppStore'

/**
 * A window's Cancel button: call the result to put back what was changed since
 * `open` became true. Closing any other way keeps the changes.
 */
export function useCancelEdits(store: AppStore, open: boolean): () => void {
  const revert = useRef<(() => void) | null>(null)
  const begin = useEffectEvent(() => {
    revert.current = store.beginEdit()
  })
  useEffect(() => {
    if (open) begin()
  }, [open])
  return useCallback(() => revert.current?.(), [])
}
