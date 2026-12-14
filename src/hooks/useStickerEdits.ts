import { useCallback, type Dispatch, type RefObject, type SetStateAction } from 'react'
import type { Sticker, StickerMode, StickerText } from '../types'
import { loadImage } from '../lib/color'
import { withColorPin } from '../lib/colorPins'
import { sizeKeepingHeight, splitCopyName } from '../lib/stickerDefaults'
import {
  copyStickerName,
  normalizeStickerMode,
  sizeForAspect,
  stickerThicknessMm,
  thicknessPatch,
} from '../lib/stickerFrame'
import {
  applyStickerPatch,
  dropSingletonGroups,
  groupMemberIds,
  lastInGroup,
  moveRow,
  ungroup,
} from '../lib/stickerGroups'
import {
  dropLightBackground,
  ensureTextStickerFont,
  fileToStickerDataUrl,
  flattenImageColors,
  flipImageDataUrl,
  renderTextSticker,
} from '../lib/stickerImageOps'
import type { CommitStickers } from './useStickerHistory'

type EditDeps = {
  stickersRef: RefObject<Sticker[]>
  commitStickers: CommitStickers
  selectedStickerId: string | null
  setSelectedStickerId: Dispatch<SetStateAction<string | null>>
  setStatus: (s: string) => void
  /** End placement if it is moving one of these stickers. */
  stopMoving: (ids: string | Set<string>) => void
  /** A clear-all also ends placement. */
  clearPlacement: () => void
}

/** Pixel size of an image data URL. */
async function imageSize(dataUrl: string) {
  const img = await loadImage(dataUrl)
  return { w: img.naturalWidth || img.width, h: img.naturalHeight || img.height }
}

