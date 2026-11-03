import { useEffect, useMemo, useRef } from 'react'
import type { MutableRefObject } from 'react'
import { useLoader } from '@react-three/fiber'
import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import type { AppColorMode, Filament, Sticker } from '../types'
import { stickerCenterOffset, stickerQuaternion } from '../lib/stickerFrame'
import { usePosterizedImage } from '../hooks/usePosterizedImage'

export function StlModel({
  url,
  color,
  stickers,
  selectedStickerId,
  placeMode,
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
        <meshStandardMaterial color={color} roughness={0.45} metalness={0.08} />
      </mesh>

      {stickers.map((sticker) => (
        <StickerMesh
          key={sticker.id}
          sticker={sticker}
          selected={sticker.id === selectedStickerId}
          colorMode={colorMode}
          filaments={filaments}
          objectFilament={objectFilament}
          onSelect={() => onSelectSticker(sticker.id)}
        />
      ))}
    </group>
  )
}

function StickerMesh({
  sticker,
  selected,
  colorMode,
  filaments,
  objectFilament,
  onSelect,
}: {
  sticker: Sticker
  selected: boolean
  colorMode: AppColorMode
  filaments: Filament[]
  objectFilament: Filament | null
  onSelect: () => void
}) {
  const displayUrl = usePosterizedImage(
    sticker.imageDataUrl,
    filaments,
    sticker.maxColors,
    colorMode === 'filament',
    objectFilament,
    sticker.shellMm,
  )

  const texture = useMemo(() => {
    const t = new THREE.TextureLoader().load(displayUrl)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [displayUrl])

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
