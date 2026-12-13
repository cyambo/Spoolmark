import { brushSizeAfterWheel } from './lib/stickerBrush'
import { defaultStickerSize } from './lib/loadModelGeometry'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import * as THREE from 'three'
import { Sidebar } from './components/Sidebar'
import { Viewer } from './components/Viewer'
import { useAppStore } from './hooks/useAppStore'
import { isSupportedModelFile } from './lib/loadModelGeometry'
import './App.css'

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return target.isContentEditable
}

export default function App() {
  const store = useAppStore()
  const geometryRef = useRef<THREE.BufferGeometry | null>(null)
  // State (not only a ref) so the sidebar re-renders once the model's
  // geometry is ready: its previews and exports work on it.
  const [geometry, setGeometry] = useState<THREE.BufferGeometry | null>(null)
  const onGeometry = useCallback((g: THREE.BufferGeometry | null) => {
    geometryRef.current = g
    setGeometry(g)
  }, [])
  const dropRef = useRef<HTMLDivElement>(null)

  // Dev-only helpers for automated placement tests.
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const api = {
      beginPlaceSticker: store.beginPlaceSticker,
      placeStickerAt: store.placeStickerAt,
      updateSticker: store.updateSticker,
      setBaseColor: store.setBaseColor,
      getStickers: () => store.stickers,
      getGeometry: () => geometryRef.current,
      undo: store.undo,
      redo: store.redo,
    }
    ;(window as unknown as { __spoolmark?: typeof api }).__spoolmark = api
    return () => {
      delete (window as unknown as { __spoolmark?: typeof api }).__spoolmark
    }
  }, [store])

  // Reads the latest store on each key press; the listener is added once.
  // (useAppStore returns a new object every render, so with `store` as an
  // effect dependency the listener was removed and re-added on every render.)
  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (isEditableTarget(e.target)) return
    const mod = e.metaKey || e.ctrlKey
    const key = e.key.toLowerCase()

    if (mod && key === 'z' && !e.shiftKey) {
      e.preventDefault()
      store.undo()
      return
    }
    if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) {
      e.preventDefault()
      store.redo()
      return
    }
    // Sticker mode: [ ] resize the brush, , . turn it 15°.
    if (store.placeMode && !store.repositionId && !mod) {
      if (e.key === '[' || e.key === ']') {
        e.preventDefault()
        const cur = store.brush.size ?? defaultStickerSize(geometryRef.current)
        store.setBrush({ size: cur * (e.key === ']' ? 1.1 : 1 / 1.1) })
        return
      }
      if (e.key === ',' || e.key === '.') {
        e.preventDefault()
        store.setBrush({ spinDeg: store.brush.spinDeg + (e.key === '.' ? 15 : -15) })
        return
      }
    }
    if (e.key === 'Escape' && store.placeMode) {
      e.preventDefault()
      store.cancelPlaceMode()
      return
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && store.selectedStickerId) {
      e.preventDefault()
      store.removeSticker(store.selectedStickerId)
      return
    }
    if (mod && key === 'd' && store.selectedStickerId) {
      e.preventDefault()
      store.duplicateSticker(store.selectedStickerId)
      return
    }
    if (key === 'h' && !mod && store.selectedSticker) {
      e.preventDefault()
      store.setStickerHidden(store.selectedSticker.id, !store.selectedSticker.hidden)
      return
    }
    if (key === 'l' && !mod && store.selectedSticker) {
      e.preventDefault()
      store.setStickerLocked(store.selectedSticker.id, !store.selectedSticker.locked)
      return
    }
    if (key === 'r' && !mod && store.selectedStickerId && store.modelUrl && !store.placeMode) {
      e.preventDefault()
      store.beginRepositionSticker(store.selectedStickerId)
    }
  })
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKeyDown(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  const objectFilament =
    store.filaments.find((f) => f.id === store.baseFilamentId) ?? store.filaments[0] ?? null

  const baseColor =
    store.colorMode === 'standard'
      ? store.baseColor
      : (objectFilament?.color ?? '#D8D2C8')

  const onDrop = useCallback(
    (e: DragEvent) => {
      e.preventDefault()
      dropRef.current?.classList.remove('dragover')
      const file = e.dataTransfer.files?.[0]
      if (!file) return
      const lower = file.name.toLowerCase()
      if (isSupportedModelFile(file)) {
        void store.loadModel(file)
        return
      }
      if (lower.endsWith('.spoolmark.json') || lower.endsWith('.json')) {
        void store.loadProject(file).catch((err) =>
          store.setStatus(err instanceof Error ? err.message : 'Could not load project'),
        )
        return
      }
      if (
        file.type.startsWith('image/') ||
        lower.endsWith('.svg') ||
        lower.endsWith('.png') ||
        lower.endsWith('.jpg') ||
        lower.endsWith('.jpeg') ||
        lower.endsWith('.webp')
      ) {
        void store.beginPlaceImageFile(file).catch((err) =>
          store.setStatus(err instanceof Error ? err.message : 'Could not read image'),
        )
      }
    },
    [store],
  )

  return (
    <div
      className="app"
      ref={dropRef}
      onDragOver={(e) => {
        e.preventDefault()
        dropRef.current?.classList.add('dragover')
      }}
      onDragLeave={() => dropRef.current?.classList.remove('dragover')}
      onDrop={onDrop}
    >
      <Viewer
        modelUrl={store.modelUrl}
        modelKind={store.modelKind}
        baseColor={baseColor}
        stickers={store.stickers}
        selectedStickerId={store.selectedStickerId}
        placeMode={store.placeMode}
        pendingImage={store.pendingImage}
        repositioning={!!store.repositionId}
        stampTemplate={store.stampTemplate}
        stampCount={store.stampCount}
        brush={store.brush}
        onBrushWheel={(deltaY) =>
          store.setBrush({
            size: brushSizeAfterWheel(store.brush.size ?? defaultStickerSize(geometry), deltaY),
          })
        }
        colorMode={store.colorMode}
        filaments={store.filaments}
        objectFilament={objectFilament}
        viewResetToken={store.viewResetToken}
        onPlace={store.placeStickerAt}
        onSelectSticker={store.setSelectedStickerId}
        onGeometry={onGeometry}
        onModelNotice={store.setStatus}
      />
      <Sidebar store={store} geometry={geometry} />
    </div>
  )
}
