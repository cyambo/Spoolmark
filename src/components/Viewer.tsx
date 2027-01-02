import type { StickerBrush } from '../lib/stickerBrush'
import type { SavedView } from '../lib/savedView'
import type { ModelDab } from '../types'
import type { LoopEdge } from '../lib/edgeLoop'
import type { ViewerPaintTool } from './ModelMesh'
import type { MixPrintSettings } from '../lib/mixLayers'
import { Component, Suspense, useRef, useState, useEffect, useEffectEvent } from 'react'
import type { ReactNode } from 'react'
import { Canvas } from '@react-three/fiber'
import { ContactShadows } from '@react-three/drei'
import * as THREE from 'three'
import { ModelRotator } from './ModelRotator'
import { ViewCube } from './ViewCube'
import { EmptySceneLogo } from './EmptySceneLogo'
import { Chevron } from './sidebar/ui'
import type { Vec3 } from '../lib/printOrientation'
import { VIEW_CAMERA_POSITION } from '../lib/viewOrientation'
import { PAN_MOD } from '../lib/viewControls'
import { shortcut } from '../lib/shortcuts'
import { ModelMesh, type PlaceHit } from './ModelMesh'
import type { AsPrinted } from '../lib/asPrinted'
import type { BedProps } from './PrinterBed'
import type { Filament, Sticker } from '../types'
import type { StickerHandleEdits } from './StickerHandles'
import { StickerHandlesLayer } from './StickerHandlesLayer'
import { fileToDisplayDir, modelDisplayTransform, type ModelKind } from '../lib/loadModelGeometry'
import type { ResolvedTheme } from '../hooks/useTheme'
import { VIEW_HINT_HIDDEN_KEY } from '../lib/layoutKeys'


/** A press that moves farther than this (px) is a drag, not a click. */
const CLICK_PX = 4

/** Up to this many of a model's points are enough to fit it in the view. */
const FIT_SAMPLES = 4000

function displayPoints(geometry: THREE.BufferGeometry, kind: ModelKind): THREE.Vector3[] {
  const at = geometry.getAttribute('position')
  const t = modelDisplayTransform(geometry, kind)
  const step = Math.max(1, Math.floor(at.count / FIT_SAMPLES))
  const axis = new THREE.Vector3(1, 0, 0)
  const points: THREE.Vector3[] = []
  for (let i = 0; i < at.count; i += step) {
    points.push(
      new THREE.Vector3()
        .fromBufferAttribute(at, i)
        .applyAxisAngle(axis, t.rotationX)
        .multiplyScalar(t.scale)
        .add(new THREE.Vector3(...t.position)),
    )
  }
  return points
}
/** Light from all round, and from the sky down. */
const AMBIENT = 1
const SKY = 0.9
/** How much of the sky's light a face turned to the main light gets (its height, 80 of √(60² + 80² + 40²), and the darker ground). */
const SKY_ON_KEY_FACE = 0.93

