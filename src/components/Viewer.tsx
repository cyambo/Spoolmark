import type { StickerBrush } from '../lib/stickerBrush'
import { Component, Suspense, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Canvas } from '@react-three/fiber'
import { ContactShadows } from '@react-three/drei'
import * as THREE from 'three'
import { ModelRotator } from './ModelRotator'
import { ViewCube } from './ViewCube'
import { VIEW_CAMERA_POSITION } from '../lib/viewOrientation'
import { ModelMesh, type PlaceHit } from './ModelMesh'
import type { Filament, Sticker } from '../types'
import type { ModelKind } from '../lib/loadModelGeometry'
import type { ResolvedTheme } from '../hooks/useTheme'

const MOD =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'

export function Viewer({
  modelUrl,
  modelKind,
  baseColor,
  stickers,
  selectedStickerId,
  placeMode,
  pendingImage,
  repositioning,
  moveScale,
  stampTemplate,
  stampCount = 0,
  brush,
  onBrushWheel,
  onMoveWheel,
  filaments,
  objectFilament,
  viewResetToken,
  onPlace,
  onSelectSticker,
  onGeometry,
  onModelNotice,
  mergeOffer,
  restoredSession,
  theme = 'light',
  history,
}: {
  modelUrl: string | null
  modelKind: ModelKind | null
  baseColor: string
  stickers: Sticker[]
  selectedStickerId: string | null
  placeMode: boolean
  pendingImage: string | null
  repositioning: boolean
  /** Moving: the sticker's size factor from ⌘/Ctrl/Alt+scroll. */
  moveScale?: number
  /** ⌘ / Ctrl / Alt + scroll while moving a sticker: resize it. */
  onMoveWheel?: (deltaY: number) => void
  /** A finished stamp run waiting on "Merge into one" / "Keep separate". */
  mergeOffer?: MergeOffer | null
  /** The last session was just reopened: say so, with a way to start fresh. */
  restoredSession?: RestoredOffer | null
  /** Stamp mode: the next click places a copy of this sticker. */
  stampTemplate?: Sticker | null
  /** Stickers placed so far in this run of sticker mode. */
  stampCount?: number
  /** Sticker mode's Size / Rotate. */
  brush?: StickerBrush
  /** ⌘ / Ctrl / Alt + scroll while in sticker mode: resize the brush. */
  onBrushWheel?: (deltaY: number) => void
  filaments: Filament[]
  objectFilament: Filament | null
  viewResetToken: number
  onPlace: (hit: PlaceHit) => void
  onSelectSticker: (id: string) => void
  /** The prepared model geometry (file coordinates), or null when none is loaded. */
  onGeometry: (geometry: THREE.BufferGeometry | null) => void
  onModelNotice?: (message: string) => void
  /** Light or dark app theme: sets the 3D background and empty-stage disc. */
  theme?: ResolvedTheme
  /** Undo / Redo for sticker changes, shown at the top left of the view. */
  history?: { canUndo: boolean; canRedo: boolean; onUndo: () => void; onRedo: () => void }
}) {
  const modelGroup = useRef<THREE.Group>(null)
  const kind = modelKind ?? 'stl'

  return (
    <div className="viewer">
      <ViewerErrorBoundary>
      <Canvas
        camera={{ position: [...VIEW_CAMERA_POSITION], fov: 35, near: 0.1, far: 2000 }}
        gl={{ antialias: true, preserveDrawingBuffer: true }}
        onPointerMissed={() => {
          document.body.style.cursor = 'default'
        }}
      >
        <color attach="background" args={[theme === 'dark' ? '#1b1916' : '#e8e2d6']} />
        <ambientLight intensity={0.55} />
        <directionalLight
          position={[60, 80, 40]}
          intensity={1.15}
          castShadow
          shadow-mapSize={[1024, 1024]}
        />
        <directionalLight position={[-40, 20, -30]} intensity={0.35} />
        {/* Local lights only — no runtime HDR download that can blank the app. */}
        <hemisphereLight args={['#fffaf0', '#8a8378', 0.6]} />

        <group ref={modelGroup}>
          {modelUrl ? (
            <Suspense fallback={null}>
              <ModelMesh
                url={modelUrl}
                kind={kind}
                color={baseColor}
                stickers={stickers}
                selectedStickerId={selectedStickerId}
                placeMode={placeMode}
                pendingImage={pendingImage}
                repositioning={repositioning}
                moveScale={moveScale}
                stampTemplate={stampTemplate}
                brush={brush}
                filaments={filaments}
                objectFilament={objectFilament}
                onPlace={onPlace}
                onSelectSticker={onSelectSticker}
                onGeometry={onGeometry}
                onModelNotice={onModelNotice}
              />
            </Suspense>
          ) : (
            <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
              <circleGeometry args={[40, 64]} />
              <meshStandardMaterial color={theme === 'dark' ? '#3a352f' : '#d5cfc3'} roughness={0.9} />
            </mesh>
          )}
        </group>

        {/* Stays on while placing: drag to turn the model between stamps. */}
        <ModelRotator
          group={modelGroup}
          enabled
          resetToken={viewResetToken}
          onModifierWheel={(deltaY) => {
            if (!placeMode) return false
            const onWheel = repositioning ? onMoveWheel : onBrushWheel
            if (!onWheel) return false
            onWheel(deltaY)
            return true
          }}
          modelKey={modelUrl}
        />
        <ContactShadows
          position={[0, -45, 0]}
          opacity={0.35}
          scale={180}
          blur={2.5}
          far={90}
        />
      </Canvas>
        <ViewCube group={modelGroup} />
      </ViewerErrorBoundary>

      {!modelUrl && (
        <div className="viewer-empty">
          <p>Drop an STL, OBJ or 3MF to begin</p>
        </div>
      )}
      {placeMode && (
        <div className="viewer-banner">
          {repositioning
            ? 'Click the model to move the sticker · ⌘/Ctrl/Alt+scroll to resize · Esc to cancel'
            : stampCount > 0
              ? `Sticker mode · ${stampCount} placed — click to stamp another · drag to turn · ⌘/Ctrl/Alt+scroll to resize · Esc to finish`
              : 'Sticker mode — click to stamp, keep clicking for more · drag to turn · ⌘/Ctrl/Alt+scroll to resize · Esc to finish'}
        </div>
      )}
      {!placeMode && mergeOffer && <MergeBanner offer={mergeOffer} />}
      {!placeMode && !mergeOffer && restoredSession && <RestoredBanner offer={restoredSession} />}
      {history && (
        <div className="viewer-toolbar" role="toolbar" aria-label="History">
          <button
            type="button"
            className="btn ghost"
            disabled={!history.canUndo}
            onClick={history.onUndo}
            title={`Undo sticker changes (${MOD}+Z)`}
          >
            Undo
          </button>
          <button
            type="button"
            className="btn ghost"
            disabled={!history.canRedo}
            onClick={history.onRedo}
            title={`Redo (${MOD}+Y)`}
          >
            Redo
          </button>
        </div>
      )}
    </div>
  )
}

