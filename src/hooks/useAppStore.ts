import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Filament, Sticker, StickerMode } from '../types'

const FILAMENT_KEY = 'stick-stl-filaments'

function loadFilaments(): Filament[] {
  try {
    const raw = localStorage.getItem(FILAMENT_KEY)
    if (!raw) return defaultFilaments()
    const parsed = JSON.parse(raw) as Filament[]
    return Array.isArray(parsed) && parsed.length ? parsed : defaultFilaments()
  } catch {
    return defaultFilaments()
  }
}

function defaultFilaments(): Filament[] {
  return [
    { id: crypto.randomUUID(), name: 'Base Clay', color: '#C8B8A4', source: 'manual' },
    { id: crypto.randomUUID(), name: 'Black', color: '#1A1A1A', source: 'manual' },
    { id: crypto.randomUUID(), name: 'Signal Red', color: '#C0392B', source: 'manual' },
    { id: crypto.randomUUID(), name: 'Ocean Blue', color: '#2471A3', source: 'manual' },
  ]
}

export function useAppStore() {
  const [modelUrl, setModelUrl] = useState<string | null>(null)
  const [modelName, setModelName] = useState<string | null>(null)
  const [filaments, setFilaments] = useState<Filament[]>(() => loadFilaments())
  const [stickers, setStickers] = useState<Sticker[]>([])
  const [selectedStickerId, setSelectedStickerId] = useState<string | null>(null)
  const [placeMode, setPlaceMode] = useState(false)
  const [pendingImage, setPendingImage] = useState<string | null>(null)
  const [baseFilamentId, setBaseFilamentId] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    localStorage.setItem(FILAMENT_KEY, JSON.stringify(filaments))
  }, [filaments])

  useEffect(() => {
    if (!baseFilamentId && filaments[0]) setBaseFilamentId(filaments[0].id)
  }, [filaments, baseFilamentId])

  const selectedSticker = useMemo(
    () => stickers.find((s) => s.id === selectedStickerId) ?? null,
    [stickers, selectedStickerId],
  )

  const loadStl = useCallback((file: File) => {
    if (modelUrl) URL.revokeObjectURL(modelUrl)
    const url = URL.createObjectURL(file)
    setModelUrl(url)
    setModelName(file.name)
    setStickers([])
    setSelectedStickerId(null)
    setPlaceMode(false)
    setPendingImage(null)
    setStatus(`Loaded ${file.name}`)
  }, [modelUrl])

  const addFilament = useCallback((filament: Omit<Filament, 'id'>) => {
    const next: Filament = { ...filament, id: crypto.randomUUID() }
    setFilaments((prev) => [...prev, next])
    return next
  }, [])

  const updateFilament = useCallback((id: string, patch: Partial<Filament>) => {
    setFilaments((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)))
  }, [])

  const removeFilament = useCallback((id: string) => {
    setFilaments((prev) => prev.filter((f) => f.id !== id))
    setBaseFilamentId((cur) => (cur === id ? null : cur))
  }, [])

  const beginPlaceSticker = useCallback((imageDataUrl: string) => {
    setPendingImage(imageDataUrl)
    setPlaceMode(true)
    setSelectedStickerId(null)
    setStatus('Click the model to place the sticker')
  }, [])

  const placeStickerAt = useCallback(
    (hit: {
      position: [number, number, number]
      normal: [number, number, number]
    }) => {
      if (!pendingImage) return
      const id = crypto.randomUUID()
      const sticker: Sticker = {
        id,
        name: `Sticker ${stickers.length + 1}`,
        imageDataUrl: pendingImage,
        position: hit.position,
        normal: hit.normal,
        rotation: 0,
        width: 20,
        height: 20,
        mode: 'color',
        raiseMm: 0.4,
        recessMm: 0.3,
        shellMm: 0.2,
        maxColors: Math.min(4, Math.max(1, filaments.length)),
      }
      setStickers((prev) => [...prev, sticker])
      setSelectedStickerId(id)
      setPendingImage(null)
      setPlaceMode(false)
      setStatus('Sticker placed — adjust size and mode in the panel')
    },
    [pendingImage, stickers.length, filaments.length],
  )

  const updateSticker = useCallback((id: string, patch: Partial<Sticker>) => {
    setStickers((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  }, [])

  const removeSticker = useCallback((id: string) => {
    setStickers((prev) => prev.filter((s) => s.id !== id))
    setSelectedStickerId((cur) => (cur === id ? null : cur))
  }, [])

  const setStickerMode = useCallback((id: string, mode: StickerMode) => {
    updateSticker(id, { mode })
  }, [updateSticker])

  return {
    modelUrl,
    modelName,
    filaments,
    stickers,
    selectedStickerId,
    selectedSticker,
    placeMode,
    pendingImage,
    baseFilamentId,
    status,
    setStatus,
    setSelectedStickerId,
    setBaseFilamentId,
    setPlaceMode: (on: boolean) => {
      setPlaceMode(on)
      if (!on) setPendingImage(null)
    },
    loadStl,
    addFilament,
    updateFilament,
    removeFilament,
    beginPlaceSticker,
    placeStickerAt,
    updateSticker,
    removeSticker,
    setStickerMode,
  }
}

export type AppStore = ReturnType<typeof useAppStore>
