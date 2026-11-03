import { Suspense, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import { Canvas } from '@react-three/fiber'
import { ContactShadows } from '@react-three/drei'
import * as THREE from 'three'
import { ModelRotator } from './ModelRotator'
import { StlModel } from './StlModel'
import type { Filament, Sticker } from '../types'

export function Viewer({
  modelUrl,
  baseColor,
  stickers,
  selectedStickerId,
  placeMode,
  pendingImage,
  pendingSize,
  onPlace,
  onSelectSticker,
  filaments,
  geometryRef,
}: {
  modelUrl: string | null
  baseColor: string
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
  const modelGroup = useRef<THREE.Group>(null)
  const [resetToken, setResetToken] = useState(0)

  return (
    <div className="viewer">
      <Canvas
        camera={{ position: [70, 48, 110], fov: 40, near: 0.1, far: 2000 }}
        gl={{ antialias: true, preserveDrawingBuffer: true }}
        onCreated={({ camera }) => camera.lookAt(0, 0, 0)}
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
        <directionalLight position={[-40, 20, -30]} intensity={0.45} />

        <group ref={modelGroup}>
          {modelUrl ? (
            <Suspense fallback={null}>
              <StlModel
                url={modelUrl}
                color={baseColor}
                filaments={filaments}
                stickers={stickers}
                selectedStickerId={selectedStickerId}
                placeMode={placeMode}
                pendingImage={pendingImage}
                pendingSize={pendingSize}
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

        <ModelRotator group={modelGroup} enabled={!placeMode} resetToken={resetToken} />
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
        <div className="viewer-banner">Move over the model to preview the projection, then click</div>
      )}
      <div className="viewer-hud">
        <p>Drag to rotate · scroll to scale · camera stays put</p>
        <button type="button" className="btn ghost" onClick={() => setResetToken((n) => n + 1)}>
          Reset view
        </button>
      </div>
    </div>
  )
}