export interface MergeOffer {
  count: number
  onAnswer: (merge: boolean, remember: boolean) => void
}

/** After a stamp run, in the banner's place: merge the copies into one group or keep them. */
function MergeBanner({ offer }: { offer: MergeOffer }) {
  const [remember, setRemember] = useState(false)
  return (
    <div className="viewer-banner merge-banner" role="group" aria-label="Group the stamped stickers">
      <span>
        {offer.count} stickers placed — merge them into one group?
      </span>
      <button
        type="button"
        className="btn primary"
        onClick={() => offer.onAnswer(true, remember)}
        title="Enter"
      >
        Merge into one
      </button>
      <button
        type="button"
        className="btn ghost"
        onClick={() => offer.onAnswer(false, remember)}
        title="Esc"
      >
        Keep separate
      </button>
      <label
        className="merge-remember"
        title="Stop asking. Ask each time, in Sticker mode's brush panel, turns the question back on."
      >
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        Do this every time
      </label>
    </div>
  )
}

export interface RestoredOffer {
  modelName: string | null
  stickers: number
  onDismiss: () => void
  onStartFresh: () => void
}

/** After reopening the last session: say what came back, or start fresh. Stays until answered. */
function RestoredBanner({ offer }: { offer: RestoredOffer }) {
  const stickers = `${offer.stickers} sticker${offer.stickers === 1 ? '' : 's'}`
  const what = offer.modelName
    ? offer.stickers
      ? <><strong>{offer.modelName}</strong> with {stickers}</>
      : <strong>{offer.modelName}</strong>
    : stickers
  return (
    <div className="viewer-banner merge-banner restored-banner" role="status" aria-live="polite">
      <span>Welcome back — reopened {what} from your last session.</span>
      <button type="button" className="btn primary" onClick={offer.onDismiss}>
        Got it
      </button>
      <button type="button" className="btn ghost" onClick={offer.onStartFresh}>
        Start fresh
      </button>
    </div>
  )
}

/** Keep the sidebar usable when WebGL or a 3D asset fails. */
class ViewerErrorBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null }

  static getDerivedStateFromError(err: unknown) {
    return { error: err instanceof Error ? err.message : String(err) }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="viewer-empty">
          <p>3D view failed: {this.state.error}</p>
        </div>
      )
    }
    return this.props.children
  }
}
