import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Filament, Sticker, StickerMode } from '../types'
import {
  loadStickerPrefs,
  measureStickerSize,
  saveStickerPrefs,
} from '../lib/stickerDefaults'
import {
  LIBRARY_STORAGE_KEY,
  activeFilaments,
  createFilament,
  loadLibrary,
  mergeImportedLibrary,
  normalizeHex,
  parseLibrary,
  saveLibrary,
  type FilamentLibrary,
} from '../lib/filamentLibrary'

export function useAppStore() {
  const [modelUrl, setModelUrl] = useState<string | null>(null)
  const [modelName, setModelName] = useState<string | null>(null)
  const [library, setLibrary] = useState<FilamentLibrary>(() => loadLibrary())
  const [stickers, setStickers] = useState<Sticker[]>([])
  const [selectedStickerId, setSelectedStickerId] = useState<string | null>(null)
  const [placeMode, setPlaceMode] = useState(false)
  const [pendingImage, setPendingImage] = useState<string | null>(null)
  const [pendingSize, setPendingSize] = useState<{ width: number; height: number } | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    saveLibrary(library)
  }, [library])

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== LIBRARY_STORAGE_KEY || !event.newValue) return
      try {
        const parsed = parseLibrary(JSON.parse(event.newValue))
        if (parsed) setLibrary(parsed)
      } catch {
        /* ignore bad sibling-tab writes */
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const filaments = library.filaments
  const palette = useMemo(() => activeFilaments(library), [library])
  const baseFilamentId = library.baseFilamentId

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

  const addFilament = useCallback((input: Omit<Filament, 'id' | 'createdAt' | 'updatedAt'>) => {
    const next = createFilament(input)
    setLibrary((prev) => ({
      ...prev,
      filaments: [...prev.filaments, next],
      activeIds: prev.activeIds.includes(next.id) ? prev.activeIds : [...prev.activeIds, next.id],
      baseFilamentId: prev.baseFilamentId ?? next.id,
    }))
    return next
  }, [])

  const updateFilament = useCallback((id: string, patch: Partial<Filament>) => {
    setLibrary((prev) => ({
      ...prev,
      filaments: prev.filaments.map((f) =>
        f.id === id
          ? {
              ...f,
              ...patch,
              id: f.id,
              color: patch.color ? normalizeHex(patch.color) : f.color,
              td: Object.prototype.hasOwnProperty.call(patch, 'td') ? patch.td : f.td,
              updatedAt: new Date().toISOString(),
            }
          : f,
      ),
    }))
  }, [])

  const removeFilament = useCallback((id: string) => {
    setLibrary((prev) => {
      const filaments = prev.filaments.filter((f) => f.id !== id)
      const activeIds = prev.activeIds.filter((fid) => fid !== id)
      return {
        ...prev,
        filaments,
        activeIds,
        baseFilamentId: prev.baseFilamentId === id ? (activeIds[0] ?? filaments[0]?.id ?? null) : prev.baseFilamentId,
      }
    })
  }, [])

  const toggleFilamentActive = useCallback((id: string) => {
    setLibrary((prev) => {
      const on = prev.activeIds.includes(id)
      if (on && prev.activeIds.length === 1) return prev
      return {
        ...prev,
        activeIds: on ? prev.activeIds.filter((fid) => fid !== id) : [...prev.activeIds, id],
      }
    })
  }, [])

  const setBaseFilamentId = useCallback((id: string) => {
    setLibrary((prev) => ({
      ...prev,
      baseFilamentId: id,
      activeIds: prev.activeIds.includes(id) ? prev.activeIds : [...prev.activeIds, id],
    }))
  }, [])

  const importLibrary = useCallback((raw: unknown, mode: 'replace' | 'merge' = 'merge') => {
    const incoming = parseLibrary(raw)
    if (!incoming) throw new Error('That file is not a Stick-STL filament library')
    setLibrary((prev) => mergeImportedLibrary(prev, incoming, mode))
    return incoming.filaments.length
  }, [])

  const replaceLibrary = useCallback((next: FilamentLibrary) => {
    setLibrary(next)
  }, [])

  const beginPlaceSticker = useCallback((imageDataUrl: string) => {
    setPendingImage(imageDataUrl)
    setPendingSize(null)
    setPlaceMode(true)
    setSelectedStickerId(null)
    setStatus('Click the model to place the sticker')
    void measureStickerSize(imageDataUrl)
      .then((size) => setPendingSize({ width: size.width, height: size.height }))
      .catch(() => setPendingSize({ width: 18, height: 18 }))
  }, [])

  const placeStickerAt = useCallback(
    (hit: {
      position: [number, number, number]
      normal: [number, number, number]
    }) => {
      if (!pendingImage) return
      const prefs = loadStickerPrefs()
      const id = crypto.randomUUID()
      const sticker: Sticker = {
        id,
        name: `Sticker ${stickers.length + 1}`,
        imageDataUrl: pendingImage,
        position: hit.position,
        normal: hit.normal,
        rotation: 0,
        width: pendingSize?.width ?? 18,
        height: pendingSize?.height ?? 18,
        mode: prefs.mode,
        raiseMm: 0.4,
        recessMm: 0.3,
        shellMm: 0.2,
        maxColors: Math.min(4, Math.max(1, palette.length)),
        matchMode: prefs.matchMode,
        layerHeightMm: prefs.layerHeightMm,
        maxLayers: prefs.maxLayers,
        lighting: prefs.lighting,
        wrapDeg: prefs.wrapDeg,
        projectRes: prefs.projectRes,
      }
      setStickers((prev) => [...prev, sticker])
      setSelectedStickerId(id)
      setPendingImage(null)
      setPendingSize(null)
      setPlaceMode(false)
      setStatus('Sticker placed — adjust size and mode in the panel')
    },
    [pendingImage, pendingSize, stickers.length, palette.length],
  )

  const updateSticker = useCallback((id: string, patch: Partial<Sticker>) => {
    setStickers((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s
        const next = { ...s, ...patch }
        saveStickerPrefs({
          matchMode: next.matchMode,
          layerHeightMm: next.layerHeightMm,
          maxLayers: next.maxLayers,
          lighting: next.lighting,
          mode: next.mode,
          wrapDeg: next.wrapDeg,
          projectRes: next.projectRes,
        })
        return next
      }),
    )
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
    library,
    filaments,
    palette,
    stickers,
    selectedStickerId,
    selectedSticker,
    placeMode,
    pendingImage,
    pendingSize,
    baseFilamentId,
    status,
    setStatus,
    setSelectedStickerId,
    setBaseFilamentId,
    setPlaceMode: (on: boolean) => {
      setPlaceMode(on)
      if (!on) {
        setPendingImage(null)
        setPendingSize(null)
      }
    },
    loadStl,
    addFilament,
    updateFilament,
    removeFilament,
    toggleFilamentActive,
    importLibrary,
    replaceLibrary,
    beginPlaceSticker,
    placeStickerAt,
    updateSticker,
    removeSticker,
    setStickerMode,
  }
}

export type AppStore = ReturnType<typeof useAppStore>
