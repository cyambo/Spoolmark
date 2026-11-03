import { useEffect, useMemo, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import { useLoader } from '@react-three/fiber'
import { Decal } from '@react-three/drei'
import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import type { AppColorMode, Filament, Sticker } from '../types'
import { usePosterizedImage } from '../hooks/usePosterizedImage'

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

/** Match drei Decal's normal-facing projector convention, then spin around the surface normal. */
function decalRotation(
  normal: [number, number, number],
  spin: number,
): [number, number, number] {
  const o = new THREE.Object3D()
  const n = new THREE.Vector3(...normal).normalize()
  o.lookAt(n)
  o.rotateZ(Math.PI)
  o.rotateY(Math.PI)
  o.rotateZ(spin)
  return [o.rotation.x, o.rotation.y, o.rotation.z]
}

function projectorDepth(sticker: Pick<Sticker, 'width' | 'height' | 'raiseMm' | 'shellMm' | 'mode'>) {
  const shell = sticker.mode === 'raise' ? sticker.raiseMm : sticker.shellMm
  // Keep the projector shallow so thin walls / windows don't pick up the far side.
  // (Stock DecalGeometry has no maxAngle filter.)
  return Math.max(0.9, shell * 2 + 0.55)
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

      {stickers.map((sticker) => (
        <StickerDecal
          key={sticker.id}
          sticker={sticker}
          selected={sticker.id === selectedStickerId}
          placeMode={placeMode}
          colorMode={colorMode}
          filaments={filaments}
          objectFilament={objectFilament}
          onSelect={() => onSelectSticker(sticker.id)}
        />
      ))}

      {placeMode && pendingImage && hoverHit && (
        <StickerDecal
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
            shellMm: 0.2,
            maxColors: 8,
          }}
          selected={false}
          placeMode
          ghost
          colorMode={colorMode}
          filaments={filaments}
          objectFilament={objectFilament}
          onSelect={() => undefined}
        />
      )}
    </mesh>
  )
}

function StickerDecal({
  sticker,
  selected,
  placeMode,
  ghost,
  colorMode,
  filaments,
  objectFilament,
  onSelect,
}: {
  sticker: Sticker
  selected: boolean
  placeMode: boolean
  ghost?: boolean
  colorMode: AppColorMode
  filaments: Filament[]
  objectFilament: Filament | null
  onSelect: () => void
}) {
  const displayUrl = usePosterizedImage(
    sticker.imageDataUrl,
    filaments,
    sticker.maxColors,
    colorMode === 'filament' && !ghost,
    objectFilament,
    sticker.shellMm,
  )

  const texture = useMemo(() => {
    const t = new THREE.TextureLoader().load(displayUrl)
    t.colorSpace = THREE.SRGBColorSpace
    // DecalGeometry UVs match typical image top-left; keep TextureLoader default flip.
    t.flipY = true
    t.wrapS = THREE.ClampToEdgeWrapping
    t.wrapT = THREE.ClampToEdgeWrapping
    return t
  }, [displayUrl])

  useEffect(() => () => texture.dispose(), [texture])

  const rotation = useMemo(
    () => decalRotation(sticker.normal, sticker.rotation),
    [sticker.normal, sticker.rotation],
  )

  const scale: [number, number, number] = [
    sticker.width,
    sticker.height,
    projectorDepth(sticker),
  ]

  return (
    <Decal
      position={sticker.position}
      rotation={rotation}
      scale={scale}
      polygonOffsetFactor={-4}
      depthTest
      raycast={placeMode || ghost ? () => undefined : undefined}
      onClick={(e) => {
        e.stopPropagation()
        if (!ghost) onSelect()
      }}
    >
      <meshStandardMaterial
        map={texture}
        transparent
        opacity={ghost ? 0.55 : 1}
        depthWrite={!ghost}
        roughness={0.4}
        metalness={0.05}
        emissive={selected ? '#c45c26' : '#000000'}
        emissiveIntensity={selected ? 0.15 : 0}
        polygonOffset
        polygonOffsetFactor={-4}
        polygonOffsetUnits={-4}
      />
    </Decal>
  )
}
