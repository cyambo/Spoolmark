import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { AppColorMode, Filament, Sticker } from '../types'
import { usePosterizedImage } from '../hooks/usePosterizedImage'
import {
  modelUpAxis,
  rotationAfterMove,
  sizeForAspect,
  stickerMatchThicknessMm,
  uprightRotation,
} from '../lib/stickerFrame'
import { loadImage } from '../lib/color'
import { buildProjectedPreviewPatch } from '../lib/projectedStickers'
import {
  resolveStandardStack,
  STACK_GAP_MM,
  type ResolvedStackLayer,
} from '../lib/stickerStack'
import {
  defaultStickerSize,
  loadModelGeometry,
  modelDisplayTransform,
  prepareModelGeometry,
  type ModelKind,
} from '../lib/loadModelGeometry'
import { describeMeshRepair } from '../lib/meshRepair'

/** What a 3MF import merged or left out, or null for a plain single-object file. */
function describe3mfImport(geometry: THREE.BufferGeometry): string | null {
  const info = geometry.userData.threeMf as
    | { itemCount: number; skippedVolumes: number }
    | undefined
  if (!info) return null
  const parts: string[] = []
  if (info.itemCount > 1) parts.push(`merged ${info.itemCount} objects into one model`)
  if (info.skippedVolumes > 0) {
    parts.push(
      `left out ${info.skippedVolumes} modifier / negative volume${info.skippedVolumes === 1 ? '' : 's'}`,
    )
  }
  return parts.length ? `3MF: ${parts.join(', ')}` : null
}

export type PlaceHit = {
  position: [number, number, number]
  normal: [number, number, number]
  /** The model's up axis (file coordinates) — new stickers stand upright on it. */
  up?: [number, number, number]
  /** Default sticker edge (mm) for this model. */
  size?: number
  /** Pending image width / height, so new stickers keep the image's shape. */
  aspect?: number
}