/** Everything the sticker list and editor do to stickers that are already placed. */
export function useStickerEdits({
  stickersRef,
  commitStickers,
  selectedStickerId,
  setSelectedStickerId,
  setStatus,
  stopMoving,
  clearPlacement,
}: EditDeps) {
  const find = useCallback((id: string | null) => stickersRef.current.find((s) => s.id === id), [stickersRef])

  /**
   * Live sticker edits. Pass `{ record: true }` for discrete actions
   * (mode change, wrap, etc.). Sliders should call `checkpointHistory`
   * once on pointer-down, then update with the default (no record) so
   * undo restores the pre-drag state in one step.
   */
  const updateSticker = useCallback(
    (id: string, patch: Partial<Sticker>, opts?: { record?: boolean }) => {
      commitStickers((prev) => applyStickerPatch(prev, id, patch), { record: opts?.record === true })
    },
    [commitStickers],
  )

  /** Change every copy in the sticker's group. */
  const patchGroup = useCallback(
    (id: string, patch: (s: Sticker) => Partial<Sticker>) =>
      commitStickers((prev) => {
        const ids = new Set(groupMemberIds(prev, id))
        return prev.map((s) => (ids.has(s.id) ? { ...s, ...patch(s) } : s))
      }),
    [commitStickers],
  )

  const removeSticker = useCallback(
    (id: string) => {
      const sticker = find(id)
      if (sticker?.locked) {
        setStatus(`${sticker.name} is locked — unlock it to delete it`)
        return
      }
      const mates = groupMemberIds(stickersRef.current, id).filter((m) => m !== id)
      commitStickers((prev) => dropSingletonGroups(prev.filter((s) => s.id !== id)))
      // Deleting one copy of a group keeps the rest of the group selected.
      setSelectedStickerId((cur) => (cur === id ? (mates[0] ?? null) : cur))
      stopMoving(id)
      setStatus(mates.length > 0 ? `Copy deleted · ${mates.length} left in the group` : 'Sticker deleted')
    },
    [find, stickersRef, commitStickers, setSelectedStickerId, stopMoving, setStatus],
  )

  /** Delete every copy in a sticker's group. */
  const removeGroup = useCallback(
    (id: string) => {
      const sticker = find(id)
      if (!sticker) return
      if (sticker.locked) {
        setStatus(`${sticker.name} is locked — unlock it to delete it`)
        return
      }
      const ids = new Set(groupMemberIds(stickersRef.current, id))
      commitStickers((prev) => prev.filter((s) => !ids.has(s.id)))
      setSelectedStickerId((cur) => (cur && ids.has(cur) ? null : cur))
      stopMoving(ids)
      setStatus(`Deleted ${ids.size} sticker${ids.size === 1 ? '' : 's'}`)
    },
    [find, stickersRef, commitStickers, setSelectedStickerId, stopMoving, setStatus],
  )

  const clearStickers = useCallback(() => {
    if (!stickersRef.current.length) return
    // Locked stickers stay: that's what the lock is for.
    const kept = stickersRef.current.filter((s) => s.locked)
    commitStickers(() => dropSingletonGroups(kept))
    setSelectedStickerId((cur) => (cur && kept.some((s) => s.id === cur) ? cur : null))
    clearPlacement()
    setStatus(kept.length ? `Cleared unlocked stickers · kept ${kept.length} locked` : 'Cleared all stickers')
  }, [stickersRef, commitStickers, setSelectedStickerId, clearPlacement, setStatus])

  /** Show or hide a sticker in the 3D view (it is still exported). */
  const setStickerHidden = useCallback(
    (id: string, hidden: boolean) => {
      const sticker = find(id)
      if (!sticker) return
      updateSticker(id, { hidden: hidden || undefined }, { record: true })
      if (hidden) stopMoving(id)
      setStatus(hidden ? `${sticker.name} hidden in the view — still exported` : `${sticker.name} shown`)
    },
    [find, updateSticker, stopMoving, setStatus],
  )

  /** Lock a sticker: no clicks in the view, no moves, edits or deletes. */
  const setStickerLocked = useCallback(
    (id: string, locked: boolean) => {
      const sticker = find(id)
      if (!sticker) return
      updateSticker(id, { locked: locked || undefined }, { record: true })
      if (locked) stopMoving(id)
      setStatus(locked ? `${sticker.name} locked` : `${sticker.name} unlocked`)
    },
    [find, updateSticker, stopMoving, setStatus],
  )

  /**
   * Print the cells the match gave colour `from` in colour `to`
   * instead (recipe keys); `to` null goes back to the automatic match.
   */
  const setColorPin = useCallback(
    (id: string, from: string, to: string | null) => {
      const sticker = find(id)
      if (!sticker) return
      updateSticker(id, { colorPins: withColorPin(sticker.colorPins, from, to) }, { record: true })
      setStatus(to && to !== from ? 'Colour pinned' : 'Colour back to automatic')
    },
    [find, updateSticker, setStatus],
  )

  const clearColorPins = useCallback(
    (id: string) => {
      updateSticker(id, { colorPins: undefined }, { record: true })
      setStatus('All colours back to automatic')
    },
    [updateSticker, setStatus],
  )

  /**
   * Print a whole single-colour sticker in one filament (null: back to the
   * automatic match). Its colour pins are cleared: they no longer apply.
   */
  const setStickerSolidFilament = useCallback(
    (id: string, filamentId: string | null) => {
      const sticker = find(id)
      if (!sticker) return
      if (sticker.locked) {
        setStatus(`${sticker.name} is locked — unlock it to change its colour`)
        return
      }
      updateSticker(
        id,
        { solidFilamentId: filamentId ?? undefined, colorPins: filamentId ? undefined : sticker.colorPins },
        { record: true },
      )
    },
    [find, updateSticker, setStatus],
  )

  const duplicateSticker = useCallback(
    (id: string) => {
      const src = find(id)
      if (!src) return
      const copy: Sticker = {
        ...src,
        id: crypto.randomUUID(),
        // A copy of a grouped sticker joins the group (and shares its name).
        name: src.groupId
          ? src.name
          : copyStickerName(
              src.name,
              stickersRef.current.map((s) => s.name),
            ),
        position: [...src.position] as [number, number, number],
        normal: [...src.normal] as [number, number, number],
        // A copy is for editing: it starts unlocked and visible.
        locked: undefined,
        hidden: undefined,
      }
      commitStickers((prev) => {
        const i = prev.findIndex((s) => s.id === lastInGroup(prev, id))
        if (i < 0) return [...prev, copy]
        const next = [...prev]
        next.splice(i + 1, 0, copy)
        return next
      })
      setSelectedStickerId(copy.id)
      setStatus(src.groupId ? 'Copy added to the group' : 'Sticker duplicated')
    },
    [find, stickersRef, commitStickers, setSelectedStickerId, setStatus],
  )

  const replaceStickerImage = useCallback(
    async (id: string, file: File) => {
      const dataUrl = await fileToStickerDataUrl(file)
      const { w, h } = await imageSize(dataUrl)
      // Keep the sticker's longer edge but take the new image's proportions.
      // A new image: it is no longer drawn from text.
      patchGroup(id, (s) => ({
        imageDataUrl: dataUrl,
        text: undefined,
        ...(w > 0 && h > 0 ? sizeForAspect(Math.max(s.width, s.height), w / h) : {}),
      }))
      setStatus('Sticker image replaced')
    },
    [patchGroup, setStatus],
  )

  /** Redraw a text sticker (and its group) from new text, font or colour. */
  const updateStickerText = useCallback(
    async (id: string, text: StickerText, fontFamily: string) => {
      const options = { text: text.text, color: text.color, bold: text.bold, fontFamily }
      await ensureTextStickerFont(options)
      const dataUrl = renderTextSticker(options)
      const { w, h } = await imageSize(dataUrl)
      // Keep the letters the same height: the width follows the new text.
      patchGroup(id, (s) => ({
        imageDataUrl: dataUrl,
        text,
        ...(w > 0 && h > 0 ? sizeKeepingHeight(s.height, w / h) : {}),
      }))
      setStatus('Text sticker redrawn')
    },
    [patchGroup, setStatus],
  )

  /** Run an image operation on the selected sticker's picture. */
  const editSelectedImage = useCallback(
    async (op: (dataUrl: string) => Promise<string>, status: string) => {
      const sticker = find(selectedStickerId)
      if (!sticker) return
      const next = await op(sticker.imageDataUrl)
      commitStickers((prev) => applyStickerPatch(prev, sticker.id, { imageDataUrl: next }))
      setStatus(status)
    },
    [find, selectedStickerId, commitStickers, setStatus],
  )

  const flipSelectedSticker = useCallback(
    (axes: { horizontal?: boolean; vertical?: boolean }) =>
      editSelectedImage(
        (url) => flipImageDataUrl(url, axes),
        axes.horizontal && axes.vertical
          ? 'Flipped both axes'
          : axes.horizontal
            ? 'Flipped horizontal'
            : 'Flipped vertical',
      ),
    [editSelectedImage],
  )

  const dropBackgroundOnSelected = useCallback(
    () => editSelectedImage(dropLightBackground, 'Dropped light background'),
    [editSelectedImage],
  )

  const flattenColorsOnSelected = useCallback(
    () => editSelectedImage(flattenImageColors, 'Flattened to solid colours with hard edges'),
    [editSelectedImage],
  )

  /** Reorder stack: later list index = on top. delta −1 = send toward bottom. */
  const moveSticker = useCallback(
    (id: string, delta: number) => {
      commitStickers((prev) => moveRow(prev, id, delta))
      setStatus(delta > 0 ? 'Moved sticker toward top of stack' : 'Moved sticker toward bottom of stack')
    },
    [commitStickers, setStatus],
  )

  const setStickerMode = useCallback(
    (id: string, mode: StickerMode) => {
      // Both modes share one thickness: carry it across the switch (older
      // stickers may still hold two different values).
      const sticker = find(id)
      updateSticker(
        id,
        { mode: normalizeStickerMode(mode), ...(sticker ? thicknessPatch(stickerThicknessMm(sticker)) : {}) },
        { record: true },
      )
    },
    [find, updateSticker],
  )

  /** Split a sticker's group back into separate stickers. */
  const ungroupSticker = useCallback(
    (id: string) => {
      const sticker = find(id)
      if (!sticker?.groupId) return
      const n = groupMemberIds(stickersRef.current, id).length
      commitStickers((prev) => ungroup(prev, sticker.groupId!, splitCopyName))
      setStatus(`Ungrouped into ${n} separate stickers`)
    },
    [find, stickersRef, commitStickers, setStatus],
  )

  return {
    updateSticker,
    removeSticker,
    removeGroup,
    clearStickers,
    setStickerHidden,
    setStickerLocked,
    setColorPin,
    clearColorPins,
    setStickerSolidFilament,
    duplicateSticker,
    replaceStickerImage,
    updateStickerText,
    flipSelectedSticker,
    dropBackgroundOnSelected,
    flattenColorsOnSelected,
    moveSticker,
    setStickerMode,
    ungroupSticker,
  }
}
