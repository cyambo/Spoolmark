import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AppColorMode, Filament, SlicerTarget, Sticker, StickerMode } from '../types'
import {
  normalizeStickerMode,
  rotationAfterMove,
  sizeForAspect,
  uprightRotation,
} from '../lib/stickerFrame'
import {
  convertLegacyStickers,
  dataUrlToObjectUrl,
  fileToDataUrl,
  parseProject,
  PROJECT_VERSION,
  type SpoolmarkProject,
} from '../lib/projectFile'
import {
  detectModelKind,
  isSupportedModelFile,
  legacyNormalizedFrame,
  loadModelGeometry,
} from '../lib/loadModelGeometry'
import {
  dropLightBackground,
  fileToStickerDataUrl,
  flipImageDataUrl,
  renderTextSticker,
  type TextStickerOptions,
} from '../lib/stickerImageOps'
import { DEFAULT_LAYER_HEIGHT_MM, loadImage, type MixPrintSettings } from '../lib/color'

const FILAMENT_KEY = 'spoolmark-filaments'
const MODE_KEY = 'spoolmark-color-mode'
const SLICER_KEY = 'spoolmark-slicer-target'
const BASE_COLOR_KEY = 'spoolmark-base-color'
const OBJECT_FILAMENT_KEY = 'spoolmark-object-filament'
const LAYER_HEIGHT_KEY = 'spoolmark-layer-height'
const SUBLAYERS_KEY = 'spoolmark-mix-sublayers'
const HISTORY_LIMIT = 40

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

export function clampLayerHeight(mm: number): number {
  if (!Number.isFinite(mm)) return DEFAULT_LAYER_HEIGHT_MM
  return Math.min(0.6, Math.max(0.04, Math.round(mm * 100) / 100))
}

