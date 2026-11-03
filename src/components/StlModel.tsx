import { useEffect, useMemo, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import { useLoader } from '@react-three/fiber'
import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import type { AppColorMode, Filament, Sticker } from '../types'
import { stickerCenterOffset, stickerDepthMm, stickerQuaternion } from '../lib/stickerFrame'
import { extrudeAlphaSilhouette } from '../lib/stickerSilhouette'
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

  const usesSilhouette = sticker.mode === 'raise' || sticker.mode === 'recess'
  const q = stickerQuaternion(sticker.normal, sticker.rotation)
  const offset = stickerCenterOffset(
    sticker.mode,
    sticker.raiseMm,
    sticker.recessMm,
    sticker.shellMm,
  )
  const depth = stickerDepthMm(
    sticker.mode,
    sticker.raiseMm,
    sticker.recessMm,
    sticker.shellMm,
  )

  const [silhouette, setSilhouette] = useState<THREE.BufferGeometry | null>(null)

  useEffect(() => {
    if (!usesSilhouette) return
    let cancelled = false
    let built: THREE.BufferGeometry | null = null
    void extrudeAlphaSilhouette(
      sticker.imageDataUrl,
      sticker.width,
      sticker.height,
      depth,
      offset,
    ).then((geo) => {
      if (cancelled) {
        geo?.dispose()
        return
      }
      built = geo
      setSilhouette(geo)
    })
    return () => {
      cancelled = true
      built?.dispose()
      setSilhouette(null)
    }
  }, [
    usesSilhouette,
    sticker.imageDataUrl,
    sticker.width,
    sticker.height,
    depth,
    offset,
  ])

  const activeSilhouette = usesSilhouette ? silhouette : null

  // Silhouette geometry already includes the normal offset (like export).
  // Textured color cards keep the centered-box + offset position.
  const pos = usesSilhouette
    ? new THREE.Vector3(...sticker.position)
    : new THREE.Vector3(...sticker.position).add(
        new THREE.Vector3(...sticker.normal).normalize().multiplyScalar(offset),
      )

  const showSilhouette = Boolean(activeSilhouette)

  return (
    <mesh
      position={pos}
      quaternion={q}
      geometry={showSilhouette ? activeSilhouette! : undefined}
      onClick={(e) => {
        e.stopPropagation()
        onSelect()
      }}
    >
      {!showSilhouette && (
        <boxGeometry args={[sticker.width, sticker.height, Math.max(0.05, depth)]} />
      )}
      <meshStandardMaterial
        map={showSilhouette ? undefined : texture}
        color={showSilhouette ? '#c8c2ba' : '#ffffff'}
        transparent={!showSilhouette}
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
