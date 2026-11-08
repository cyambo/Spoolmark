import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AppColorMode, Filament, SlicerTarget, Sticker, StickerMode } from '../types'
import { normalizeStickerMode } from '../lib/stickerFrame'

const FILAMENT_KEY = 'spoolmark-filaments'
const MODE_KEY = 'spoolmark-color-mode'
const SLICER_KEY = 'spoolmark-slicer-target'
const BASE_COLOR_KEY = 'spoolmark-base-color'
const OBJECT_FILAMENT_KEY = 'spoolmark-object-filament'

function loadFilaments(): Filament[] {
  try {
    const raw = localStorage.getItem(FILAMENT_KEY)
    if (!raw) return defaultFilaments()
    const parsed = JSON.parse(raw) as Filament[]
    if (!Array.isArray(parsed) || !parsed.length) return defaultFilaments()
    return resizeFilaments(parsed, Math.min(16, Math.max(2, parsed.length)))
  } catch {
    return defaultFilaments()
  }
}

function defaultFilaments(): Filament[] {
  return [
    { id: crypto.randomUUID(), name: 'Base White', color: '#F2F2F0', source: 'manual' },
    { id: crypto.randomUUID(), name: 'Black', color: '#1A1A1A', source: 'manual' },
    { id: crypto.randomUUID(), name: 'Signal Red', color: '#C0392B', source: 'manual' },
    { id: crypto.randomUUID(), name: 'Ocean Blue', color: '#2471A3', source: 'manual' },
  ]
}

function loadMode(): AppColorMode {
  const v = localStorage.getItem(MODE_KEY)
  return v === 'filament' ? 'filament' : 'standard'
}

function loadSlicerTarget(): SlicerTarget {
  const v = localStorage.getItem(SLICER_KEY)
  if (v === 'bambu' || v === 'prusa' || v === 'orca') return v
  return 'orca'
}

function resizeFilaments(prev: Filament[], n: number): Filament[] {
  const target = Math.min(16, Math.max(2, Math.round(n)))
  if (prev.length === target) return prev
  if (prev.length > target) return prev.slice(0, target)
  const next = [...prev]
  const defaults = [
    '#F2F2F0',
    '#1A1A1A',
    '#C0392B',
    '#2471A3',
    '#27AE60',
    '#F1C40F',
    '#8E44AD',
    '#E67E22',
  ]
  while (next.length < target) {
    const i = next.length
    next.push({
      id: crypto.randomUUID(),
      name: `Filament ${i + 1}`,
      color: defaults[i % defaults.length],
      source: 'manual',
    })
  }
  return next
}

function clampMaxColors(maxColors: number, filamentCount: number) {
  return Math.min(32, Math.max(filamentCount, maxColors))
}