export function Viewer({
  modelUrl,
  modelKind,
  baseColor,
  stickers,
  selectedStickerIds,
  placeMode,
  pendingImage,
  repositioning,
  moveScale,
  autoAlign,
  measure = null,
  onMeasure,
  layerPreview = null,
  placeBase,
  stampCount = 0,
  brush,
  onBrushWheel,
  onMoveWheel,
  filaments,
  objectFilament,
  mixPrint = null,
  fullColor = false,
  asPrinted = null,
  viewResetToken,
  openView,
  onViewChange,
  printView,
  printSpin = 0,
  onPlace,
  onPickFace,
  notice,
  onDismissNotice,
  onSelectSticker,
  onDeselect,
  onDropSticker,
  onMoveSticker,
  paintTool = null,
  modelPaint,
  onPaint,
  onPickLoop,
  wireframe = false,
  onPaintWheel,
  onDemo,
  onGeometry,
  onModelNotice,
  mergeOffer,
  restoredSession,
  autosaveOff,
  theme = 'light',
  menu,
  viewBar,
  onReportBug,
  modelScale = 1,
  bed = null,
  handleEdits,
}: {
  modelUrl: string | null
  modelKind: ModelKind | null
  baseColor: string
  stickers: Sticker[]
  selectedStickerIds: string[]
  placeMode: boolean
  pendingImage: string | null
  repositioning: boolean
  /** Moving: the sticker's size factor from Alt+scroll. */
  moveScale?: number
  autoAlign?: boolean
  /** The measured points while measuring; null = off. */
  measure?: readonly Vec3[] | null
  onMeasure?: (at: Vec3) => void
  /** The layer preview: which layer it shows, and a way to change it. */
  layerPreview?: {
    up: Vec3
    height: number
    layer: number
    layers: number
    heightMm: number
    onLayer: (layer: number) => void
  } | null
  /** Alt + scroll while moving a sticker: resize it. */
  onMoveWheel?: (deltaY: number) => void
  /** A finished stamp run waiting on "Merge into one" / "Keep separate". */
  mergeOffer?: MergeOffer | null
  /** The last session was just reopened: say so, with a way to start fresh. */
  restoredSession?: RestoredOffer | null
  /** Set while another tab has the autosave and the warning is unanswered. */
  autosaveOff?: AutosaveOffWarning | null
  /** Stamp mode: the next click places a copy of this sticker. */
  placeBase?: Sticker | null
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
  /** Show stickers in their own image colors instead of the filament preview. */
  fullColor?: boolean
  /** Print preview: the stickers as this nozzle and layer height print them; null = off. */
  asPrinted?: AsPrinted | null
  viewResetToken: number
  /** A project's saved view, applied when its token changes. */
  openView?: { view: SavedView; token: number } | null
  onViewChange?: (view: SavedView | undefined) => void
  /** Print orientation to show (file coordinates); each new token turns the view to it. */
  printView?: { up: [number, number, number]; token: number }
  /** Rotation of the model on the bed (degrees). */
  printSpin?: number
  onPlace: (hit: PlaceHit) => void
  /** Set while picking the face that goes on the bed; gets its flat normal. */
  onPickFace?: (normal: [number, number, number]) => void
  /** Something to tell the person now; `id` restarts it when it repeats. */
  notice: { id: number; text: string } | null
  onDismissNotice: () => void
  onSelectSticker: (id: string, toggle: boolean) => void
  /** A click on empty space. */
  onDeselect: () => void
  /** The selected sticker was dragged to a new spot on the model. */
  onDropSticker?: (id: string, hit: PlaceHit) => void
  onMoveSticker?: (id: string) => void
  /** Set while painting the model or a sticker's area. */
  paintTool?: ViewerPaintTool | null
  /** Color painted on the model. */
  modelPaint?: ModelDab[]
  /** Alt + scroll while painting: the brush's size, or the fill's edge angle. */
  onPaintWheel?: (deltaY: number) => void
  onPaint?: (center: [number, number, number], strokeStart: boolean) => void
  onPickLoop?: (edge: LoopEdge | null) => void
  /** Wireframe view: the model as its edges. */
  wireframe?: boolean
  /** Open the demo: offered on the empty view. */
  onDemo?: () => void
  /** The prepared model geometry (file coordinates), or null when none is loaded. */
  onGeometry: (geometry: THREE.BufferGeometry | null) => void
  onModelNotice?: (message: string) => void
  /** Light or dark app theme: sets the 3D background and empty-stage disc. */
  theme?: ResolvedTheme
  /** The File / Edit / View / Help menu pills, floating at the top left of the view. */
  menu?: ReactNode
  /** Reset view and the view modes, left of Controls at the bottom right. */
  viewBar?: ReactNode
  /** The Report a bug button at the top right. */
  onReportBug: () => void
  /** Model scale (1 = the file's size). */
  modelScale?: number
  /** The chosen printer's bed and build volume, drawn under the model; null = none. */
  bed?: Omit<BedProps, 'theme'> | null
  /** What the selected sticker's scale and rotate handles do. */
  handleEdits?: StickerHandleEdits
}) {
  const modelGroup = useRef<THREE.Group>(null)
  // A sticker drag holds the pointer: the view must not turn with it.
  const stickerDrag = useRef(false)
  const pressedAt = useRef([0, 0])
  const kind = modelKind ?? 'stl'
  const handlesLayer = useRef<SVGSVGElement>(null)
  // The model's points as shown, for zooming it to fit.
  const [fit, setFit] = useState<{ url: string | null; points: THREE.Vector3[] } | null>(null)
  const takeGeometry = (geometry: THREE.BufferGeometry | null) => {
    setFit(geometry ? { url: modelUrl, points: displayPoints(geometry, kind) } : null)
    onGeometry(geometry)
  }

  return (
    <div className="viewer">
      <ViewerErrorBoundary>
      <Canvas
        // Drawn only when something changes (see ModelRotator): redrawing an
        // unchanged scene kept a processor busy all the time.
        frameloop="demand"
        camera={{ position: [...VIEW_CAMERA_POSITION], fov: 35, near: 0.1, far: 5000 }}
        // No film-like tone curve: it would darken and wash out filament colors.
        flat
        gl={{ antialias: true, preserveDrawingBuffer: true }}
        onPointerDown={(e) => {
          pressedAt.current = [e.clientX, e.clientY]
        }}
        onPointerMissed={(e) => {
          document.body.style.cursor = 'default'
          // A click on empty space deselects; the end of a drag that turned the model doesn't.
          const [x, y] = pressedAt.current
          if (e.button !== 0 || Math.hypot(e.clientX - x, e.clientY - y) > CLICK_PX) return
          // Nor does a Shift or Ctrl/⌘ click that just missed a sticker.
          if (e.shiftKey || e.ctrlKey || e.metaKey) return
          if (!placeMode && !onPickFace) onDeselect()
        }}
      >
        <color attach="background" args={[theme === 'dark' ? '#1b1916' : '#e8e2d6']} />
        {/* Colors are judged here, so a face turned to the main light shows its
            own color: the lights reaching it add up to π, which is a white
            surface at full white. Elsewhere it is shaded darker, never tinted. */}
        <ambientLight intensity={AMBIENT} />
        <directionalLight
          position={[60, 80, 40]}
          intensity={Math.PI - AMBIENT - SKY * SKY_ON_KEY_FACE}
          castShadow
          shadow-mapSize={[1024, 1024]}
        />
        <directionalLight position={[-40, 20, -30]} intensity={0.45} />
        {/* Local lights only — no runtime HDR download that can blank the app. */}
        <hemisphereLight args={['#ffffff', '#8a8a8a', SKY]} />

        <group ref={modelGroup}>
          {modelUrl ? (
            <Suspense fallback={null}>
              <ModelMesh
                url={modelUrl}
                kind={kind}
                color={baseColor}
                stickers={stickers}
                selectedStickerIds={selectedStickerIds}
                placeMode={placeMode}
                pendingImage={pendingImage}
                repositioning={repositioning}
                moveScale={moveScale}
                autoAlign={autoAlign}
                measure={measure}
                onMeasure={onMeasure}
                layerCut={layerPreview}
                placeBase={placeBase}
                brush={brush}
                filaments={filaments}
                objectFilament={objectFilament}
                mixPrint={mixPrint}
                fullColor={fullColor}
                asPrinted={asPrinted}
                onPlace={onPlace}
                onPickFace={onPickFace}
                onSelectSticker={onSelectSticker}
                onDropSticker={onDropSticker}
                onMoveSticker={onMoveSticker}
                onStickerDrag={(dragging) => {
                  stickerDrag.current = dragging
                }}
                paintTool={paintTool}
                modelPaint={modelPaint}
                onPaint={onPaint}
                onPickLoop={onPickLoop}
                wireframe={wireframe ? (theme === 'dark' ? '#d8d0c2' : '#3a352e') : null}
                onGeometry={takeGeometry}
                onModelNotice={onModelNotice}
                modelScale={modelScale}
                bed={bed ? { ...bed, theme } : null}
                handlesLayer={handlesLayer}
                handleEdits={handleEdits}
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
          openView={openView}
          onViewChange={onViewChange}
          onModifierWheel={(deltaY) => {
            if (paintTool && onPaintWheel) {
              onPaintWheel(deltaY)
              return true
            }
            if (!placeMode) return false
            const onWheel = repositioning ? onMoveWheel : onBrushWheel
            if (!onWheel) return false
            onWheel(deltaY)
            return true
          }}
          modelKey={modelUrl}
          fit={fit && fit.url === modelUrl ? fit.points : null}
          spin={{ up: fileToDisplayDir(printView?.up ?? [0, 0, 1], kind), deg: printSpin }}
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
        <StickerHandlesLayer ref={handlesLayer} />
        <ViewCube group={modelGroup} kind={kind} theme={theme} />
      </ViewerErrorBoundary>

      {!modelUrl && (
        <div className="viewer-empty">
          <p>Drop an STL, OBJ, 3MF, GLB or PLY to begin</p>
          {onDemo && (
            <button type="button" className="btn primary viewer-empty-demo" onClick={onDemo}>
              or see a demo
            </button>
          )}
        </div>
      )}
      {notice && <Notice key={notice.id} text={notice.text} onDismiss={onDismissNotice} />}
      {placeMode && (
        <div className="viewer-banner">
          {repositioning
            ? 'Click the model to move the sticker · arrow keys to nudge · Alt+scroll to resize · Esc to finish'
            : stampCount > 0
              ? `Sticker mode · ${stampCount} placed — click to stamp another · drag to turn · Alt+scroll to resize · Esc to finish`
              : 'Sticker mode — click to stamp, keep clicking for more · drag to turn · Alt+scroll to resize · Esc to finish'}
        </div>
      )}
      {asPrinted && !placeMode && !mergeOffer && !restoredSession && !autosaveOff && (
        <div className="viewer-banner">
          Print preview · {asPrinted.nozzleMm} mm nozzle, {asPrinted.layerHeightMm} mm layers · an estimate: no toolpaths, seams or infill
        </div>
      )}
      {!placeMode && mergeOffer && <MergeBanner offer={mergeOffer} />}
      {!placeMode && !mergeOffer && autosaveOff && <AutosaveOffBanner warning={autosaveOff} />}
      {!placeMode && !mergeOffer && !autosaveOff && restoredSession && <RestoredBanner offer={restoredSession} />}
      {measure && !placeMode && (
        <div className="viewer-banner">
          {measure.length === 1 ? 'Click the second point' : 'Click two points on the model to measure'} · Esc to finish
        </div>
      )}
      {layerPreview && (
        <label className="layer-slider">
          Layer {layerPreview.layer} of {layerPreview.layers} · {layerPreview.heightMm.toFixed(2)} mm
          <input
            type="range"
            aria-label="Layer"
            min={1}
            max={layerPreview.layers}
            value={layerPreview.layer}
            onChange={(e) => layerPreview.onLayer(Number(e.target.value))}
            // A focused slider would keep the keys (V closes the preview) to itself.
            onPointerUp={(e) => e.currentTarget.blur()}
          />
        </label>
      )}
      <div className="viewer-bottom">
        {viewBar}
        <ViewControlsHint stickerMode={placeMode} />
      </div>
      {menu && <div className="viewer-top">{menu}</div>}
      <button
        type="button"
        className="report-button"
        onClick={onReportBug}
        aria-label="Report a bug"
        title={`Report a bug (${shortcut('reportBug')})`}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M9 7.5V7a3 3 0 0 1 6 0v.5M7.5 10a2.5 2.5 0 0 1 2.5-2.5h4a2.5 2.5 0 0 1 2.5 2.5v4.5a4.5 4.5 0 0 1-9 0zM12 11v7.5M7.5 13H3.5M20.5 13h-4M8 9.5 5 7M16 9.5 19 7M8.5 17l-3 2.5M15.5 17l3 2.5" />
        </svg>
      </button>
    </div>
  )
}

/** The mouse, scroll and numpad controls, at the bottom right of the view. */
const VIEW_CONTROLS: { keys: string; what: string }[] = [
  { keys: 'Drag / Middle-drag', what: 'Turn' },
  { keys: 'Drag the selected sticker', what: 'Move it' },
  { keys: `Shift or ${PAN_MOD}+click`, what: 'Select several stickers' },
  { keys: 'Double-click a sticker', what: 'Move it with a click' },
  { keys: 'Drag a corner handle', what: 'Resize the selected sticker' },
  { keys: 'Drag the round knob', what: 'Rotate it (Shift: 15° steps)' },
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

const HINT_KEY = VIEW_HINT_HIDDEN_KEY

function ViewControlsHint({ stickerMode }: { stickerMode: boolean }) {
  const [hidden, setHidden] = useState(() => {
    try {
      // Collapsed until the user opens it, so it doesn't cover the model on a first visit.
      return localStorage.getItem(HINT_KEY) !== '0'
    } catch {
      return true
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

export interface AutosaveOffWarning {
  /** Null when there is nothing to save yet. */
  onSave: (() => void) | null
  onDismiss: () => void
}

/** In a second tab: say before any work is done that this tab doesn't autosave. */
function AutosaveOffBanner({ warning }: { warning: AutosaveOffWarning }) {
  return (
    <div className="viewer-banner merge-banner" role="alert">
      <span>
        <strong>Autosave is off in this tab</strong> because Spoolmark is open in another. Use Save project to keep
        your changes.
      </span>
      {warning.onSave && (
        <button type="button" className="btn primary" onClick={warning.onSave}>
          Save project
        </button>
      )}
      <button type="button" className="btn ghost" onClick={warning.onDismiss}>
        Got it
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
/** How long a notice stays up. */
const NOTICE_MS = 8000

/** A message over the bottom of the view that goes away by itself. */
function Notice({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  const done = useEffectEvent(onDismiss)
  useEffect(() => {
    const timer = window.setTimeout(() => done(), NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [])
  return (
    <div className="viewer-banner viewer-notice" role="alert">
      <span>{text}</span>
      <button type="button" className="btn ghost" aria-label="Dismiss" onClick={onDismiss}>
        ×
      </button>
    </div>
  )
}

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
