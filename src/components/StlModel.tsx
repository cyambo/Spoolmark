import { useEffect, useMemo, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import { useLoader } from '@react-three/fiber'
import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import type { Filament, Sticker } from '../types'
import { useBooleanedGeometry } from '../hooks/useBooleanedGeometry'
import { useStackPreview } from '../hooks/useStackPreview'
import {
  buildProjectedPatch,
  patchOffset,
  projectStickerField,
  stickerProjectionRes,
} from '../lib/stickerProjection'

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
    : e.face?.normal.clone().normalize() ?? new THREE.Vector3(0, 0, 1)
  return {
    position: [localPoint.x, localPoint.y, localPoint.z],
    normal: [localNormal.x, localNormal.y, localNormal.z],
  }
}

export function StlModel({
  url,
  color,
  filaments,
  stickers,
  selectedStickerId,
  placeMode,
  pendingImage,
  pendingSize,
  onPlace,
  onSelectSticker,
  geometryRef,
}: {
  url: string
  color: string
  filaments: Filament[]
  stickers: Sticker[]
  selectedStickerId: string | null
  placeMode: boolean
  pendingImage: string | null
  pendingSize: { width: number; height: number } | null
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
    const scale = 46 / maxDim
    g.scale(scale, scale, scale)
    g.computeBoundingBox()
    return g
  }, [geometry])

  const { geometry: displayGeom } = useBooleanedGeometry(prepared, stickers)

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
        geometry={displayGeom ?? prepared}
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
        <meshStandardMaterial color={color} roughness={0.52} metalness={0.04} />
      </mesh>
      <lineSegments>
        <edgesGeometry args={[displayGeom ?? prepared]} />
        <lineBasicMaterial color="#3a342c" transparent opacity={0.28} />
      </lineSegments>

      {stickers.map((sticker) => (
        <ProjectedSticker
          key={sticker.id}
          source={prepared}
          sticker={sticker}
          filaments={filaments}
          baseColor={color}
          selected={sticker.id === selectedStickerId}
          placeMode={placeMode}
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
            width: pendingSize?.width ?? 18,
            height: pendingSize?.height ?? 18,
            mode: 'color',
            raiseMm: 0.4,
            recessMm: 0.3,
            shellMm: 0.2,
            maxColors: 4,
            matchMode: 'nearest',
            layerHeightMm: 0.08,
            maxLayers: 8,
            lighting: 'front',
            wrapDeg: 80,
            projectRes: 20,
          }}
          filaments={filaments}
          baseColor={color}
          selected={false}
          placeMode
          ghost
          onSelect={() => undefined}
        />
      )}
    </group>
  )
}

function ProjectedSticker({
  source,
  sticker,
  filaments,
  baseColor,
  selected,
  placeMode,
  ghost,
  onSelect,
}: {
  source: THREE.BufferGeometry
  sticker: Sticker
  filaments: Filament[]
  baseColor: string
  selected: boolean
  placeMode: boolean
  ghost?: boolean
  onSelect: () => void
}) {
  const { previewUrl } = useStackPreview(ghost ? null : sticker, filaments, baseColor)

  const texture = useMemo(() => {
    const t = new THREE.TextureLoader().load(previewUrl ?? sticker.imageDataUrl)
    t.colorSpace = THREE.SRGBColorSpace
    t.flipY = false
    t.wrapS = THREE.ClampToEdgeWrapping
    t.wrapT = THREE.ClampToEdgeWrapping
    return t
  }, [sticker.imageDataUrl, previewUrl])

  useEffect(() => () => texture.dispose(), [texture])

  const patch = useMemo(() => {
    const { gridW, gridH } = stickerProjectionRes({
      ...sticker,
      projectRes: ghost ? Math.min(sticker.projectRes ?? 20, 16) : Math.max(sticker.projectRes ?? 20, 24),
    })
    const field = projectStickerField(source, sticker, gridW, gridH)
    return buildProjectedPatch(field, ghost ? 0.05 : patchOffset(sticker))
  }, [source, sticker, ghost])

  useEffect(() => () => patch?.dispose(), [patch])

  if (!patch) return null

  const solid = !ghost && (sticker.mode === 'raise' || sticker.mode === 'combined')

  return (
    <mesh
      geometry={patch}
      raycast={placeMode || ghost ? () => undefined : undefined}
      onClick={(e) => {
        e.stopPropagation()
        if (!ghost) onSelect()
      }}
    >
      <meshStandardMaterial
        map={texture}
        transparent={!solid}
        opacity={ghost ? 0.55 : 1}
        depthWrite={!ghost}
        roughness={0.4}
        metalness={0.05}
        emissive={selected ? '#c45c26' : '#000000'}
        emissiveIntensity={selected ? 0.18 : 0}
        polygonOffset={!solid}
        polygonOffsetFactor={-2}
        polygonOffsetUnits={-2}
        side={THREE.FrontSide}
      />
    </mesh>
  )
}