/** width / height of an image, or null until it has loaded. */
function useImageAspect(url: string | null): number | null {
  const [state, setState] = useState<{ url: string; aspect: number } | null>(null)
  useEffect(() => {
    if (!url) return
    let cancelled = false
    loadImage(url)
      .then((img) => {
        const w = img.naturalWidth || img.width
        const h = img.naturalHeight || img.height
        if (!cancelled && w > 0 && h > 0) setState({ url, aspect: w / h })
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [url])
  return url && state?.url === url ? state.aspect : null
}

function localHit(e: {
  object: THREE.Object3D
  point: THREE.Vector3
  face?: THREE.Face | null
  normal?: THREE.Vector3
}): PlaceHit {
  const localPoint = e.object.worldToLocal(e.point.clone())
  // three.js reports intersection normals in the mesh's own (local) space
  // already — transforming them again rotated the projector whenever the
  // model was rotated or shown Z-up.
  const localNormal = (e.normal ?? e.face?.normal ?? new THREE.Vector3(0, 0, 1))
    .clone()
    .normalize()
  return {
    position: [localPoint.x, localPoint.y, localPoint.z],
    normal: [localNormal.x, localNormal.y, localNormal.z],
  }
}

export function ModelMesh({
  url,
  kind,
  color,
  stickers,
  selectedStickerId,
  placeMode,
  pendingImage,
  repositioning,
  colorMode,
  filaments,
  objectFilament,
  onPlace,
  onSelectSticker,
  onGeometry,
  onModelNotice,
}: {
  url: string
  kind: ModelKind
  color: string
  stickers: Sticker[]
  selectedStickerId: string | null
  placeMode: boolean
  pendingImage: string | null
  /** Placement is moving the selected sticker rather than adding a new one. */
  repositioning?: boolean
  colorMode: AppColorMode
  filaments: Filament[]
  objectFilament: Filament | null
  onPlace: (hit: PlaceHit) => void
  onSelectSticker: (id: string) => void
  onGeometry: (geometry: THREE.BufferGeometry | null) => void
  /** Status-bar message about the model itself (load-time repair). */
  onModelNotice?: (message: string) => void
}) {
  const [rawGeometry, setRawGeometry] = useState<THREE.BufferGeometry | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const meshRef = useRef<THREE.Mesh>(null)
  const [hover, setHover] = useState<PlaceHit | null>(null)

  // Status-bar notes about the model: load failures and what the load-time
  // repair did. useEffectEvent reads the latest onModelNotice without
  // re-running effects when the parent passes a new callback.
  const notifyModel = useEffectEvent((message: string) => onModelNotice?.(message))

  useEffect(() => {
    let cancelled = false
    let loaded: THREE.BufferGeometry | null = null
    const loadId = `${kind}:${url}`
    void (async () => {
      try {
        const geo = await loadModelGeometry(url, kind)
        if (cancelled) {
          geo.dispose()
          return
        }
        loaded = geo
        setRawGeometry(geo)
        setLoadError(null)
      } catch (err) {
        if (!cancelled) {
          const message = err instanceof Error ? err.message : String(err)
          setRawGeometry(null)
          setLoadError(message)
          // Say so: otherwise the status still reads "Loaded …" over an empty view.
          notifyModel(`Could not read this model: ${message || 'unknown error'}`)
        }
      }
    })()
    return () => {
      cancelled = true
      loaded?.dispose()
      // Drop stale geometry when url/kind changes (loadId keeps intent clear).
      void loadId
    }
  }, [url, kind])

  const preparedModel = useMemo(
    () => (rawGeometry ? prepareModelGeometry(rawGeometry) : null),
    [rawGeometry],
  )
  const prepared = preparedModel?.geometry ?? null

  useEffect(() => {
    if (!preparedModel || !rawGeometry) return
    const notes: string[] = []
    const threeMf = describe3mfImport(rawGeometry)
    if (threeMf) notes.push(threeMf)
    const repair = describeMeshRepair(preparedModel.repair)
    if (repair) notes.push(repair)
    if (notes.length) notifyModel(notes.join(' · '))
  }, [preparedModel, rawGeometry])

  const display = useMemo(
    () => (prepared ? modelDisplayTransform(prepared, kind) : null),
    [prepared, kind],
  )
  const placeSize = useMemo(() => defaultStickerSize(prepared), [prepared])
  const up = useMemo(() => modelUpAxis(kind), [kind])
  const pendingAspect = useImageAspect(placeMode ? pendingImage : null)

  const reportGeometry = useEffectEvent((g: THREE.BufferGeometry | null) => onGeometry(g))
  useEffect(() => {
    reportGeometry(prepared)
    return () => reportGeometry(null)
  }, [prepared])

  useEffect(() => () => prepared?.dispose(), [prepared])

  const hoverHit = placeMode ? hover : null
  const movingSticker = repositioning
    ? (stickers.find((s) => s.id === selectedStickerId) ?? null)
    : null
  // The ghost shows exactly where and how the click will place the sticker.
  const ghostSticker: Sticker | null =
    placeMode && pendingImage && hoverHit
      ? movingSticker
        ? {
            ...movingSticker,
            id: 'ghost',
            imageDataUrl: pendingImage,
            position: hoverHit.position,
            normal: hoverHit.normal,
            rotation: rotationAfterMove(movingSticker, hoverHit.normal, up),
          }
        : {
            id: 'ghost',
            name: 'ghost',
            imageDataUrl: pendingImage,
            position: hoverHit.position,
            normal: hoverHit.normal,
            rotation: uprightRotation(hoverHit.normal, up),
            ...sizeForAspect(placeSize, pendingAspect),
            mode: 'color',
            raiseMm: 0.4,
            shellMm: 0.4,
            maxColors: 8,
            mapping: 'wrap',
            wrapDeg: 110,
          }
      : null

  if (loadError) {
    return null
  }

  if (!prepared || !display) return null

  // Geometry stays in file coordinates (mm); only this group fits it to the view.
  return (
    <group
      position={display.position}
      rotation={[display.rotationX, 0, 0]}
      scale={display.scale}
    >
      <mesh
        ref={meshRef}
        geometry={prepared}
        castShadow
        receiveShadow
        onClick={(e) => {
          e.stopPropagation()
          if (!placeMode || !e.face) return
          onPlace({
            ...localHit(e),
            up,
            size: placeSize,
            ...(pendingAspect ? { aspect: pendingAspect } : {}),
          })
        }}
        onPointerMove={(e) => {
          if (!placeMode || !e.face) return
          setHover(localHit(e))
        }}
        onPointerOver={() => {
          document.body.style.cursor = placeMode ? 'crosshair' : 'grab'
        }}
        onPointerOut={() => {
          document.body.style.cursor = 'default'
          if (placeMode) setHover(null)
        }}
      >
        <meshStandardMaterial color={color} roughness={0.45} metalness={0.08} />
      </mesh>

      {/* Hidden stickers aren't drawn, but still stack: the ones above them
          keep the lift and colours they print with. */}
      {stickers.filter((sticker) => !sticker.hidden).map((sticker) => (
        <ProjectedSticker
          key={sticker.id}
          source={prepared}
          sticker={sticker}
          stickers={stickers}
          selected={sticker.id === selectedStickerId}
          placeMode={placeMode}
          colorMode={colorMode}
          filaments={filaments}
          objectFilament={objectFilament}
          baseColor={color}
          onSelect={() => onSelectSticker(sticker.id)}
        />
      ))}

      {ghostSticker && (
        <ProjectedSticker
          source={prepared}
          sticker={ghostSticker}
          stickers={stickers}
          selected={false}
          placeMode
          ghost
          colorMode={colorMode}
          filaments={filaments}
          objectFilament={objectFilament}
          baseColor={color}
          onSelect={() => undefined}
        />
      )}
    </group>
  )
}

function ProjectedSticker({
  source,
  sticker,
  stickers,
  selected,
  placeMode,
  ghost,
  colorMode,
  filaments,
  objectFilament,
  baseColor,
  onSelect,
}: {
  source: THREE.BufferGeometry
  sticker: Sticker
  stickers: Sticker[]
  selected: boolean
  placeMode: boolean
  ghost?: boolean
  colorMode: AppColorMode
  filaments: Filament[]
  objectFilament: Filament | null
  baseColor: string
  onSelect: () => void
}) {
  const stackIndex = stickers.findIndex((s) => s.id === sticker.id)
  const displayUrl = usePosterizedImage(
    sticker.imageDataUrl,
    filaments,
    sticker.maxColors,
    colorMode === 'filament' && !ghost,
    objectFilament,
    stickerMatchThicknessMm(sticker),
    !ghost && colorMode === 'filament'
      ? { stickers, stickerId: sticker.id, baseGeometry: source }
      : undefined,
  )

  // Lower stack layers: the preview lifts each sample exactly as the export
  // lifts that cell. Lift only depends on which lower cells are opaque and how
  // thick they print, so the full-color resolver serves both modes.
  const [lower, setLower] = useState<{
    layers: ResolvedStackLayer[] | null
    fallbackLift: number
  } | null>(null)
  const stacked = !ghost && stackIndex > 0

  useEffect(() => {
    if (!stacked) return
    let cancelled = false
    const lowerStickers = stickers.slice(0, stackIndex)
    ;(async () => {
      try {
        const layers = await resolveStandardStack({
          baseGeometry: source,
          stickers: lowerStickers,
          objectColorHex: baseColor,
        })
        if (!cancelled) setLower({ layers, fallbackLift: 0 })
      } catch {
        if (!cancelled) {
          setLower({
            layers: null,
            fallbackLift: lowerStickers.reduce(
              (s, L) => s + stickerMatchThicknessMm(L) + STACK_GAP_MM,
              0,
            ),
          })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [stacked, stackIndex, stickers, source, baseColor])

  const lowerLayers = stacked ? (lower?.layers ?? undefined) : undefined
  const extraOffset = stacked ? (lower?.fallbackLift ?? 0) : 0

  const texture = useMemo(() => {
    const t = new THREE.TextureLoader().load(displayUrl)
    t.colorSpace = THREE.SRGBColorSpace
    // Field UVs put v = 0 at the image's top row (same as the GLB export).
    t.flipY = false
    t.wrapS = THREE.ClampToEdgeWrapping
    t.wrapT = THREE.ClampToEdgeWrapping
    return t
  }, [displayUrl])

  useEffect(() => () => texture.dispose(), [texture])

  const [patch, setPatch] = useState<THREE.BufferGeometry | null>(null)

  useEffect(() => {
    let cancelled = false
    let built: THREE.BufferGeometry | null = null
    ;(async () => {
      try {
        const next = await buildProjectedPreviewPatch(source, sticker, {
          ghost: !!ghost,
          extraOffsetMm: extraOffset,
          lowerLayers,
        })
        if (cancelled) {
          next?.dispose()
          return
        }
        built = next
        setPatch(next)
      } catch {
        if (!cancelled) setPatch(null)
      }
    })()
    return () => {
      cancelled = true
      built?.dispose()
    }
  }, [source, sticker, ghost, extraOffset, lowerLayers])

  useEffect(() => () => patch?.dispose(), [patch])

  if (!patch) return null

  return (
    <mesh
      geometry={patch}
      frustumCulled={false}
      // Locked stickers let clicks through to the model and stickers below.
      raycast={placeMode || ghost || sticker.locked ? () => undefined : undefined}
      onClick={(e) => {
        e.stopPropagation()
        if (!ghost) onSelect()
      }}
      renderOrder={Math.max(0, stackIndex) + 10}
    >
      <meshBasicMaterial
        map={texture}
        transparent
        opacity={ghost ? 0.55 : 1}
        depthWrite={false}
        depthTest
        toneMapped={false}
        color={selected ? '#ffe8d8' : '#ffffff'}
        polygonOffset
        polygonOffsetFactor={-8 - Math.max(0, stackIndex)}
        polygonOffsetUnits={-8 - Math.max(0, stackIndex)}
        side={THREE.FrontSide}
      />
    </mesh>
  )
}