function loadLayerHeight(): number {
  const v = localStorage.getItem(LAYER_HEIGHT_KEY)
  return v == null ? DEFAULT_LAYER_HEIGHT_MM : clampLayerHeight(Number(v))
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

function cloneStickers(stickers: Sticker[]): Sticker[] {
  return stickers.map((s) => ({
    ...s,
    position: [...s.position] as [number, number, number],
    normal: [...s.normal] as [number, number, number],
  }))
}

function defaultStickerFields(imageDataUrl: string, index: number, filamentCount: number): Sticker {
  const n = Math.max(1, filamentCount)
  return {
    id: crypto.randomUUID(),
    name: `Sticker ${index + 1}`,
    imageDataUrl,
    position: [0, 0, 0],
    normal: [0, 0, 1],
    rotation: 0,
    width: 20,
    height: 20,
    mode: 'color',
    raiseMm: 0.4,
    shellMm: 0.4,
    maxColors: Math.min(32, Math.max(n, Math.min(16, n * 4))),
    mapping: 'wrap',
    wrapDeg: 110,
  }
}

export function useAppStore() {
  const [colorMode, setColorModeState] = useState<AppColorMode>(() => loadMode())
  const [slicerTarget, setSlicerTargetState] = useState<SlicerTarget>(() => loadSlicerTarget())
  const [modelUrl, setModelUrl] = useState<string | null>(null)
  const [modelName, setModelName] = useState<string | null>(null)
  const [modelKind, setModelKind] = useState<'stl' | 'obj' | null>(null)
  const [modelDataUrl, setModelDataUrl] = useState<string | null>(null)
  const [filaments, setFilaments] = useState<Filament[]>(() => loadFilaments())
  const [stickers, setStickers] = useState<Sticker[]>([])
  const [selectedStickerId, setSelectedStickerId] = useState<string | null>(null)
  const [placeMode, setPlaceMode] = useState(false)
  const [pendingImage, setPendingImage] = useState<string | null>(null)
  const [repositionId, setRepositionId] = useState<string | null>(null)
  const pendingImageRef = useRef<string | null>(null)
  const repositionIdRef = useRef<string | null>(null)
  const [baseFilamentId, setBaseFilamentIdState] = useState<string | null>(
    () => localStorage.getItem(OBJECT_FILAMENT_KEY),
  )
  const [baseColor, setBaseColor] = useState(
    () => localStorage.getItem(BASE_COLOR_KEY) || '#D8D2C8',
  )
  const [layerHeightMm, setLayerHeightState] = useState(() => loadLayerHeight())
  const [mixSublayers, setMixSublayers] = useState(
    () => localStorage.getItem(SUBLAYERS_KEY) === '1',
  )
  const [status, setStatus] = useState<string | null>(null)
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const [viewResetToken, setViewResetToken] = useState(0)

  const pastRef = useRef<Sticker[][]>([])
  const futureRef = useRef<Sticker[][]>([])
  const stickersRef = useRef(stickers)

  useEffect(() => {
    stickersRef.current = stickers
  }, [stickers])

  const filamentSlotCount = filaments.length

  const syncHistoryFlags = useCallback(() => {
    setCanUndo(pastRef.current.length > 0)
    setCanRedo(futureRef.current.length > 0)
  }, [])

  const commitStickers = useCallback(
    (updater: (prev: Sticker[]) => Sticker[], opts?: { record?: boolean }) => {
      const record = opts?.record !== false
      setStickers((prev) => {
        const next = updater(prev)
        if (record) {
          pastRef.current = [...pastRef.current, cloneStickers(prev)].slice(-HISTORY_LIMIT)
          futureRef.current = []
        }
        return next
      })
      // Flags update after React flush; schedule microtask from known lengths.
      queueMicrotask(() => {
        setCanUndo(pastRef.current.length > 0)
        setCanRedo(futureRef.current.length > 0)
      })
    },
    [],
  )

  const undo = useCallback(() => {
    const past = pastRef.current
    if (!past.length) return
    const prev = past[past.length - 1]!
    pastRef.current = past.slice(0, -1)
    futureRef.current = [...futureRef.current, cloneStickers(stickersRef.current)]
    setStickers(cloneStickers(prev))
    setSelectedStickerId((cur) => (cur && prev.some((s) => s.id === cur) ? cur : null))
    syncHistoryFlags()
    setStatus('Undo')
  }, [syncHistoryFlags])

  const redo = useCallback(() => {
    const future = futureRef.current
    if (!future.length) return
    const next = future[future.length - 1]!
    futureRef.current = future.slice(0, -1)
    pastRef.current = [...pastRef.current, cloneStickers(stickersRef.current)]
    setStickers(cloneStickers(next))
    setSelectedStickerId((cur) => (cur && next.some((s) => s.id === cur) ? cur : null))
    syncHistoryFlags()
    setStatus('Redo')
  }, [syncHistoryFlags])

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

  useEffect(() => {
    localStorage.setItem(LAYER_HEIGHT_KEY, String(layerHeightMm))
  }, [layerHeightMm])

  useEffect(() => {
    localStorage.setItem(SUBLAYERS_KEY, mixSublayers ? '1' : '0')
  }, [mixSublayers])

  const setLayerHeightMm = useCallback((mm: number) => setLayerHeightState(clampLayerHeight(mm)), [])

  /** Blend-ratio limits for matching; PrusaSlicer prints mixes as solid slots. */
  const mixPrint = useMemo<MixPrintSettings>(
    () => ({ layerHeightMm, sublayers: mixSublayers, layerLimited: slicerTarget !== 'prusa' }),
    [layerHeightMm, mixSublayers, slicerTarget],
  )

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
        : 'Filament mode — posterize to filament mixes, 3MF for Orca / Bambu / Prusa',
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
    commitStickers((prev) =>
      prev.map((s) => ({ ...s, maxColors: clampMaxColors(s.maxColors, n) })),
    )
  }, [commitStickers])

  const clearPlacement = useCallback(() => {
    pendingImageRef.current = null
    repositionIdRef.current = null
    setPendingImage(null)
    setRepositionId(null)
    setPlaceMode(false)
  }, [])

  const loadModel = useCallback(
    async (file: File) => {
      if (!isSupportedModelFile(file)) {
        setStatus('Please choose an .stl or .obj file')
        return
      }
      const kind = detectModelKind(file.name)!
      if (modelUrl) URL.revokeObjectURL(modelUrl)
      const url = URL.createObjectURL(file)
      let dataUrl: string | null = null
      try {
        dataUrl = await fileToDataUrl(file)
      } catch {
        dataUrl = null
      }
      setModelUrl(url)
      setModelName(file.name)
      setModelKind(kind)
      setModelDataUrl(dataUrl)
      pastRef.current = []
      futureRef.current = []
      syncHistoryFlags()
      setStickers([])
      setSelectedStickerId(null)
      clearPlacement()
      setViewResetToken((t) => t + 1)
      setStatus(`Loaded ${file.name}`)
    },
    [modelUrl, clearPlacement, syncHistoryFlags],
  )

  /** @deprecated use loadModel — kept for existing call sites */
  const loadStl = useCallback(
    (file: File) => {
      void loadModel(file)
    },
    [loadModel],
  )

  const addFilament = useCallback((filament: Omit<Filament, 'id'>) => {
    const next: Filament = { ...filament, id: crypto.randomUUID() }
    setFilaments((prev) => {
      if (prev.length >= 16) return prev
      return [...prev, next]
    })
    commitStickers((prev) =>
      prev.map((s) => ({
        ...s,
        maxColors: clampMaxColors(s.maxColors, Math.min(16, filamentSlotCount + 1)),
      })),
    )
    return next
  }, [filamentSlotCount, commitStickers])

  const updateFilament = useCallback((id: string, patch: Partial<Filament>) => {
    setFilaments((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)))
  }, [])

  const removeFilament = useCallback((id: string) => {
    setFilaments((prev) => {
      if (prev.length <= 2) return prev
      return prev.filter((f) => f.id !== id)
    })
    commitStickers((prev) =>
      prev.map((s) => ({
        ...s,
        maxColors: clampMaxColors(s.maxColors, Math.max(2, filamentSlotCount - 1)),
      })),
    )
    setBaseFilamentIdState((cur) => (cur === id ? null : cur))
  }, [filamentSlotCount, commitStickers])

  const beginPlaceSticker = useCallback((imageDataUrl: string) => {
    pendingImageRef.current = imageDataUrl
    repositionIdRef.current = null
    setPendingImage(imageDataUrl)
    setRepositionId(null)
    setPlaceMode(true)
    setSelectedStickerId(null)
    setStatus('Click the model to place the sticker')
  }, [])

  const beginRepositionSticker = useCallback((id: string) => {
    const sticker = stickersRef.current.find((s) => s.id === id)
    if (!sticker) return
    pendingImageRef.current = sticker.imageDataUrl
    repositionIdRef.current = id
    setPendingImage(sticker.imageDataUrl)
    setRepositionId(id)
    setPlaceMode(true)
    setSelectedStickerId(id)
    setStatus('Click the model to move the sticker')
  }, [])

  const placeStickerAt = useCallback(
    (hit: {
      position: [number, number, number]
      normal: [number, number, number]
      /** Model up axis: new stickers stand upright on it, moves keep their spin. */
      up?: [number, number, number]
      /** Default edge (mm) for new stickers on this model. */
      size?: number
      /** Image width / height for new stickers. */
      aspect?: number
    }) => {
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
      const sticker = {
        ...defaultStickerFields(image, stickersRef.current.length, filaments.length),
        position: hit.position,
        normal: hit.normal,
        rotation: hit.up ? uprightRotation(hit.normal, hit.up) : 0,
        ...(hit.size ? sizeForAspect(hit.size, hit.aspect) : {}),
      }
      commitStickers((prev) => [...prev, sticker])
      setSelectedStickerId(sticker.id)
      clearPlacement()
      setStatus('Sticker placed — adjust size and mode in the panel')
    },
    [filaments.length, commitStickers, clearPlacement],
  )

  /**
   * Live sticker edits. Pass `{ record: true }` for discrete actions
   * (mode change, wrap, etc.). Sliders should call `checkpointHistory`
   * once on pointer-down, then update with the default (no record) so
   * undo restores the pre-drag state in one step.
   */
  const updateSticker = useCallback(
    (id: string, patch: Partial<Sticker>, opts?: { record?: boolean }) => {
      commitStickers(
        (prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)),
        { record: opts?.record === true },
      )
    },
    [commitStickers],
  )

  const checkpointHistory = useCallback(() => {
    pastRef.current = [...pastRef.current, cloneStickers(stickersRef.current)].slice(
      -HISTORY_LIMIT,
    )
    futureRef.current = []
    syncHistoryFlags()
  }, [syncHistoryFlags])

  const removeSticker = useCallback(
    (id: string) => {
      commitStickers((prev) => prev.filter((s) => s.id !== id))
      setSelectedStickerId((cur) => (cur === id ? null : cur))
      if (repositionIdRef.current === id) clearPlacement()
      setStatus('Sticker deleted')
    },
    [commitStickers, clearPlacement],
  )

  const clearStickers = useCallback(() => {
    if (!stickersRef.current.length) return
    commitStickers(() => [])
    setSelectedStickerId(null)
    clearPlacement()
    setStatus('Cleared all stickers')
  }, [commitStickers, clearPlacement])

  const duplicateSticker = useCallback(
    (id: string) => {
      const src = stickersRef.current.find((s) => s.id === id)
      if (!src) return
      const copy: Sticker = {
        ...src,
        id: crypto.randomUUID(),
        name: `${src.name} copy`,
        position: [...src.position] as [number, number, number],
        normal: [...src.normal] as [number, number, number],
      }
      commitStickers((prev) => {
        const i = prev.findIndex((s) => s.id === id)
        if (i < 0) return [...prev, copy]
        const next = [...prev]
        next.splice(i + 1, 0, copy)
        return next
      })
      setSelectedStickerId(copy.id)
      setStatus('Sticker duplicated')
    },
    [commitStickers],
  )

  const replaceStickerImage = useCallback(
    async (id: string, file: File) => {
      const dataUrl = await fileToStickerDataUrl(file)
      const img = await loadImage(dataUrl)
      const w = img.naturalWidth || img.width
      const h = img.naturalHeight || img.height
      // Keep the sticker's longer edge but take the new image's proportions.
      commitStickers((prev) =>
        prev.map((s) =>
          s.id === id
            ? {
                ...s,
                imageDataUrl: dataUrl,
                ...(w > 0 && h > 0 ? sizeForAspect(Math.max(s.width, s.height), w / h) : {}),
              }
            : s,
        ),
      )
      setStatus('Sticker image replaced')
    },
    [commitStickers],
  )

  const flipSelectedSticker = useCallback(
    async (axes: { horizontal?: boolean; vertical?: boolean }) => {
      const id = selectedStickerId
      const sticker = stickersRef.current.find((s) => s.id === id)
      if (!sticker) return
      const next = await flipImageDataUrl(sticker.imageDataUrl, axes)
      commitStickers((prev) =>
        prev.map((s) => (s.id === sticker.id ? { ...s, imageDataUrl: next } : s)),
      )
      setStatus(
        axes.horizontal && axes.vertical
          ? 'Flipped both axes'
          : axes.horizontal
            ? 'Flipped horizontal'
            : 'Flipped vertical',
      )
    },
    [selectedStickerId, commitStickers],
  )

  const dropBackgroundOnSelected = useCallback(async () => {
    const id = selectedStickerId
    const sticker = stickersRef.current.find((s) => s.id === id)
    if (!sticker) return
    const next = await dropLightBackground(sticker.imageDataUrl)
    commitStickers((prev) =>
      prev.map((s) => (s.id === sticker.id ? { ...s, imageDataUrl: next } : s)),
    )
    setStatus('Dropped light background')
  }, [selectedStickerId, commitStickers])

  const beginPlaceTextSticker = useCallback(
    (options: TextStickerOptions) => {
      const dataUrl = renderTextSticker(options)
      beginPlaceSticker(dataUrl)
      setStatus('Click the model to place the text sticker')
    },
    [beginPlaceSticker],
  )

  const beginPlaceImageFile = useCallback(
    async (file: File) => {
      const dataUrl = await fileToStickerDataUrl(file)
      beginPlaceSticker(dataUrl)
    },
    [beginPlaceSticker],
  )

  /** Reorder stack: later list index = on top. delta −1 = send toward bottom. */
  const moveSticker = useCallback(
    (id: string, delta: number) => {
      commitStickers((prev) => {
        const i = prev.findIndex((s) => s.id === id)
        if (i < 0) return prev
        const j = i + delta
        if (j < 0 || j >= prev.length) return prev
        const next = [...prev]
        const [item] = next.splice(i, 1)
        next.splice(j, 0, item!)
        return next
      })
      setStatus(delta > 0 ? 'Moved sticker toward top of stack' : 'Moved sticker toward bottom of stack')
    },
    [commitStickers],
  )

  const setStickerMode = useCallback(
    (id: string, mode: StickerMode) => {
      updateSticker(id, { mode: normalizeStickerMode(mode) }, { record: true })
    },
    [updateSticker],
  )

  const cancelPlaceMode = useCallback(() => {
    clearPlacement()
    setStatus('Placement cancelled')
  }, [clearPlacement])

  const resetView = useCallback(() => {
    setViewResetToken((t) => t + 1)
    setStatus('View reset')
  }, [])

  const buildProject = useCallback((): SpoolmarkProject => {
    return {
      version: PROJECT_VERSION,
      colorMode,
      slicerTarget,
      baseColor,
      baseFilamentId: resolvedBaseFilamentId,
      filaments,
      stickers: cloneStickers(stickers),
      modelName,
      modelDataUrl,
      layerHeightMm,
      mixSublayers,
    }
  }, [
    layerHeightMm,
    mixSublayers,
    colorMode,
    slicerTarget,
    baseColor,
    resolvedBaseFilamentId,
    filaments,
    stickers,
    modelName,
    modelDataUrl,
  ])

  const loadProject = useCallback(
    async (file: File) => {
      const text = await file.text()
      const project = parseProject(text)
      if (modelUrl) URL.revokeObjectURL(modelUrl)

      let nextUrl: string | null = null
      let nextKind: 'stl' | 'obj' | null = null
      if (project.modelDataUrl) {
        nextUrl = dataUrlToObjectUrl(project.modelDataUrl)
        nextKind = detectModelKind(project.modelName) ?? 'stl'
      }

      let stickers = project.stickers
      if (project.legacyNormalized && stickers.length > 0) {
        if (!nextUrl || !nextKind) {
          throw new Error('This older project has no embedded model, so its stickers cannot be placed')
        }
        const geometry = await loadModelGeometry(nextUrl, nextKind)
        stickers = convertLegacyStickers(stickers, legacyNormalizedFrame(geometry))
        geometry.dispose()
      }

      setColorModeState(project.colorMode)
      setSlicerTargetState(project.slicerTarget)
      setBaseColor(project.baseColor)
      setFilaments(
        resizeFilaments(
          project.filaments.length ? project.filaments : defaultFilaments(),
          Math.min(16, Math.max(2, project.filaments.length || 4)),
        ),
      )
      setBaseFilamentIdState(project.baseFilamentId)
      if (project.layerHeightMm != null) setLayerHeightState(clampLayerHeight(project.layerHeightMm))
      if (project.mixSublayers != null) setMixSublayers(project.mixSublayers)
      setModelName(project.modelName)
      setModelDataUrl(project.modelDataUrl)
      setModelUrl(nextUrl)
      setModelKind(nextKind)
      pastRef.current = []
      futureRef.current = []
      syncHistoryFlags()
      setStickers(cloneStickers(stickers))
      setSelectedStickerId(stickers[stickers.length - 1]?.id ?? null)
      clearPlacement()
      setViewResetToken((t) => t + 1)
      setStatus(
        nextUrl
          ? `Loaded project · ${project.stickers.length} sticker${project.stickers.length === 1 ? '' : 's'}`
          : `Loaded project (re-upload model) · ${project.stickers.length} stickers`,
      )
    },
    [modelUrl, clearPlacement, syncHistoryFlags],
  )

  return {
    layerHeightMm,
    setLayerHeightMm,
    mixSublayers,
    setMixSublayers,
    mixPrint,
    colorMode,
    setColorMode,
    slicerTarget,
    setSlicerTarget,
    modelUrl,
    modelName,
    modelKind,
    filamentSlotCount,
    setFilamentSlotCount,
    filaments,
    stickers,
    selectedStickerId,
    selectedSticker,
    placeMode,
    pendingImage,
    repositionId,
    baseFilamentId: resolvedBaseFilamentId,
    baseColor,
    setBaseColor,
    status,
    setStatus,
    setSelectedStickerId,
    setBaseFilamentId,
    setPlaceMode,
    cancelPlaceMode,
    loadStl,
    loadModel,
    addFilament,
    updateFilament,
    removeFilament,
    beginPlaceSticker,
    beginPlaceImageFile,
    beginPlaceTextSticker,
    beginRepositionSticker,
    placeStickerAt,
    updateSticker,
    checkpointHistory,
    removeSticker,
    clearStickers,
    duplicateSticker,
    replaceStickerImage,
    flipSelectedSticker,
    dropBackgroundOnSelected,
    moveSticker,
    setStickerMode,
    undo,
    redo,
    canUndo,
    canRedo,
    resetView,
    viewResetToken,
    buildProject,
    loadProject,
  }
}

export type AppStore = ReturnType<typeof useAppStore>
