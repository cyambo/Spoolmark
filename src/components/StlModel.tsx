import { useEffect, useMemo, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import { useLoader } from '@react-three/fiber'
import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import type { AppColorMode, Filament, Sticker } from '../types'
import { usePosterizedImage } from '../hooks/usePosterizedImage'
import { stickerMatchThicknessMm } from '../lib/stickerFrame'
import {
  buildProjectedPreviewPatch,
  previewPatchOffset,
  previewStackExtraOffset,
  projectFieldForSticker,
} from '../lib/projectedStickers'
import {
  createProjectiveStickerMaterial,
  projectivePreviewParams,
} from '../lib/projectiveStickerPreview'
import {
  averageStackLift,
  resolveFilamentStack,
  resolveStandardStack,
  STACK_GAP_MM,
} from '../lib/stickerStack'

const _invWorld = new THREE.Matrix4()

function localHit(e: {
  object: THREE.Object3D
  point: THREE.Vector3
  face?: THREE.Face | null
  normal?: THREE.Vector3
}): { position: [number, number, number]; normal: [number, number, number] } {
  const localPoint = e.object.worldToLocal(e.point.clone())
  const localNormal = e.normal
    ? e.normal.clone().transformDirection(_invWorld.copy(e.object.matrixWorld).invert()).normalize()
    : (e.face?.normal.clone().normalize() ?? new THREE.Vector3(0, 0, 1))
  return {
    position: [localPoint.x, localPoint.y, localPoint.z],
    normal: [localNormal.x, localNormal.y, localNormal.z],
  }
}

export function StlModel({
  url,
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
  color: string
  stickers: Sticker[]
  selectedStickerId: string | null
  placeMode: boolean
  pendingImage: string | null
  colorMode: AppColorMode
  filaments: Filament[]
  objectFilament: Filament | null
  onPlace: (hit: {
    position: [number, number, number]
    normal: [number, number, number]
  }) => void
  onSelectSticker: (id: string) => void
  geometryRef: MutableRefObject<THREE.BufferGeometry | null>
}) {
  const geometry = useLoader(STLLoader, url)
  const meshRef = useRef<THREE.Mesh>(null)
  const [hover, setHover] = useState<{
    position: [number, number, number]
    normal: [number, number, number]
  } | null>(null)

  const prepared = useMemo(() => {
    const g = geometry.clone()
    g.computeVertexNormals()
    g.center()
    g.computeBoundingBox()
    const size = new THREE.Vector3()
    g.boundingBox!.getSize(size)
    const maxDim = Math.max(size.x, size.y, size.z) || 1
    const scale = 80 / maxDim
    g.scale(scale, scale, scale)
    g.computeBoundingBox()
    return g
  }, [geometry])

  useEffect(() => {
    geometryRef.current = prepared
    return () => {
      if (geometryRef.current === prepared) geometryRef.current = null
    }
  }, [prepared, geometryRef])

  const hoverHit = placeMode ? hover : null

  return (
    <group>
      <mesh
        ref={meshRef}
        geometry={prepared}
        castShadow
        receiveShadow
        onClick={(e) => {
          e.stopPropagation()
          if (!placeMode || !e.face) return
          onPlace(localHit(e))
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
            width: 20,
            height: 20,
            mode: 'color',
            raiseMm: 0.4,
            shellMm: 0.4,
            maxColors: 8,
            wrapDeg: 110,
            projectRes: 14,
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
          const lift = previewStackExtraOffset(source, sticker, layers, false)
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
        // Fall back to a coarse list-order lift so stacked previews still separate.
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
    // Projection UVs are image-space (v=0 at the sticker top); don't flip.
    t.flipY = false
    t.wrapS = THREE.ClampToEdgeWrapping
    t.wrapT = THREE.ClampToEdgeWrapping
    return t
  }, [displayUrl])

  useEffect(() => () => texture.dispose(), [texture])

  // Projective fragment paint on the base mesh: every groove wall/floor inside
  // the projector band gets the sticker. Mesh-clip / Decal patches drop steep
  // sulcus walls and read as peak-only shreds. Huge footprints still use the
  // field patch so we don't paint through hollow shells.
  const projective = useMemo(() => {
    const params = projectivePreviewParams(source, sticker, {
      inflateMm: previewPatchOffset(!!ghost) + extraOffset,
    })
    if (params.oversized) return null
    return {
      params,
      material: createProjectiveStickerMaterial(texture, params, {
        ghost: !!ghost,
        selected,
        stackIndex,
        opacity: ghost ? 0.55 : 1,
      }),
    }
  }, [source, sticker, texture, ghost, extraOffset, selected, stackIndex])

  useEffect(
    () => () => {
      projective?.material.dispose()
    },
    [projective],
  )

  const patch = useMemo(() => {
    if (projective) return null
    return buildProjectedPreviewPatch(source, sticker, {
      ghost: !!ghost,
      extraOffsetMm: extraOffset,
    })
  }, [projective, source, sticker, ghost, extraOffset])

  useEffect(() => () => patch?.dispose(), [patch])

  if (projective) {
    return (
      <mesh
        geometry={source}
        material={projective.material}
        frustumCulled={false}
        raycast={placeMode || ghost ? () => undefined : undefined}
        onClick={(e) => {
          e.stopPropagation()
          if (!ghost) onSelect()
        }}
        renderOrder={Math.max(0, stackIndex) + 1}
      />
    )
  }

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
      renderOrder={Math.max(0, stackIndex) + 1}
    >
      <meshStandardMaterial
        map={texture}
        // Avoid transparent=true at opacity 1 — SwiftShader then sorts poorly and
        // dense Decal tris on folded meshes read as floating "shreds".
        transparent={!!ghost}
        opacity={ghost ? 0.55 : 1}
        alphaTest={ghost ? 0 : 0.05}
        depthWrite
        depthTest
        roughness={0.4}
        metalness={0.05}
        emissive={selected ? '#c45c26' : '#000000'}
        emissiveIntensity={selected ? 0.15 : 0}
        polygonOffset
        polygonOffsetFactor={-80 - Math.max(0, stackIndex)}
        polygonOffsetUnits={-80 - Math.max(0, stackIndex)}
        side={THREE.DoubleSide}
      />
    </mesh>
  )
}
