import { useEffect, useMemo, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import * as THREE from 'three'
import type { AppColorMode, Filament, Sticker } from '../types'
import { usePosterizedImage } from '../hooks/usePosterizedImage'
import { stickerMatchThicknessMm } from '../lib/stickerFrame'
import {
  buildProjectedPreviewPatch,
  previewStackExtraOffset,
  projectFieldForSticker,
} from '../lib/projectedStickers'
import {
  averageStackLift,
  resolveFilamentStack,
  resolveStandardStack,
  STACK_GAP_MM,
} from '../lib/stickerStack'
import {
  defaultStickerSize,
  loadModelGeometry,
  modelDisplayTransform,
  prepareModelGeometry,
  type ModelKind,
} from '../lib/loadModelGeometry'

type PlaceHit = {
  position: [number, number, number]
  normal: [number, number, number]
  /** Default sticker edge (mm) for this model. */
  size?: number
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
  colorMode,
  filaments,
  objectFilament,
  onPlace,
  onSelectSticker,
  geometryRef,
}: {
  url: string
  kind: ModelKind
  color: string
  stickers: Sticker[]
  selectedStickerId: string | null
  placeMode: boolean
  pendingImage: string | null
  colorMode: AppColorMode
  filaments: Filament[]
  objectFilament: Filament | null
  onPlace: (hit: PlaceHit) => void
  onSelectSticker: (id: string) => void
  geometryRef: MutableRefObject<THREE.BufferGeometry | null>
}) {
  const [rawGeometry, setRawGeometry] = useState<THREE.BufferGeometry | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const meshRef = useRef<THREE.Mesh>(null)
  const [hover, setHover] = useState<PlaceHit | null>(null)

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
          setRawGeometry(null)
          setLoadError(err instanceof Error ? err.message : 'Failed to load model')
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

  const prepared = useMemo(() => {
    if (!rawGeometry) return null
    return prepareModelGeometry(rawGeometry)
  }, [rawGeometry])

  const display = useMemo(
    () => (prepared ? modelDisplayTransform(prepared, kind) : null),
    [prepared, kind],
  )
  const placeSize = useMemo(() => defaultStickerSize(prepared), [prepared])

  useEffect(() => {
    geometryRef.current = prepared
    return () => {
      if (geometryRef.current === prepared) geometryRef.current = null
    }
  }, [prepared, geometryRef])

  useEffect(() => () => prepared?.dispose(), [prepared])

  const hoverHit = placeMode ? hover : null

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
          onPlace({ ...localHit(e), size: placeSize })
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

      {stickers.map((sticker) => (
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

      {placeMode && pendingImage && hoverHit && (
        <ProjectedSticker
          source={prepared}
          sticker={{
            id: 'ghost',
            name: 'ghost',
            imageDataUrl: pendingImage,
            position: hoverHit.position,
            normal: hoverHit.normal,
            rotation: 0,
            width: placeSize,
            height: placeSize,
            mode: 'color',
            raiseMm: 0.4,
            shellMm: 0.4,
            maxColors: 8,
            wrapDeg: 110,
          }}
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
      ? { stickers, stickerId: sticker.id, getBaseGeometry: () => source }
      : undefined,
  )

  const [asyncLift, setAsyncLift] = useState(0)
  const extraOffset = ghost || stackIndex <= 0 ? 0 : asyncLift

  useEffect(() => {
    if (ghost || stackIndex <= 0) return
    let cancelled = false
    const lowerStickers = stickers.slice(0, stackIndex)
    ;(async () => {
      try {
        if (colorMode === 'filament' && filaments.length > 0) {
          const layers = await resolveFilamentStack({
            baseGeometry: source,
            stickers: lowerStickers,
            filaments,
            objectFilament,
          })
          const lift = previewStackExtraOffset(source, sticker, layers)
          if (!cancelled) setAsyncLift(lift)
        } else {
          const layers = await resolveStandardStack({
            baseGeometry: source,
            stickers: lowerStickers,
            objectColorHex: objectFilament?.color ?? baseColor,
          })
          const field = projectFieldForSticker(source, sticker)
          const lift = averageStackLift(field, layers)
          if (!cancelled) setAsyncLift(lift)
        }
      } catch {
        if (!cancelled) {
          setAsyncLift(
            lowerStickers.reduce(
              (s, L) => s + stickerMatchThicknessMm(L) + STACK_GAP_MM,
              0,
            ),
          )
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [
    ghost,
    stackIndex,
    stickers,
    source,
    sticker,
    colorMode,
    filaments,
    objectFilament,
    baseColor,
  ])

  const texture = useMemo(() => {
    const t = new THREE.TextureLoader().load(displayUrl)
    t.colorSpace = THREE.SRGBColorSpace
    t.flipY = true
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
  }, [source, sticker, ghost, extraOffset])

  useEffect(() => () => patch?.dispose(), [patch])

  if (!patch) return null

  return (
    <mesh
      geometry={patch}
      frustumCulled={false}
      raycast={placeMode || ghost ? () => undefined : undefined}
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
