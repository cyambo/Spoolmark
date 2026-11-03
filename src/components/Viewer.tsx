import { Suspense, useRef } from 'react'
import type { MutableRefObject } from 'react'
import { Canvas } from '@react-three/fiber'
import { ContactShadows, Environment } from '@react-three/drei'
import * as THREE from 'three'
import { ModelRotator } from './ModelRotator'
import { StlModel } from './StlModel'
import type { AppColorMode, Filament, Sticker } from '../types'

export function Viewer({
  modelUrl,
  baseColor,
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
  modelUrl: string | null
  baseColor: string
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
  const modelGroup = useRef<THREE.Group>(null)

  return (
    <div className="viewer">
      <Canvas
        camera={{ position: [0, 40, 140], fov: 35, near: 0.1, far: 2000 }}
        gl={{ antialias: true, preserveDrawingBuffer: true }}
        onPointerMissed={() => {
          document.body.style.cursor = 'default'
        }}
      >
        <color attach="background" args={['#e8e2d6']} />
        <ambientLight intensity={0.55} />
        <directionalLight
          position={[60, 80, 40]}
          intensity={1.15}
          castShadow
          shadow-mapSize={[1024, 1024]}
        />
        <directionalLight position={[-40, 20, -30]} intensity={0.35} />
        <Environment preset="warehouse" environmentIntensity={0.35} />

        <group ref={modelGroup}>
          {modelUrl ? (
            <Suspense fallback={null}>
              <StlModel
                url={modelUrl}
                color={baseColor}
                stickers={stickers}
                selectedStickerId={selectedStickerId}
                placeMode={placeMode}
                pendingImage={pendingImage}
                colorMode={colorMode}
                filaments={filaments}
                objectFilament={objectFilament}
                onPlace={onPlace}
                onSelectSticker={onSelectSticker}
                geometryRef={geometryRef}
              />
            </Suspense>
          ) : (
            <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
              <circleGeometry args={[40, 64]} />
              <meshStandardMaterial color="#d5cfc3" roughness={0.9} />
            </mesh>
          )}
        </group>

        <ModelRotator group={modelGroup} enabled={!placeMode} />
        <ContactShadows
          position={[0, -45, 0]}
          opacity={0.35}
          scale={180}
          blur={2.5}
          far={90}
        />
      </Canvas>

      {!modelUrl && (
        <div className="viewer-empty">
          <p>Drop an STL to begin</p>
        </div>
      )}
      {placeMode && (
        <div className="viewer-banner">Click the model to place your sticker</div>
      )}
    </div>
  )
}
