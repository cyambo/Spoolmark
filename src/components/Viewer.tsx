import type { StickerBrush } from '../lib/stickerBrush'
import type { MixPrintSettings } from '../lib/mixLayers'
import { Component, Suspense, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Canvas } from '@react-three/fiber'
import { ContactShadows } from '@react-three/drei'
import * as THREE from 'three'
import { ModelRotator } from './ModelRotator'
import { ViewCube } from './ViewCube'
import { AxisGizmo } from './AxisGizmo'
import { EmptySceneLogo } from './EmptySceneLogo'
import { Chevron } from './sidebar/ui'
import { VIEW_CAMERA_POSITION } from '../lib/viewOrientation'
import { PAN_MOD } from '../lib/viewControls'
import { ModelMesh, type PlaceHit } from './ModelMesh'
import type { BedProps } from './PrinterBed'
import type { Filament, Sticker } from '../types'
import { fileToDisplayDir, type ModelKind } from '../lib/loadModelGeometry'
import { shortcut } from '../lib/shortcuts'
import type { ResolvedTheme } from '../hooks/useTheme'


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
  mixPrint = null,
  fullColor = false,
  onFullColorChange,
  viewResetToken,
  printView,
  onPlace,
  onSelectSticker,
  onDropSticker,
  onGeometry,
  onModelNotice,
  mergeOffer,
  restoredSession,
  theme = 'light',
  history,
  menu,
  modelScale = 1,
  bed = null,
}: {
  modelUrl: string | null
  modelKind: ModelKind | null
  baseColor: string
  stickers: Sticker[]
  selectedStickerId: string | null
  placeMode: boolean
  pendingImage: string | null
  repositioning: boolean
  /** Moving: the sticker's size factor from Alt+scroll. */
  moveScale?: number
  /** Alt + scroll while moving a sticker: resize it. */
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
  /** Alt + scroll while in sticker mode: resize the brush. */
  onBrushWheel?: (deltaY: number) => void
  filaments: Filament[]
  objectFilament: Filament | null
  /** Layer limit on mixes (Orca, Bambu); null = none. */
  mixPrint?: MixPrintSettings | null
  /** Show stickers in their own image colours instead of the filament preview. */
  fullColor?: boolean
  onFullColorChange?: (fullColor: boolean) => void
  viewResetToken: number
  /** Print orientation to show (file coordinates); each new token turns the view to it. */
  printView?: { up: [number, number, number]; token: number }
  onPlace: (hit: PlaceHit) => void
  onSelectSticker: (id: string) => void
  /** The selected sticker was dragged to a new spot on the model. */
  onDropSticker?: (id: string, hit: PlaceHit) => void
  /** The prepared model geometry (file coordinates), or null when none is loaded. */
  onGeometry: (geometry: THREE.BufferGeometry | null) => void
  onModelNotice?: (message: string) => void
  /** Light or dark app theme: sets the 3D background and empty-stage disc. */
  theme?: ResolvedTheme
  /** Undo / Redo for stickers, filaments and printer setup, shown at the top left of the view. */
  history?: { canUndo: boolean; canRedo: boolean; onUndo: () => void; onRedo: () => void }
  /** The File / Edit / View / Help menu pills, floating at the top left of the view. */
  menu?: ReactNode
  /** Model scale (1 = the file's size). */
  modelScale?: number
  /** The chosen printer's bed and build volume, drawn under the model; null = none. */
  bed?: Omit<BedProps, 'theme'> | null
}) {
  const modelGroup = useRef<THREE.Group>(null)
  // A sticker drag holds the pointer: the view must not turn with it.
  const stickerDrag = useRef(false)
  const kind = modelKind ?? 'stl'

  return (
    <div className="viewer">
      <ViewerErrorBoundary>
      <Canvas
        camera={{ position: [...VIEW_CAMERA_POSITION], fov: 35, near: 0.1, far: 5000 }}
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
                mixPrint={mixPrint}
                fullColor={fullColor}
                onPlace={onPlace}
                onSelectSticker={onSelectSticker}
                onDropSticker={onDropSticker}
                onStickerDrag={(dragging) => {
                  stickerDrag.current = dragging
                }}
                onGeometry={onGeometry}
                onModelNotice={onModelNotice}
                modelScale={modelScale}
                bed={bed ? { ...bed, theme } : null}
              />
            </Suspense>
          ) : (
            <EmptySceneLogo color={theme === 'dark' ? '#4a443c' : '#cdc6b8'} />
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
          dragClaim={stickerDrag}
          standUp={
            printView && printView.token
              ? { up: fileToDisplayDir(printView.up, kind), token: printView.token }
              : null
          }
        />
        {/* The bed is the floor when it is shown. */}
        {!(bed && modelUrl) && (
          <ContactShadows
            position={[0, -45, 0]}
            opacity={0.35}
            scale={180}
            blur={2.5}
            far={90}
          />
        )}
      </Canvas>
        <ViewCube group={modelGroup} />
        <AxisGizmo group={modelGroup} kind={kind} theme={theme} />
      </ViewerErrorBoundary>

      {!modelUrl && (
        <div className="viewer-empty">
          <p>Drop an STL, OBJ or 3MF to begin</p>
        </div>
      )}
      {placeMode && (
        <div className="viewer-banner">
          {repositioning
            ? 'Click the model to move the sticker · Alt+scroll to resize · Esc to cancel'
            : stampCount > 0
              ? `Sticker mode · ${stampCount} placed — click to stamp another · drag to turn · Alt+scroll to resize · Esc to finish`
              : 'Sticker mode — click to stamp, keep clicking for more · drag to turn · Alt+scroll to resize · Esc to finish'}
        </div>
      )}
      {!placeMode && mergeOffer && <MergeBanner offer={mergeOffer} />}
      {!placeMode && !mergeOffer && restoredSession && <RestoredBanner offer={restoredSession} />}
      <ViewControlsHint stickerMode={placeMode} />
      {(menu || history) && (
        <div className="viewer-top">
          {menu}
          {history && (
            <div className="viewer-toolbar" role="toolbar" aria-label="History">
              <button
                type="button"
                className="btn ghost"
                disabled={!history.canUndo}
                onClick={history.onUndo}
                title={`Undo (${shortcut('undo')}): stickers, filaments and printer`}
              >
                Undo
              </button>
              <button
                type="button"
                className="btn ghost"
                disabled={!history.canRedo}
                onClick={history.onRedo}
                title={`Redo (${shortcut('redo')})`}
              >
                Redo
              </button>
              {onFullColorChange && (
                <button
                  type="button"
                  className={`btn ghost${fullColor ? ' on' : ''}`}
                  aria-pressed={fullColor}
                  onClick={() => onFullColorChange(!fullColor)}
                  title={
                    fullColor
                      ? 'Showing the stickers in full color — click for the filament preview'
                      : 'Showing the filament preview — click for the stickers in full color'
                  }
                >
                  Full color
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** The mouse, scroll and numpad controls, at the bottom right of the view. */
const VIEW_CONTROLS: { keys: string; what: string }[] = [
  { keys: 'Drag / Middle-drag', what: 'Turn' },
  { keys: 'Drag the selected sticker', what: 'Move it' },
  { keys: 'Right-drag / Shift+Middle-drag', what: 'Pan' },
  { keys: 'Scroll / Ctrl+Middle-drag', what: 'Zoom' },
  { keys: `${PAN_MOD}+Scroll`, what: 'Pan left / right' },
  { keys: 'Shift+Scroll', what: 'Pan up / down' },
  { keys: `${PAN_MOD}+Alt+Scroll`, what: 'Turn left / right' },
  { keys: 'Shift+Alt+Scroll', what: 'Tilt up / down' },
  { keys: 'Alt+Scroll', what: 'Resize brush / sticker (Sticker mode)' },
  { keys: 'Numpad 1 / 3 / 7', what: `Front / right / top (${PAN_MOD}: opposite)` },
  { keys: 'Numpad 4 / 6 / 8 / 2', what: `Orbit 15° (${PAN_MOD}: pan)` },
  { keys: 'Numpad 9 / + / − / .', what: 'Flip side / zoom / frame' },
]

const HINT_KEY = 'spoolmark.viewControlsHidden'

function ViewControlsHint({ stickerMode }: { stickerMode: boolean }) {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HINT_KEY) === '1'
    } catch {
      return false
    }
  })
  const toggle = () => {
    setHidden((h) => {
      try {
        localStorage.setItem(HINT_KEY, h ? '0' : '1')
      } catch {
        /* ignore */
      }
      return !h
    })
  }
  return (
    <div className={`view-controls${hidden ? ' collapsed' : ''}`} aria-label="View controls">
      <button
        type="button"
        className="view-controls-toggle"
        onClick={toggle}
        aria-expanded={!hidden}
        title={hidden ? 'Show the view controls' : 'Collapse the view controls'}
      >
        <span>Controls</span>
        <Chevron open={!hidden} up />
      </button>
      {!hidden && (
        <dl>
          {VIEW_CONTROLS.map((c) => (
            <div
              key={c.keys}
              className={c.keys === 'Alt+Scroll' && !stickerMode ? 'dim' : undefined}
            >
              <dt>{c.keys}</dt>
              <dd>{c.what}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

export interface MergeOffer {
  count: number
  onAnswer: (merge: boolean, remember: boolean) => void
}

/** After a stamp run, in the banner's place: merge the copies into one group or keep them. */
export interface RestoredOffer {
  modelName: string | null
  stickers: number
  onDismiss: () => void
  onStartFresh: () => void
}

/** After reopening the last session: say what came back, or start fresh. Stays until answered. */
function RestoredBanner({ offer }: { offer: RestoredOffer }) {
  const stickers = `${offer.stickers} sticker${offer.stickers === 1 ? '' : 's'}`
  const what = offer.modelName ? (
    offer.stickers ? (
      <>
        <strong>{offer.modelName}</strong> with {stickers}
      </>
    ) : (
      <strong>{offer.modelName}</strong>
    )
  ) : (
    stickers
  )
  return (
    <div className="viewer-banner merge-banner" role="status" aria-live="polite">
      <span>Welcome back: reopened {what} from your last session.</span>
      <button type="button" className="btn primary" onClick={offer.onDismiss}>
        Got it
      </button>
      <button type="button" className="btn ghost" onClick={offer.onStartFresh}>
        Start fresh
      </button>
    </div>
  )
}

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
