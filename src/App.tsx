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

  const baseColor =
    store.filaments.find((f) => f.id === store.baseFilamentId)?.color ?? '#D8D2C8'

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && store.placeMode) store.setPlaceMode(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [store])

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
        filaments={store.palette}
        stickers={store.stickers}
        selectedStickerId={store.selectedStickerId}
        placeMode={store.placeMode}
        pendingImage={store.pendingImage}
        pendingSize={store.pendingSize}
        onPlace={store.placeStickerAt}
        onSelectSticker={store.setSelectedStickerId}
        geometryRef={geometryRef}
      />
      <Sidebar store={store} geometryRef={geometryRef} />
    </div>
  )
}
