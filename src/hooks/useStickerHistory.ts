import { useCallback, useRef, useState, type RefObject } from 'react'
import type { Sticker } from '../types'
import { cloneStickers } from '../lib/stickerDefaults'
import { hasDistinct, popDistinct, pushSnapshot, sameStickers } from '../lib/stickerHistory'

/**
 * The stickers and their undo / redo history. Every change goes through
 * here so the history and `stickersRef` stay in step with the state.
 *
 * `stickersRef` holds the current stickers, updated in the same call as every
 * change. Edits and history read it rather than React's pending state, so the
 * history is never written from inside a state updater (React may run those
 * twice). The caller owns it (a plain useRef, starting empty) because its own
 * callbacks read it too.
 */
export function useStickerHistory(stickersRef: RefObject<Sticker[]>) {
  const [stickers, setStickers] = useState<Sticker[]>([])
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const pastRef = useRef<Sticker[][]>([])
  const futureRef = useRef<Sticker[][]>([])

  const syncHistoryFlags = useCallback(() => {
    setCanUndo(hasDistinct(pastRef.current, stickersRef.current))
    setCanRedo(hasDistinct(futureRef.current, stickersRef.current))
  }, [stickersRef])

  const setStickersNow = useCallback((next: Sticker[]) => {
    stickersRef.current = next
    setStickers(next)
  }, [stickersRef])

  /** Replace all stickers and forget the history (new model / project). */
  const resetStickers = useCallback(
    (next: Sticker[]) => {
      pastRef.current = []
      futureRef.current = []
      setStickersNow(next)
      syncHistoryFlags()
    },
    [setStickersNow, syncHistoryFlags],
  )

  /**
   * Change the stickers. `record` (default) saves the state before the change
   * as an undo step; live slider edits pass `record: false` after one
   * `checkpointHistory()`. Any real change clears redo.
   */
  const commitStickers = useCallback(
    (updater: (prev: Sticker[]) => Sticker[], opts?: { record?: boolean }) => {
      const prev = stickersRef.current
      const next = updater(prev)
      if (next === prev || sameStickers(prev, next)) return
      if (opts?.record !== false) pastRef.current = pushSnapshot(pastRef.current, cloneStickers(prev))
      futureRef.current = []
      setStickersNow(next)
      syncHistoryFlags()
    },
    [stickersRef, setStickersNow, syncHistoryFlags],
  )

  /**
   * Save the current state as an undo step before a live edit (slider drag,
   * typing). Repeats of the newest step are skipped, and undo skips steps
   * that match the current state, so a checkpoint with no edit after it
   * costs nothing. Redo is kept until something actually changes.
   */
  const checkpointHistory = useCallback(() => {
    pastRef.current = pushSnapshot(pastRef.current, cloneStickers(stickersRef.current))
    syncHistoryFlags()
  }, [stickersRef, syncHistoryFlags])

  /**
   * Step back (undo) or forward (redo) to the nearest state that differs from
   * now. Returns the restored stickers, or null when there was none.
   */
  const stepHistory = useCallback(
    (direction: 'undo' | 'redo'): Sticker[] | null => {
      const from = direction === 'undo' ? pastRef : futureRef
      const to = direction === 'undo' ? futureRef : pastRef
      const current = stickersRef.current
      const { snapshot, rest } = popDistinct(from.current, current)
      from.current = rest
      if (!snapshot) {
        syncHistoryFlags()
        return null
      }
      to.current = pushSnapshot(to.current, cloneStickers(current))
      const restored = cloneStickers(snapshot)
      setStickersNow(restored)
      syncHistoryFlags()
      return restored
    },
    [stickersRef, setStickersNow, syncHistoryFlags],
  )

  return {
    stickers,
    canUndo,
    canRedo,
    syncHistoryFlags,
    resetStickers,
    commitStickers,
    checkpointHistory,
    stepHistory,
  }
}
