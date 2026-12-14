import { useCallback, useMemo, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import type { Sticker, StickerText } from '../types'
import { loadStampGrouping, saveStampGrouping, type StampGrouping } from '../lib/appSettings'
import {
  clampBrushSize,
  DEFAULT_BRUSH,
  moveScaleAfterWheel,
  scaledSize,
  stampPlacement,
  wrapSpinDeg,
  type StickerBrush,
} from '../lib/stickerBrush'
import { defaultStickerFields, stampTemplate } from '../lib/stickerDefaults'
import { nextStickerName, rotationAfterMove } from '../lib/stickerFrame'
import { mergeIntoGroup } from '../lib/stickerGroups'
import {
  ensureTextStickerFont,
  fileToStickerDataUrl,
  renderTextSticker,
  type TextStickerOptions,
} from '../lib/stickerImageOps'
import type { CommitStickers } from './useStickerHistory'

export type PlacementHit = {
  position: [number, number, number]
  normal: [number, number, number]
  /** Model up axis: new stickers stand upright on it, moves keep their spin. */
  up?: [number, number, number]
  /** Default edge (mm) for new stickers on this model. */
  size?: number
  /** Image width / height for new stickers. */
  aspect?: number
}

type PlacementDeps = {
  stickers: Sticker[]
  stickersRef: RefObject<Sticker[]>
  commitStickers: CommitStickers
  setSelectedStickerId: Dispatch<SetStateAction<string | null>>
  setStatus: (s: string) => void
  /** New stickers: Mix colors starts from the filament count, Detail from the nozzle. */
  filamentCount: number
  nozzleMm: number
}

/**
 * Clicking stickers onto the model: placing a new one, stamping more copies
 * of it, moving one, and the merge offer when a stamp run ends.
 */
export function usePlacement({
  stickers,
  stickersRef,
  commitStickers,
  setSelectedStickerId,
  setStatus,
  filamentCount,
  nozzleMm,
}: PlacementDeps) {
  const [placeMode, setPlaceMode] = useState(false)
  const [pendingImage, setPendingImage] = useState<string | null>(null)
  const [repositionId, setRepositionId] = useState<string | null>(null)
  const pendingImageRef = useRef<string | null>(null)
  /** Text and font of the text sticker being placed, or null for an image. */
  const pendingTextRef = useRef<StickerText | null>(null)
  const repositionIdRef = useRef<string | null>(null)
  /** Moving a sticker: ⌘/Ctrl/Alt+scroll resizes it by this factor. */
  const [moveScale, setMoveScaleState] = useState(1)
  const moveScaleRef = useRef(1)
  /**
   * Stamp mode: placing a new sticker keeps placement on, and each further
   * click stamps another copy. The copy follows the last stamp (by id, so
   * panel edits to it carry on to the next one); the snapshot covers that
   * stamp being deleted or undone mid-run.
   */
  const [stampSourceId, setStampSourceId] = useState<string | null>(null)
  const [stampSnapshot, setStampSnapshot] = useState<Sticker | null>(null)
  const stampSourceIdRef = useRef<string | null>(null)
  const stampSnapshotRef = useRef<Sticker | null>(null)
  const [stampCount, setStampCount] = useState(0)
  const stampCountRef = useRef(0)
  /** Ids stamped in the current run, for the merge offer when it ends. */
  const stampRunIdsRef = useRef<string[]>([])
  /** Sticker mode's Size / Rotate: applied to the preview and every stamp. */
  const [brush, setBrushState] = useState<StickerBrush>(DEFAULT_BRUSH)
  const brushRef = useRef<StickerBrush>(DEFAULT_BRUSH)
  /** A finished stamp run waiting on "Keep separate" / "Merge into one". */
  const [mergeOffer, setMergeOffer] = useState<string[] | null>(null)
  const [stampGrouping, setStampGroupingState] = useState<StampGrouping>(() => loadStampGrouping())

  const setStampSource = useCallback((sticker: Sticker | null, count = 0) => {
    if (!sticker) stampRunIdsRef.current = []
    stampSourceIdRef.current = sticker?.id ?? null
    stampSnapshotRef.current = sticker
    stampCountRef.current = count
    setStampSourceId(sticker?.id ?? null)
    setStampSnapshot(sticker)
    setStampCount(count)
  }, [])

  const setBrush = useCallback((patch: Partial<StickerBrush>) => {
    const cur = brushRef.current
    const next: StickerBrush = {
      size: patch.size === undefined ? cur.size : patch.size === null ? null : clampBrushSize(patch.size),
      spinDeg: patch.spinDeg === undefined ? cur.spinDeg : wrapSpinDeg(patch.spinDeg),
      wrapBack: patch.wrapBack ?? cur.wrapBack,
    }
    brushRef.current = next
    setBrushState(next)
  }, [])

  /** ⌘/Ctrl/Alt+scroll while moving a sticker: resize it with the move. */
  const scaleMove = useCallback(
    (deltaY: number) => {
      const id = repositionIdRef.current
      const sticker = id ? stickersRef.current.find((s) => s.id === id) : null
      if (!sticker) return
      const next = moveScaleAfterWheel(sticker, moveScaleRef.current, deltaY)
      moveScaleRef.current = next
      setMoveScaleState(next)
      const { width, height } = scaledSize(sticker, next)
      setStatus(`Click the model to move the sticker · ${Math.round(Math.max(width, height) * 10) / 10} mm`)
    },
    [stickersRef, setStatus],
  )

  const clearPlacement = useCallback(() => {
    pendingImageRef.current = null
    repositionIdRef.current = null
    moveScaleRef.current = 1
    setMoveScaleState(1)
    setPendingImage(null)
    setRepositionId(null)
    setPlaceMode(false)
    setStampSource(null)
  }, [setStampSource])

  /** Drop a move in progress whose sticker no longer exists (after undo / redo). */
  const dropStalePlacement = useCallback(
    (next: Sticker[]) => {
      const moving = repositionIdRef.current
      if (moving && !next.some((s) => s.id === moving)) clearPlacement()
    },
    [clearPlacement],
  )

  /** End placement if it is moving this sticker (or one of these). */
  const stopMoving = useCallback(
    (ids: string | Set<string>) => {
      const moving = repositionIdRef.current
      if (moving && (typeof ids === 'string' ? ids === moving : ids.has(moving))) clearPlacement()
    },
    [clearPlacement],
  )

  const beginPlaceSticker = useCallback(
    (imageDataUrl: string) => {
      pendingImageRef.current = imageDataUrl
      pendingTextRef.current = null
      repositionIdRef.current = null
      setPendingImage(imageDataUrl)
      setRepositionId(null)
      setPlaceMode(true)
      setStampSource(null)
      setMergeOffer(null)
      brushRef.current = DEFAULT_BRUSH
      setBrushState(DEFAULT_BRUSH)
      setSelectedStickerId(null)
      setStatus('Click the model to place the sticker — keep clicking to stamp more, Esc when done')
    },
    [setStampSource, setSelectedStickerId, setStatus],
  )

  const beginPlaceTextSticker = useCallback(
    async (text: StickerText, fontFamily: string) => {
      const options: TextStickerOptions = { text: text.text, color: text.color, bold: text.bold, fontFamily }
      await ensureTextStickerFont(options)
      beginPlaceSticker(renderTextSticker(options))
      pendingTextRef.current = text
      setStatus('Click the model to place the text sticker')
    },
    [beginPlaceSticker, setStatus],
  )

  const beginPlaceImageFile = useCallback(
    async (file: File) => beginPlaceSticker(await fileToStickerDataUrl(file)),
    [beginPlaceSticker],
  )

  const beginRepositionSticker = useCallback(
    (id: string) => {
      const sticker = stickersRef.current.find((s) => s.id === id)
      if (!sticker) return
      if (sticker.locked) {
        setStatus(`${sticker.name} is locked — unlock it to move it`)
        return
      }
      pendingImageRef.current = sticker.imageDataUrl
      repositionIdRef.current = id
      moveScaleRef.current = 1
      setMoveScaleState(1)
      setPendingImage(sticker.imageDataUrl)
      setRepositionId(id)
      setPlaceMode(true)
      setStampSource(null)
      setSelectedStickerId(id)
      setStatus('Click the model to move the sticker')
    },
    [stickersRef, setStampSource, setSelectedStickerId, setStatus],
  )

  const placeStickerAt = useCallback(
    (hit: PlacementHit) => {
      const movingId = repositionIdRef.current
      if (movingId) {
        commitStickers((prev) =>
          prev.map((s) =>
            s.id === movingId
              ? {
                  ...s,
                  position: hit.position,
                  normal: hit.normal,
                  rotation: hit.up ? rotationAfterMove(s, hit.normal, hit.up) : s.rotation,
                  ...scaledSize(s, moveScaleRef.current),
                }
              : s,
          ),
        )
        setSelectedStickerId(movingId)
        clearPlacement()
        setStatus('Sticker moved')
        return
      }
      const image = pendingImageRef.current
      if (!image) return
      const names = stickersRef.current.map((s) => s.name)
      // Later stamps copy the last one's settings (mode, mapping, colours,
      // flips…); size and spin come from the brush.
      const template = stampTemplate(stickersRef.current, stampSourceIdRef.current, stampSnapshotRef.current)
      const base: Sticker = template
        ? { ...template, locked: undefined, hidden: undefined, groupId: undefined }
        : {
            ...defaultStickerFields(image, '', filamentCount, nozzleMm),
            text: pendingTextRef.current ?? undefined,
          }
      const sticker: Sticker = {
        ...base,
        id: crypto.randomUUID(),
        name: nextStickerName(names),
        position: hit.position,
        normal: hit.normal,
        ...stampPlacement(brushRef.current, hit, template ? template.width / template.height : hit.aspect),
      }
      commitStickers((prev) => [...prev, sticker])
      setSelectedStickerId(sticker.id)
      const count = stampCountRef.current + 1
      const runIds = [...stampRunIdsRef.current, sticker.id]
      setStampSource(sticker, count)
      stampRunIdsRef.current = runIds
      setStatus(
        count === 1
          ? 'Sticker placed — click again to stamp another, Esc or Done to finish'
          : `Stamped ${count} — click to stamp another, Esc or Done to finish`,
      )
    },
    [
      stickersRef,
      filamentCount,
      nozzleMm,
      commitStickers,
      clearPlacement,
      setStampSource,
      setSelectedStickerId,
      setStatus,
    ],
  )

  /** Merge these stickers into one group; false when fewer than two are left. */
  const mergeStickers = useCallback(
    (ids: string[]) => {
      const live = ids.filter((id) => stickersRef.current.some((s) => s.id === id))
      setMergeOffer(null)
      if (live.length < 2) return false
      commitStickers((prev) => mergeIntoGroup(prev, live, crypto.randomUUID()))
      setSelectedStickerId(live[0]!)
      return true
    },
    [stickersRef, commitStickers, setSelectedStickerId],
  )

  const setStampGrouping = useCallback((pref: StampGrouping) => {
    saveStampGrouping(pref)
    setStampGroupingState(pref)
  }, [])

  /** Answer the merge offer from the last stamp run. */
  const resolveMergeOffer = useCallback(
    (merge: boolean, remember = false) => {
      const ids = (mergeOffer ?? []).filter((id) => stickersRef.current.some((s) => s.id === id))
      if (remember) setStampGrouping(merge ? 'merge' : 'separate')
      if (merge && mergeStickers(ids)) {
        setStatus(`Merged ${ids.length} stickers into one group`)
        return
      }
      setMergeOffer(null)
      if (!merge) setStatus(`Kept ${ids.length} separate stickers`)
    },
    [mergeOffer, stickersRef, mergeStickers, setStampGrouping, setStatus],
  )

  const cancelPlaceMode = useCallback(() => {
    const stamped = stampCountRef.current
    const runIds = stampRunIdsRef.current.filter((id) => stickersRef.current.some((s) => s.id === id))
    clearPlacement()
    if (runIds.length >= 2) {
      if (stampGrouping === 'merge') {
        mergeStickers(runIds)
        setStatus(`Done placing — merged ${runIds.length} stickers into one group`)
        return
      }
      if (stampGrouping === 'ask') {
        setMergeOffer(runIds)
        setStatus(`Done placing — ${runIds.length} stickers placed`)
        return
      }
    }
    setStatus(
      stamped ? `Done placing — ${stamped} sticker${stamped === 1 ? '' : 's'} placed` : 'Placement cancelled',
    )
  }, [stickersRef, clearPlacement, stampGrouping, mergeStickers, setStatus])

  /** A new model or project: stop placing and forget the merge offer. */
  const resetPlacement = useCallback(() => {
    clearPlacement()
    setMergeOffer(null)
  }, [clearPlacement])

  /** The merge offer, minus stamps since deleted or undone; null below two. */
  const liveMergeOffer = useMemo(() => {
    if (!mergeOffer) return null
    const live = mergeOffer.filter((id) => stickers.some((s) => s.id === id))
    return live.length >= 2 ? live : null
  }, [mergeOffer, stickers])

  return {
    placeMode,
    setPlaceMode,
    pendingImage,
    repositionId,
    moveScale,
    scaleMove,
    /** Stamp mode: what the next click will place, or null for a fresh sticker. */
    stampTemplate: placeMode ? stampTemplate(stickers, stampSourceId, stampSnapshot) : null,
    stampCount,
    /** Ids of a finished stamp run the user is being asked to merge, else null. */
    mergeOffer: liveMergeOffer,
    resolveMergeOffer,
    stampGrouping,
    setStampGrouping,
    mergeStickers,
    brush,
    setBrush,
    cancelPlaceMode,
    beginPlaceSticker,
    beginPlaceImageFile,
    beginPlaceTextSticker,
    beginRepositionSticker,
    placeStickerAt,
    // For the rest of the store:
    clearPlacement,
    dropStalePlacement,
    stopMoving,
    resetPlacement,
  }
}