export function useAppStore() {
  const [colorMode, setColorModeState] = useState<AppColorMode>(() => loadMode())
  const [slicerTarget, setSlicerTargetState] = useState<SlicerTarget>(() => loadSlicerTarget())
  const [modelUrl, setModelUrl] = useState<string | null>(null)
  const [modelName, setModelName] = useState<string | null>(null)
  const [filaments, setFilaments] = useState<Filament[]>(() => loadFilaments())
  const [stickers, setStickers] = useState<Sticker[]>([])
  const [selectedStickerId, setSelectedStickerId] = useState<string | null>(null)
  const [placeMode, setPlaceMode] = useState(false)
  const [pendingImage, setPendingImage] = useState<string | null>(null)
  // Ref so placeStickerAt sees the image immediately after beginPlaceSticker
  // in the same tick (automated proofs / rapid clicks before re-render).
  const pendingImageRef = useRef<string | null>(null)
  const [baseFilamentId, setBaseFilamentIdState] = useState<string | null>(
    () => localStorage.getItem(OBJECT_FILAMENT_KEY),
  )
  const [baseColor, setBaseColor] = useState(
    () => localStorage.getItem(BASE_COLOR_KEY) || '#D8D2C8',
  )
  const [status, setStatus] = useState<string | null>(null)

  const filamentSlotCount = filaments.length

  useEffect(() => {
    localStorage.setItem(FILAMENT_KEY, JSON.stringify(filaments))
  }, [filaments])

  useEffect(() => {
    localStorage.setItem(MODE_KEY, colorMode)
  }, [colorMode])

  useEffect(() => {
    localStorage.setItem(SLICER_KEY, slicerTarget)
  }, [slicerTarget])

  useEffect(() => {
    localStorage.setItem(BASE_COLOR_KEY, baseColor)
  }, [baseColor])

  const resolvedBaseFilamentId =
    filaments.find((f) => f.id === baseFilamentId)?.id ?? filaments[0]?.id ?? null

  useEffect(() => {
    if (resolvedBaseFilamentId) {
      localStorage.setItem(OBJECT_FILAMENT_KEY, resolvedBaseFilamentId)
    }
  }, [resolvedBaseFilamentId])

  const setBaseFilamentId = useCallback((id: string | null) => {
    setBaseFilamentIdState(id)
    if (id) {
      const f = filaments.find((x) => x.id === id)
      setStatus(
        f
          ? `Object filament: ${f.name}${f.td != null ? ` · TD ${f.td}` : ''}`
          : 'Object filament updated',
      )
    }
  }, [filaments])

  const selectedSticker = useMemo(
    () => stickers.find((s) => s.id === selectedStickerId) ?? null,
    [stickers, selectedStickerId],
  )

  const setColorMode = useCallback((mode: AppColorMode) => {
    setColorModeState(mode)
    setStatus(
      mode === 'standard'
        ? 'Standard mode — full-color stickers, GLB export'
        : 'Filament mode — posterize to filament mixes, 3MF for Orca / Bambu',
    )
  }, [])

  const setSlicerTarget = useCallback((target: SlicerTarget) => {
    setSlicerTargetState(target)
    setStatus(
      target === 'orca'
        ? '3MF target: Orca Slicer'
        : target === 'bambu'
          ? '3MF target: Bambu Studio'
          : '3MF target: PrusaSlicer (solid mix slots)',
    )
  }, [])

  const setFilamentSlotCount = useCallback((count: number) => {
    const n = Math.min(16, Math.max(2, Math.round(count)))
    setFilaments((prev) => resizeFilaments(prev, n))
    setStickers((prev) =>
      prev.map((s) => ({ ...s, maxColors: clampMaxColors(s.maxColors, n) })),
    )
  }, [])

  const loadStl = useCallback(
    (file: File) => {
      if (modelUrl) URL.revokeObjectURL(modelUrl)
      const url = URL.createObjectURL(file)
      setModelUrl(url)
      setModelName(file.name)
      setStickers([])
      setSelectedStickerId(null)
      setPlaceMode(false)
      pendingImageRef.current = null
      setPendingImage(null)
      setStatus(`Loaded ${file.name}`)
    },
    [modelUrl],
  )

  const addFilament = useCallback((filament: Omit<Filament, 'id'>) => {
    const next: Filament = { ...filament, id: crypto.randomUUID() }
    setFilaments((prev) => {
      if (prev.length >= 16) return prev
      return [...prev, next]
    })
    setStickers((prev) =>
      prev.map((s) => ({
        ...s,
        maxColors: clampMaxColors(s.maxColors, Math.min(16, filamentSlotCount + 1)),
      })),
    )
    return next
  }, [filamentSlotCount])

  const updateFilament = useCallback((id: string, patch: Partial<Filament>) => {
    setFilaments((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)))
  }, [])

  const removeFilament = useCallback((id: string) => {
    setFilaments((prev) => {
      if (prev.length <= 2) return prev
      return prev.filter((f) => f.id !== id)
    })
    setStickers((prev) =>
      prev.map((s) => ({
        ...s,
        maxColors: clampMaxColors(s.maxColors, Math.max(2, filamentSlotCount - 1)),
      })),
    )
    setBaseFilamentIdState((cur) => (cur === id ? null : cur))
  }, [filamentSlotCount])

  const beginPlaceSticker = useCallback((imageDataUrl: string) => {
    pendingImageRef.current = imageDataUrl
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
      const image = pendingImageRef.current
      if (!image) return
      const id = crypto.randomUUID()
      const n = Math.max(1, filaments.length)
      const sticker: Sticker = {
        id,
        name: `Sticker ${stickers.length + 1}`,
        imageDataUrl: image,
        position: hit.position,
        normal: hit.normal,
        rotation: 0,
        width: 20,
        height: 20,
        mode: 'color',
        raiseMm: 0.4,
        // Thicker default so TD matching + printed color layers are less washed by the object filament.
        shellMm: 0.4,
        maxColors: Math.min(32, Math.max(n, Math.min(16, n * 4))),
        wrapDeg: 110,
        projectRes: 24,
      }
      setStickers((prev) => [...prev, sticker])
      setSelectedStickerId(id)
      pendingImageRef.current = null
      setPendingImage(null)
      setPlaceMode(false)
      setStatus('Sticker placed — adjust size and mode in the panel')
    },
    [stickers.length, filaments.length],
  )

  const updateSticker = useCallback((id: string, patch: Partial<Sticker>) => {
    setStickers((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  }, [])

  const removeSticker = useCallback((id: string) => {
    setStickers((prev) => prev.filter((s) => s.id !== id))
    setSelectedStickerId((cur) => (cur === id ? null : cur))
  }, [])

  /** Reorder stack: later list index = on top. delta −1 = send toward bottom. */
  const moveSticker = useCallback((id: string, delta: number) => {
    setStickers((prev) => {
      const i = prev.findIndex((s) => s.id === id)
      if (i < 0) return prev
      const j = i + delta
      if (j < 0 || j >= prev.length) return prev
      const next = [...prev]
      const [item] = next.splice(i, 1)
      next.splice(j, 0, item)
      return next
    })
    setStatus(delta > 0 ? 'Moved sticker toward top of stack' : 'Moved sticker toward bottom of stack')
  }, [])

  const setStickerMode = useCallback(
    (id: string, mode: StickerMode) => {
      updateSticker(id, { mode: normalizeStickerMode(mode) })
    },
    [updateSticker],
  )

  return {
    colorMode,
    setColorMode,
    slicerTarget,
    setSlicerTarget,
    modelUrl,
    modelName,
    filamentSlotCount,
    setFilamentSlotCount,
    filaments,
    stickers,
    selectedStickerId,
    selectedSticker,
    placeMode,
    pendingImage,
    baseFilamentId: resolvedBaseFilamentId,
    baseColor,
    setBaseColor,
    status,
    setStatus,
    setSelectedStickerId,
    setBaseFilamentId,
    setPlaceMode,
    loadStl,
    addFilament,
    updateFilament,
    removeFilament,
    beginPlaceSticker,
    placeStickerAt,
    updateSticker,
    removeSticker,
    moveSticker,
    setStickerMode,
  }
}

export type AppStore = ReturnType<typeof useAppStore>
