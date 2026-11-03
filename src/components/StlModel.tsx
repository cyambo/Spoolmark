import { useEffect, useMemo, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import { useLoader } from '@react-three/fiber'
import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import type { Filament, Sticker } from '../types'
import { stickerCenterOffset, stickerQuaternion } from '../lib/stickerFrame'
import { renderStackPreview, stickerStackOptions, stickerUsesStack } from '../lib/tdStack'

export function StlModel({
  url,
  color,
  filaments,
  stickers,
  selectedStickerId,
  placeMode,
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
  onPlace: (hit: {
    position: [number, number, number]
    normal: [number, number, number]
  }) => void
  onSelectSticker: (id: string) => void
  geometryRef: MutableRefObject<THREE.BufferGeometry | null>
}) {
  const geometry = useLoader(STLLoader, url)
  const meshRef = useRef<THREE.Mesh>(null)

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

  useEffect(() => {
    geometryRef.current = prepared
    return () => {
      if (geometryRef.current === prepared) geometryRef.current = null
    }
  }, [prepared, geometryRef])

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
          const localPoint = e.object.worldToLocal(e.point.clone())
          // face.normal is already in mesh/geometry local space
          const localNormal = e.face.normal.clone().normalize()
          onPlace({
            position: [localPoint.x, localPoint.y, localPoint.z],
            normal: [localNormal.x, localNormal.y, localNormal.z],
          })
        }}
        onPointerOver={() => {
          document.body.style.cursor = placeMode ? 'crosshair' : 'grab'
        }}
        onPointerOut={() => {
          document.body.style.cursor = 'default'
        }}
      >
        <meshStandardMaterial color={color} roughness={0.52} metalness={0.04} />
      </mesh>
      <lineSegments>
        <edgesGeometry args={[prepared]} />
        <lineBasicMaterial color="#3a342c" transparent opacity={0.28} />
      </lineSegments>

      {stickers.map((sticker) => (
        <StickerMesh
          key={sticker.id}
          sticker={sticker}
          filaments={filaments}
          baseColor={color}
          selected={sticker.id === selectedStickerId}
          placeMode={placeMode}
          onSelect={() => onSelectSticker(sticker.id)}
        />
      ))}
    </group>
  )
}

function StickerMesh({
  sticker,
  filaments,
  baseColor,
  selected,
  placeMode,
  onSelect,
}: {
  sticker: Sticker
  filaments: Filament[]
  baseColor: string
  selected: boolean
  placeMode: boolean
  onSelect: () => void
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!stickerUsesStack(sticker) || filaments.length === 0) {
      setPreviewUrl(null)
      return
    }
    let cancelled = false
    renderStackPreview(
      sticker.imageDataUrl,
      filaments,
      baseColor,
      stickerStackOptions(sticker),
      36,
      36,
    )
      .then((url) => {
        if (!cancelled) setPreviewUrl(url)
      })
      .catch(() => {
        if (!cancelled) setPreviewUrl(null)
      })
    return () => {
      cancelled = true
    }
  }, [
    sticker.imageDataUrl,
    sticker.matchMode,
    sticker.layerHeightMm,
    sticker.maxLayers,
    sticker.lighting,
    sticker.mode,
    filaments,
    baseColor,
  ])

  const texture = useMemo(() => {
    const t = new THREE.TextureLoader().load(previewUrl ?? sticker.imageDataUrl)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [sticker.imageDataUrl, previewUrl])

  useEffect(() => () => texture.dispose(), [texture])

  const q = stickerQuaternion(sticker.normal, sticker.rotation)
  const offset = stickerCenterOffset(
    sticker.mode,
    sticker.raiseMm,
    sticker.recessMm,
    sticker.shellMm,
  )
  const depth =
    sticker.mode === 'raise'
      ? sticker.raiseMm
      : sticker.mode === 'recess'
        ? sticker.recessMm
        : sticker.mode === 'combined'
          ? sticker.raiseMm + sticker.recessMm
          : sticker.shellMm

  const pos = new THREE.Vector3(...sticker.position).add(
    new THREE.Vector3(...sticker.normal).normalize().multiplyScalar(offset),
  )

  return (
    <mesh
      position={pos}
      quaternion={q}
      raycast={placeMode ? () => undefined : undefined}
      onClick={(e) => {
        e.stopPropagation()
        onSelect()
      }}
    >
      <boxGeometry args={[sticker.width, sticker.height, Math.max(0.05, depth)]} />
      <meshStandardMaterial
        map={texture}
        transparent
        roughness={0.4}
        metalness={0.05}
        emissive={selected ? '#c45c26' : '#000000'}
        emissiveIntensity={selected ? 0.15 : 0}
        polygonOffset
        polygonOffsetFactor={-1}
      />
    </mesh>
  )
}
