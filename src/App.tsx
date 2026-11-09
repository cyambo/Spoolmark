import { useCallback, useEffect, useRef } from 'react'
import type { DragEvent } from 'react'
import * as THREE from 'three'
import { Sidebar } from './components/Sidebar'
import { Viewer } from './components/Viewer'
import { useAppStore } from './hooks/useAppStore'
import './App.css'

export default function App() {
  const store = useAppStore()
  const geometryRef = useRef<THREE.BufferGeometry | null>(null)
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
    }
    ;(window as unknown as { __spoolmark?: typeof api }).__spoolmark = api
    return () => {
      delete (window as unknown as { __spoolmark?: typeof api }).__spoolmark
    }
  }, [store])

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
      if (file.name.toLowerCase().endsWith('.stl')) {
        store.loadStl(file)
        return
      }
      if (file.type.startsWith('image/')) {
        const reader = new FileReader()
        reader.onload = () => {
          if (typeof reader.result === 'string') store.beginPlaceSticker(reader.result)
        }
        reader.readAsDataURL(file)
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
        baseColor={baseColor}
        stickers={store.stickers}
        selectedStickerId={store.selectedStickerId}
        placeMode={store.placeMode}
        pendingImage={store.pendingImage}
        colorMode={store.colorMode}
        filaments={store.filaments}
        objectFilament={objectFilament}
        onPlace={store.placeStickerAt}
        onSelectSticker={store.setSelectedStickerId}
        geometryRef={geometryRef}
      />
      <Sidebar store={store} geometryRef={geometryRef} />
    </div>
  )
}
