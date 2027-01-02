import type { ThreeEvent } from '@react-three/fiber'
import type { ModelDab } from '../types'
import { areaKey } from '../lib/paintArea'
import { findLoop, nearestEdge, outlinePositions, sideOfLoop, type LoopEdge } from '../lib/edgeLoop'
import { filledPositions, fillFromFace } from '../lib/surfaceFill'
import { ensureBoundsTree } from '../lib/stickerProjection'
import { normalRadiusMm, placementNormal } from '../lib/placementNormal'
import { livePaint, paintedGeometry, paintMesh } from '../lib/modelPaint'
import { DEFAULT_BRUSH, movedSticker, stampPlacement, type StickerBrush } from '../lib/stickerBrush'
import { mixPrintKey, printOnPlate, type MixPrintSettings } from '../lib/mixLayers'
import { useDeferredValue, useEffect, useEffectEvent, useMemo, useRef, useState, type RefObject } from 'react'
import * as THREE from 'three'
import type { Vec3 } from '../lib/printOrientation'
import { LayerClip, MeasureMarks } from './ViewTools'
import { Line } from '@react-three/drei'
import { invalidate } from '@react-three/fiber'
import type { Filament, Sticker } from '../types'
import {
  cachedStickerLayer,
  filamentRequestKey,
  stackRequestKey,
  useAdjustedImageUrl,
  usePosterizedImage,
} from '../hooks/usePosterizedImage'
import {
  modelUpAxis,
  stickerMatchThicknessMm,
} from '../lib/stickerFrame'
import { loadImage } from '../lib/color'
import { afterInputSettles } from '../lib/inputSettle'
import { buildProjectedPreviewParts } from '../lib/projectedStickers'
import { asPrintedKey, asPrintedLayer, asPrintedSticker, type AsPrinted } from '../lib/asPrinted'
import type { CellSplits } from '../lib/cellSplits'
import {
  layerSplits,
  resolveStandardStack,
  STACK_GAP_MM,
  type ResolvedStackLayer,
} from '../lib/stickerStack'
import {
  defaultStickerSize,
  loadModelGeometry,
  modelDisplayTransform,
  prepareModelGeometry,
  type ModelKind,
} from '../lib/loadModelGeometry'
import { describe3mfImport } from '../lib/load3mf'
import { describeMeshRepair } from '../lib/meshRepair'
import { scaleGeometry } from '../lib/modelScale'
import { PrinterBed, type BedProps } from './PrinterBed'
import { StickerHandles, type StickerHandleEdits } from './StickerHandles'
import { PRINT_ALPHA_MIN } from '../lib/limits'

export type PlaceHit = {
  position: [number, number, number]
  normal: [number, number, number]
  /** The model's up axis (file coordinates) — new stickers stand upright on it. */
  up?: [number, number, number]
  /** Default sticker edge (mm) for this model. */
  size?: number
  /** Pending image width / height, so new stickers keep the image's shape. */
  aspect?: number
}

/** width / height of an image, or null until it has loaded. */
function useImageAspect(url: string | null): number | null {
  const [state, setState] = useState<{ url: string; aspect: number } | null>(null)
  useEffect(() => {
    if (!url) return
    let cancelled = false
    loadImage(url)
      .then((img) => {
        const w = img.naturalWidth || img.width
        const h = img.naturalHeight || img.height
        if (!cancelled && w > 0 && h > 0) setState({ url, aspect: w / h })
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [url])
  return url && state?.url === url ? state.aspect : null
}

function localHit(e: {
  object: THREE.Object3D
  point: THREE.Vector3
  face?: THREE.Face | null
  normal?: THREE.Vector3
}): PlaceHit {
  const localPoint = e.object.worldToLocal(e.point.clone())
  // three.js reports intersection normals in the mesh's own (local) space
  // already — transforming them again rotated the projector whenever the
  // model was rotated or shown Z-up.
  const localNormal = (e.normal ?? e.face?.normal ?? new THREE.Vector3(0, 0, 1))
    .clone()
    .normalize()
  return {
    position: [localPoint.x, localPoint.y, localPoint.z],
    normal: [localNormal.x, localNormal.y, localNormal.z],
  }
}

/** `hit` facing as the surface under a sticker `sizeMm` across does, not as one facet. */
function facingSurface(geometry: THREE.BufferGeometry, hit: PlaceHit, sizeMm: number): PlaceHit {
  const normal = placementNormal(
    ensureBoundsTree(geometry),
    new THREE.Vector3(...hit.position),
    new THREE.Vector3(...hit.normal),
    normalRadiusMm(sizeMm),
  )
  return { ...hit, normal: [normal.x, normal.y, normal.z] }
}

/** Pointer travel (px) past which a press is a drag, not a placement click. */
const DRAG_PX = 5
/** How near (px) the pointer must be to an edge for a double-click to pick it. */
const EDGE_SNAP_PX = 6
/** A click that near an edge waits this long, in case it starts a double-click. */
const DOUBLE_CLICK_MS = 350

export interface ViewerPaintTool {
  target: 'area' | 'model'
  mode: 'brush' | 'fill'
  radiusMm: number
  fillDeg: number
  erase: boolean
  wireframe: boolean
  loopEdge?: LoopEdge
  filamentId?: string
}

/** The edge a click means, if the pointer is on one; the side is the face it is over. */
function edgeUnderPointer(geometry: THREE.BufferGeometry, e: ThreeEvent<MouseEvent>): LoopEdge | null {
  if (e.faceIndex === undefined || e.faceIndex === null) return null
  const hit = nearestEdge(ensureBoundsTree(geometry), e.faceIndex, e.object.worldToLocal(e.point.clone()))
  if (!hit) return null
  const camera = e.camera as THREE.PerspectiveCamera
  const height = (e.nativeEvent.target as HTMLElement).clientHeight
  const worldPerPx = (2 * e.distance * Math.tan((camera.fov * Math.PI) / 360)) / camera.zoom / height
  const px = (hit.distance * e.object.getWorldScale(new THREE.Vector3()).x) / worldPerPx
  return px <= EDGE_SNAP_PX ? hit.edge : null
}

function edgeColorOn(color: string): string {
  const c = new THREE.Color(color)
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.18 ? '#222222' : '#dddddd'
}

export function ModelMesh({
  url,
  kind,
  color,
  stickers,
  selectedStickerIds,
  placeMode,
  pendingImage,
  repositioning,
  moveScale = 1,
  autoAlign = true,
  measure = null,
  onMeasure,
  layerCut = null,
  placeBase,
  brush,
  filaments,
  objectFilament,
  mixPrint = null,
  fullColor = false,
  asPrinted = null,
  onPlace,
  onPickFace,
  onSelectSticker,
  onDropSticker,
  onMoveSticker,
  onStickerDrag,
  paintTool = null,
  modelPaint,
  onPaint,
  onPickLoop,
  wireframe = null,
  onGeometry,
  onModelNotice,
  modelScale = 1,
  bed,
  handlesLayer,
  handleEdits,
}: {
  url: string
  kind: ModelKind
  color: string
  stickers: Sticker[]
  /** Selected stickers, the one the sidebar shows last. */
  selectedStickerIds: string[]
  placeMode: boolean
  pendingImage: string | null
  /** Placement is moving the selected sticker rather than adding a new one. */
  repositioning?: boolean
  /** Moving: the sticker's size factor from Alt+scroll. */
  moveScale?: number
  /** False: a moved sticker only turns as the surface does. */
  autoAlign?: boolean
  /** Measuring: clicks on the model give points, in file coordinates. */
  measure?: readonly Vec3[] | null
  onMeasure?: (at: Vec3) => void
  /** Layer preview: nothing above this height (mm along `up`) is drawn. */
  layerCut?: { up: Vec3; height: number } | null
  /** What the next click places (a width of 0: the image's own proportions); null = nothing new. */
  placeBase?: Sticker | null
  /** Sticker mode's Size / Rotate. */
  brush?: StickerBrush
  filaments: Filament[]
  objectFilament: Filament | null
  /** Layer limit on mixes (Orca, Bambu); null = none. */
  mixPrint?: MixPrintSettings | null
  /** Show each sticker's own image instead of the filament preview. */
  fullColor?: boolean
  /** Print preview: draw the stickers as this nozzle and layer height print them; null = as designed. */
  asPrinted?: AsPrinted | null
  onPlace: (hit: PlaceHit) => void
  /** Set while picking the face that goes on the bed; gets its flat normal. */
  onPickFace?: (normal: [number, number, number]) => void
  /** `toggle`: Shift or Ctrl/⌘ was held, so add or remove it from the selection. */
  onSelectSticker: (id: string, toggle: boolean) => void
  /** The selected sticker was dragged across the model and dropped here. */
  onDropSticker?: (id: string, hit: PlaceHit) => void
  /** A sticker was double-clicked: start moving it, as Move does. */
  onMoveSticker?: (id: string) => void
  /**
   * A sticker drag takes (true) or lets go of (false) the pointer, so the
   * view doesn't also turn with it.
   */
  onStickerDrag?: (dragging: boolean) => void
  /** Set while painting the model or a sticker's area. */
  paintTool?: ViewerPaintTool | null
  /** Color painted on the model. */
  modelPaint?: ModelDab[]
  /** One dab of the brush, or one fill; `strokeStart` on the press. */
  onPaint?: (center: [number, number, number], strokeStart: boolean) => void
  /** A double-clicked edge's loop, or null when it closes nothing off. */
  onPickLoop?: (edge: LoopEdge | null) => void
  /** Wireframe view: the line color; the model is drawn as its edges alone. Null = off. */
  wireframe?: string | null
  onGeometry: (geometry: THREE.BufferGeometry | null) => void
  /** Status-bar message about the model itself (load-time repair). */
  onModelNotice?: (message: string) => void
  /** Model scale (1 = the file's size). */
  modelScale?: number
  /** The chosen printer's bed and build volume to draw under the model; null = none. */
  bed?: BedProps | null
  /** The drawing over the view that the scale and rotate handles go in. */
  handlesLayer?: RefObject<SVGSVGElement | null>
  /** What dragging a handle does; none = no handles. */
  handleEdits?: StickerHandleEdits
}) {
  const [rawGeometry, setRawGeometry] = useState<THREE.BufferGeometry | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const meshRef = useRef<THREE.Mesh>(null)
  const [hover, setHover] = useState<PlaceHit | null>(null)
  const hoverRef = useRef<PlaceHit | null>(null)
  useEffect(() => {
    hoverRef.current = hover
  }, [hover])
  // Dragging the selected sticker: the id once the press has moved past a
  // click, so the ghost follows the cursor; the drop moves it there.
  const [draggingId, setDraggingId] = useState<string | null>(null)

  // Status-bar notes about the model: load failures and what the load-time
  // repair did. useEffectEvent reads the latest onModelNotice without
  // re-running effects when the parent passes a new callback.
  const notifyModel = useEffectEvent((message: string) => onModelNotice?.(message))

  useEffect(() => {
    let cancelled = false
    let loaded: THREE.BufferGeometry | null = null
    void (async () => {
      try {
        const geo = await loadModelGeometry(url, kind)
        if (cancelled) {
          geo.dispose()
          return
        }
        loaded = geo
        setRawGeometry(geo)
        setLoadError(null)
      } catch (err) {
        if (!cancelled) {
          const message = err instanceof Error ? err.message : String(err)
          setRawGeometry(null)
          setLoadError(message)
          // Say so: otherwise the status still reads "Loaded …" over an empty view.
          notifyModel(`Could not read this model: ${message || 'unknown error'}`)
        }
      }
    })()
    return () => {
      cancelled = true
      loaded?.dispose()
    }
  }, [url, kind])

  const preparedModel = useMemo(
    () => (rawGeometry ? prepareModelGeometry(rawGeometry) : null),
    [rawGeometry],
  )
  const filePrepared = preparedModel?.geometry ?? null
  // Model scale: everything below (view, stickers, checks, export) works on the scaled copy.
  const prepared = useMemo(
    () => (filePrepared ? scaleGeometry(filePrepared, modelScale) : null),
    [filePrepared, modelScale],
  )

  useEffect(() => {
    if (!preparedModel || !rawGeometry) return
    const notes: string[] = []
    const threeMf = rawGeometry.userData.threeMf
      ? describe3mfImport(rawGeometry.userData.threeMf)
      : null
    if (threeMf) notes.push(threeMf)
    const repair = describeMeshRepair(preparedModel.repair)
    if (repair) notes.push(repair)
    if (notes.length) notifyModel(notes.join(' · '))
  }, [preparedModel, rawGeometry])

  const display = useMemo(
    () => (prepared ? modelDisplayTransform(prepared, kind) : null),
    [prepared, kind],
  )
  const placeSize = useMemo(() => defaultStickerSize(prepared), [prepared])
  // Splitting and coloring a big mesh takes a moment: a stroke isn't held up by it.
  const dabs = useDeferredValue(modelPaint)
  const paintedMesh = useMemo(() => {
    const live = prepared ? livePaint(dabs, filaments) : []
    return live.length ? paintMesh(prepared!, live) : null
  }, [prepared, dabs, filaments])
  const painted = useMemo(() => {
    if (!paintedMesh) return null
    const colors = new Map(filaments.map((f) => [f.id, f.color]))
    return paintedGeometry(paintedMesh, (id) => (id && colors.get(id)) || color)
  }, [paintedMesh, filaments, color])
  useEffect(() => () => painted?.dispose(), [painted])
  const paintColor =
    (paintTool?.target === 'model' && filaments.find((f) => f.id === paintTool.filamentId)?.color) || '#1c7ed6'
  // What a fill would take from under the pointer, kept while the pointer stays on one face.
  const fillAngle = paintTool?.mode === 'fill' ? paintTool.fillDeg : null
  const hoverFace = useMemo(() => {
    if (!prepared || fillAngle === null || !hover) return undefined
    return ensureBoundsTree(prepared).closestPointToPoint(new THREE.Vector3(...hover.position))?.faceIndex
  }, [prepared, fillAngle, hover])
  const loopEdge = paintTool?.mode === 'fill' ? paintTool.loopEdge : undefined
  const loop = useMemo(
    () => (prepared && loopEdge ? findLoop(ensureBoundsTree(prepared), loopEdge) : null),
    [prepared, loopEdge],
  )
  const loopPoints = useMemo(
    () =>
      loop &&
      Array.from({ length: loop.positions.length / 3 }, (_, i) =>
        [...loop.positions.subarray(i * 3, i * 3 + 3)] as [number, number, number],
      ),
    [loop],
  )
  const fillPreview = useMemo(() => {
    if (!prepared || fillAngle === null || hoverFace === undefined) return null
    const bvh = ensureBoundsTree(prepared)
    const geometry = new THREE.BufferGeometry()
    // A picked loop walls the fill in, whatever the angle.
    const faces = loop ? sideOfLoop(bvh, loop, hoverFace) : fillFromFace(bvh, hoverFace, fillAngle)
    geometry.setAttribute('position', new THREE.BufferAttribute(filledPositions(bvh, faces), 3))
    return geometry
  }, [prepared, fillAngle, hoverFace, loop])
  useEffect(() => () => fillPreview?.dispose(), [fillPreview])
  const showEdges = !!wireframe || (paintTool?.mode === 'fill' && paintTool.wireframe)
  const edges = useMemo(() => {
    if (!prepared || !showEdges) return null
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(outlinePositions(ensureBoundsTree(prepared)), 3))
    return geometry
  }, [prepared, showEdges])
  useEffect(() => () => edges?.dispose(), [edges])
  // A fill waiting to see whether its click was the first of a double-click.
  const pendingFill = useRef<{ timer: number; run: () => void } | null>(null)
  const dropPendingFill = () => {
    if (pendingFill.current) window.clearTimeout(pendingFill.current.timer)
    pendingFill.current = null
  }
  // Not once the tool has changed under it.
  useEffect(() => dropPendingFill, [paintTool, prepared])
  const up = useMemo(() => modelUpAxis(kind), [kind])
  const pendingAspect = useImageAspect(placeMode ? pendingImage : null)

  const reportGeometry = useEffectEvent((g: THREE.BufferGeometry | null) => onGeometry(g))
  useEffect(() => {
    reportGeometry(prepared)
    return () => reportGeometry(null)
  }, [prepared])

  useEffect(() => () => filePrepared?.dispose(), [filePrepared])
  useEffect(
    () => () => {
      if (prepared && prepared !== filePrepared) prepared.dispose()
    },
    [prepared, filePrepared],
  )

  const selectedStickerId = selectedStickerIds.at(-1) ?? null

  // An arrow key moved the sticker during Move: drop the ghost still at the
  // cursor, so the sticker's new spot shows until the mouse moves again.
  const movingPosition = repositioning
    ? stickers.find((s) => s.id === selectedStickerId)?.position
    : undefined
  const [lastMovingPosition, setLastMovingPosition] = useState(movingPosition)
  if (movingPosition !== lastMovingPosition) {
    setLastMovingPosition(movingPosition)
    setHover(null)
  }
  const hoverHit = placeMode || draggingId ? hover : null
  const movingSticker = repositioning
    ? (stickers.find((s) => s.id === selectedStickerId) ?? null)
    : draggingId
      ? (stickers.find((s) => s.id === draggingId) ?? null)
      : null
  /** How big the sticker being placed or moved is (mm). */
  const stickerSizeMm = movingSticker
    ? Math.max(movingSticker.width, movingSticker.height)
    : placeBase && placeBase.width > 0
      ? Math.max(placeBase.width, placeBase.height)
      : placeSize
  // The ghost is the very sticker the click will place, or move.
  const ghostSticker: Sticker | null = !hoverHit
    ? null
    : movingSticker
      ? {
          ...movedSticker(movingSticker, hoverHit, up, repositioning ? moveScale : 1, autoAlign),
          id: 'ghost',
          hidden: undefined,
        }
      : placeMode && placeBase
        ? {
            ...placeBase,
            id: 'ghost',
            position: hoverHit.position,
            normal: hoverHit.normal,
            ...stampPlacement(
              brush ?? DEFAULT_BRUSH,
              { normal: hoverHit.normal, up, size: placeSize },
              // A stamp keeps the last one's proportions; a new sticker takes the image's.
              placeBase.width > 0 ? placeBase.width / placeBase.height : pendingAspect,
            ),
          }
        : null

  // While the ghost shows where a moved sticker lands, the sticker itself isn't
  // drawn, so its old spot doesn't get in the way. With no ghost (cursor off
  // the model, or just nudged by an arrow key) it shows where it is.
  const concealedId = ghostSticker && movingSticker ? movingSticker.id : null

  // Not while something else has the pointer: placing, moving or picking a face.
  const handled =
    placeMode || draggingId || onPickFace
      ? []
      : stickers.filter((s) => selectedStickerIds.includes(s.id) && !s.hidden && !s.locked)

  /**
   * Press on the selected sticker: a drag from here moves it (the ghost shows
   * where it lands) instead of turning the view. A press that doesn't move is
   * still a click. Releasing off the model, or Esc, leaves it where it was.
   */
  const beginStickerDrag = (id: string, e: { clientX: number; clientY: number }) => {
    onStickerDrag?.(true)
    const start = { x: e.clientX, y: e.clientY }
    let moved = false
    const end = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      onStickerDrag?.(false)
      document.body.style.cursor = 'default'
      setDraggingId(null)
      setHover(null)
    }
    const onMove = (ev: PointerEvent) => {
      if (moved || Math.hypot(ev.clientX - start.x, ev.clientY - start.y) <= DRAG_PX) return
      moved = true
      document.body.style.cursor = 'grabbing'
      setDraggingId(id)
    }
    const onUp = () => {
      const hit = hoverRef.current
      end()
      if (moved && hit) onDropSticker?.(id, { ...hit, up })
    }
    const onCancel = () => end()
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      // Esc ends the drag only, not whatever else Esc does on the page.
      ev.stopPropagation()
      end()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
  }

  /** The stroke in progress: dabs go on until the button is let go. */
  const strokeRef = useRef(false)
  const beginStroke = (center: [number, number, number]) => {
    // The drag paints, so the view mustn't turn with it.
    onStickerDrag?.(true)
    strokeRef.current = true
    onPaint?.(center, true)
    const end = () => {
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      strokeRef.current = false
      onStickerDrag?.(false)
    }
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  if (loadError) {
    return null
  }

  if (!prepared || !display) return null

  // Geometry stays in file coordinates (mm); only this group fits it to the view.
  return (
    <group
      position={display.position}
      rotation={[display.rotationX, 0, 0]}
      scale={display.scale}
    >
      <mesh
        ref={meshRef}
        geometry={prepared}
        castShadow
        receiveShadow
        onClick={(e) => {
          e.stopPropagation()
          if (measure && onMeasure) {
            if (e.delta <= DRAG_PX) onMeasure(localHit(e).position)
            return
          }
          if (onPickFace) {
            // The triangle's own normal: a face is what lies on the bed.
            if (e.face && e.delta <= DRAG_PX) {
              const n = e.face.normal
              onPickFace([n.x, n.y, n.z])
            }
            return
          }
          if (paintTool) {
            // A fill is a click; a drag turns the model.
            if (paintTool.mode !== 'fill' || !e.face || e.delta > DRAG_PX) return
            const center = localHit(e).position
            const onEdge = !paintTool.loopEdge && edgeUnderPointer(prepared, e)
            // The second click of a double-click on an edge belongs to the loop.
            if (onEdge && e.nativeEvent.detail > 1) return
            pendingFill.current?.run()
            if (!onEdge) {
              onPaint?.(center, true)
              return
            }
            const run = () => {
              dropPendingFill()
              onPaint?.(center, true)
            }
            pendingFill.current = { run, timer: window.setTimeout(run, DOUBLE_CLICK_MS) }
            return
          }
          if (!placeMode || !e.face) return
          // A drag turns the model (placement stays on); only a click places.
          if (e.delta > DRAG_PX) return
          onPlace({
            ...facingSurface(prepared, localHit(e), stickerSizeMm),
            up,
            size: placeSize,
            ...(pendingAspect ? { aspect: pendingAspect } : {}),
          })
        }}
        onDoubleClick={(e) => {
          if (paintTool?.mode !== 'fill' || e.delta > DRAG_PX) return
          e.stopPropagation()
          const edge = edgeUnderPointer(prepared, e)
          if (!edge) return
          dropPendingFill()
          setHover(localHit(e))
          onPickLoop?.(findLoop(ensureBoundsTree(prepared), edge) ? edge : null)
        }}
        onPointerDown={(e) => {
          // The left button alone: the others and Space still move the view.
          if (paintTool?.mode !== 'brush' || !e.face || e.button !== 0 || e.ctrlKey || e.metaKey) return
          e.stopPropagation()
          beginStroke(localHit(e).position)
        }}
        onPointerMove={(e) => {
          if (!(placeMode || draggingId || paintTool) || !e.face) return
          // Painting wants the facet under the brush; placing, the surface.
          const hit = paintTool ? localHit(e) : facingSurface(prepared, localHit(e), stickerSizeMm)
          setHover(hit)
          if (paintTool && strokeRef.current) onPaint?.(hit.position, false)
        }}
        onPointerOver={() => {
          document.body.style.cursor = placeMode || onPickFace || paintTool || measure ? 'crosshair' : 'grab'
        }}
        onPointerOut={() => {
          document.body.style.cursor = 'default'
          if (placeMode || draggingId || paintTool) setHover(null)
        }}
      >
        {/* Set back a little under drawn edges, so they don't flicker into it. */}
        <meshStandardMaterial
          color={color}
          roughness={0.45}
          metalness={0.08}
          visible={!painted && !wireframe}
          polygonOffset
          polygonOffsetFactor={1}
          polygonOffsetUnits={1}
        />
      </mesh>

      {/* The painted model is drawn over the real one, which still takes the pointer. */}
      {painted && !wireframe && (
        <mesh geometry={painted} raycast={() => undefined} castShadow receiveShadow>
          <meshStandardMaterial
            vertexColors
            roughness={0.45}
            metalness={0.08}
            polygonOffset
            polygonOffsetFactor={1}
            polygonOffsetUnits={1}
          />
        </mesh>
      )}

      {edges && (
        <lineSegments geometry={edges} raycast={() => undefined}>
          {/* Over the model, whichever of dark or light shows on its color. */}
          <lineBasicMaterial color={wireframe ?? edgeColorOn(color)} />
        </lineSegments>
      )}
      {/* Through the model, so the whole loop shows. */}
      {loopPoints && (
        <Line
          points={loopPoints}
          segments
          color="#1c7ed6"
          lineWidth={3}
          depthTest={false}
          renderOrder={1000}
          raycast={() => undefined}
        />
      )}

      {bed && <PrinterBed geometry={prepared} {...bed} />}

      {/* Hidden stickers aren't drawn, but still stack: the ones above them
          keep the lift and colors they print with. */}
      {stickers.filter((sticker) => !sticker.hidden).map((sticker) => (
        <ProjectedSticker
          key={sticker.id}
          source={prepared}
          sticker={sticker}
          stickers={stickers}
          concealed={sticker.id === concealedId}
          selected={selectedStickerIds.includes(sticker.id)}
          // Mid-drag the cursor is over the sticker itself: let the model
          // under it take the pointer, so the ghost follows the surface.
          placeMode={placeMode || !!draggingId || !!onPickFace || !!paintTool || !!measure}
          filaments={filaments}
          objectFilament={objectFilament}
          mixPrint={mixPrint}
          fullColor={fullColor}
          asPrinted={asPrinted}
          baseColor={color}
          onSelect={(toggle) => onSelectSticker(sticker.id, toggle)}
          onMove={onMoveSticker && (() => onMoveSticker(sticker.id))}
          onDragStart={
            onDropSticker && !placeMode && selectedStickerIds.includes(sticker.id) && !sticker.locked
              ? (e) => beginStickerDrag(sticker.id, e)
              : undefined
          }
        />
      ))}

      {fillPreview && hover && (
        <mesh geometry={fillPreview} raycast={() => undefined} renderOrder={998}>
          <meshBasicMaterial
            color={paintTool?.erase ? '#d9480f' : paintColor}
            transparent
            opacity={0.55}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-4}
            polygonOffsetUnits={-4}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
      {measure && <MeasureMarks points={measure} />}
      {layerCut && <LayerClip geometry={prepared} up={layerCut.up} height={layerCut.height} />}
      {paintTool?.mode === 'brush' && hover && (
        <mesh position={hover.position} raycast={() => undefined} renderOrder={999}>
          <sphereGeometry args={[paintTool.radiusMm, 24, 16]} />
          <meshBasicMaterial
            color={paintTool.erase ? '#d9480f' : paintColor}
            transparent
            opacity={0.3}
            depthWrite={false}
          />
        </mesh>
      )}
      {!paintTool && handlesLayer &&
        handleEdits &&
        handled.map((sticker) => (
          <StickerHandles
            key={sticker.id}
            geometry={prepared}
            sticker={sticker}
            layer={handlesLayer}
            {...handleEdits}
          />
        ))}

      {ghostSticker && (
        <ProjectedSticker
          source={prepared}
          sticker={ghostSticker}
          stickers={stickers}
          // Where the click puts it: a moved sticker keeps its place in the
          // stack, a new one goes on top. The ghost rides the same lift.
          stackAt={
            movingSticker
              ? stickers.findIndex((s) => s.id === movingSticker.id)
              : stickers.length
          }
          selected={false}
          placeMode
          ghost
          filaments={filaments}
          objectFilament={objectFilament}
          mixPrint={mixPrint}
          fullColor={fullColor}
          baseColor={color}
          onSelect={() => undefined}
        />
      )}
    </group>
  )
}

/** Image alpha (0–255) from which a cell prints: the export's cutoff (alphaCellMask). */

/**
 * What the hover ghost's colors are matched on: a flat plate, facing +Z with
 * its top at 0. The real spot changes with every pointer move and takes too
 * long to match each time; on the plate one match serves them all.
 */
const GHOST_PLATE = new THREE.BoxGeometry(2000, 2000, 50).translate(0, 0, -25)

/** Wait before re-resolving the stack under a sticker after a lower one changes. */
const LIFT_SETTLE_MS = 60

function ProjectedSticker({
  source,
  sticker,
  stickers,
  selected,
  placeMode,
  ghost,
  concealed,
  stackAt,
  filaments,
  objectFilament,
  mixPrint = null,
  fullColor,
  asPrinted = null,
  baseColor,
  onSelect,
  onMove,
  onDragStart,
}: {
  source: THREE.BufferGeometry
  sticker: Sticker
  stickers: Sticker[]
  selected: boolean
  placeMode: boolean
  ghost?: boolean
  /** Not drawn for now, but kept built: a moving sticker behind its ghost. */
  concealed?: boolean
  /** Stack position for a sticker not in `stickers` (the hover ghost). */
  stackAt?: number
  filaments: Filament[]
  objectFilament: Filament | null
  /** Layer limit on mixes (Orca, Bambu); null = none. */
  mixPrint?: MixPrintSettings | null
  fullColor?: boolean
  asPrinted?: AsPrinted | null
  baseColor: string
  onSelect: (toggle: boolean) => void
  /** Double-click: move the sticker. */
  onMove?: () => void
  /** The selected sticker: a plain left press may start dragging it. */
  onDragStart?: (e: { clientX: number; clientY: number }) => void
}) {
  const stackIndex = ghost ? (stackAt ?? stickers.length) : stickers.findIndex((s) => s.id === sticker.id)
  // Print preview applies to placed stickers in the filament view only. Its
  // numbers are read as primitives so a new object each render changes nothing.
  const printNozzleMm = !ghost && !fullColor && filaments.length > 0 ? asPrinted?.nozzleMm : undefined
  const printLayerMm = printNozzleMm !== undefined ? asPrinted?.layerHeightMm : undefined
  const asp = useMemo<AsPrinted | null>(
    () =>
      printNozzleMm !== undefined && printLayerMm !== undefined
        ? { nozzleMm: printNozzleMm, layerHeightMm: printLayerMm }
        : null,
    [printNozzleMm, printLayerMm],
  )
  // The sticker with its depth rounded to whole layers; null when no layer prints.
  const shown = useMemo(() => (asp ? asPrintedSticker(sticker, asp.layerHeightMm) : sticker), [sticker, asp])
  const adjustedUrl = useAdjustedImageUrl(fullColor && !ghost ? sticker : { imageDataUrl: sticker.imageDataUrl })
  const posterizedUrl = usePosterizedImage(
    sticker.imageDataUrl,
    filaments,
    sticker.maxColors,
    // The ghost is matched as a placed sticker is, but over the object alone:
    // stickers under the pointer may still shift its colors a little.
    // Full color shows the image itself, as the full-color GLB prints it.
    !fullColor,
    objectFilament,
    stickerMatchThicknessMm(sticker),
    ghost
      ? {
          stickers: [{ ...sticker, position: [0, 0, 0], normal: [0, 0, 1], rotation: 0 }],
          stickerId: sticker.id,
          baseGeometry: GHOST_PLATE,
          print: printOnPlate(stickerMatchThicknessMm(sticker), new THREE.Vector3(...sticker.normal), mixPrint),
        }
      : { stickers, stickerId: sticker.id, baseGeometry: source, print: mixPrint, asPrinted: asp },
  )
  // Full color draws the image itself, as adjusted (as the GLB prints it).
  const displayUrl = fullColor ? adjustedUrl : posterizedUrl

  // Lower stack layers: the preview lifts each sample exactly as the export
  // lifts that cell, so it reads the layers that export stacks. The filament
  // one leaves out cells in the object's color, and lifts nothing over them.
  const [lower, setLower] = useState<{
    layers: ResolvedStackLayer[] | null
    fallbackLift: number
  } | null>(null)
  const stacked = stackIndex > 0

  useEffect(() => {
    if (!stacked) return
    let cancelled = false
    const lowerStickers = stickers.slice(0, stackIndex)
    // Resolving the stack below is slow: while a slider below is being
    // dragged, this sticker keeps its last lift until the release.
    const cancelTimer = afterInputSettles(async () => {
      try {
        const layers = await (fullColor || !filaments.length
          ? resolveStandardStack({ baseGeometry: source, stickers: lowerStickers, objectColorHex: baseColor })
          : // The same cached layers the sticker below drew itself from.
            Promise.all(
              lowerStickers.map((below) =>
                cachedStickerLayer({
                  baseGeometry: source,
                  stickers,
                  stickerId: below.id,
                  filaments,
                  objectFilament,
                  print: mixPrint,
                }),
              ),
            ))
        if (!cancelled) setLower({ layers, fallbackLift: 0 })
      } catch {
        if (!cancelled) {
          setLower({
            layers: null,
            fallbackLift: lowerStickers.reduce(
              (s, L) => s + stickerMatchThicknessMm(L) + STACK_GAP_MM,
              0,
            ),
          })
        }
      }
    }, LIFT_SETTLE_MS)
    return () => {
      cancelled = true
      cancelTimer()
    }
  }, [stacked, stackIndex, stickers, source, baseColor, fullColor, filaments, objectFilament, mixPrint])

  const lowerLayers = stacked ? (lower?.layers ?? undefined) : undefined
  const extraOffset = stacked ? (lower?.fallbackLift ?? 0) : 0

  const texture = useMemo(() => {
    const t = new THREE.TextureLoader().load(displayUrl, () => invalidate())
    t.colorSpace = THREE.SRGBColorSpace
    // Field UVs put v = 0 at the image's top row (same as the GLB export).
    t.flipY = false
    t.wrapS = THREE.ClampToEdgeWrapping
    t.wrapT = THREE.ClampToEdgeWrapping
    // Printed colors come cell by cell: smoothing between them close up would
    // show colors no filament prints, and dark edges beside empty cells.
    if (!fullColor) t.magFilter = THREE.NearestFilter
    return t
  }, [displayUrl, fullColor])

  useEffect(() => () => texture.dispose(), [texture])

  // The cells the export prints, from the same resolved
  // layer (it can leave out cells the image alone would print, such as ones
  // matched to the object filament). Until it arrives, or while a slider is
  // dragged, the image's own mask stands in.
  // Full color shows the whole image, as the full-color GLB has it.
  const useLayerCells = !ghost && !fullColor && filaments.length > 0
  const layerKey = useLayerCells
    ? `${stackRequestKey(stickers, sticker.id, source)}::${filamentRequestKey(filaments, objectFilament)}::${mixPrintKey(mixPrint)}::${asPrintedKey(asp)}`
    : null
  const [printed, setPrinted] = useState<{
    key: string
    mask: { alpha: number }[]
    splits: CellSplits
    relief: Float32Array | null
    /** The painted area they are for: cells newly painted aren't in an older mask. */
    area: string
  } | null>(null)
  const paintedArea = areaKey(sticker.area)
  const resolveLayer = useEffectEvent(() =>
    cachedStickerLayer({
      baseGeometry: source,
      stickers,
      stickerId: sticker.id,
      filaments,
      objectFilament,
      print: mixPrint,
    }),
  )
  useEffect(() => {
    if (!layerKey) return
    let cancelled = false
    const cancelTimer = afterInputSettles(() => {
      void resolveLayer()
        .then((resolved) => {
          if (cancelled) return
          const layer = asp ? asPrintedLayer(resolved, asp.nozzleMm) : resolved
          const mask = layer.cells.map((c) => ({ alpha: c && c.alpha >= PRINT_ALPHA_MIN ? 255 : 0 }))
          setPrinted({ key: layerKey, mask, splits: layerSplits(layer), relief: layer.relief ?? null, area: paintedArea })
        })
        .catch(() => undefined)
    }, LIFT_SETTLE_MS)
    return () => {
      cancelled = true
      cancelTimer()
    }
  }, [layerKey, asp, paintedArea])
  const current = useLayerCells && printed?.area === paintedArea ? printed : null
  const cellMask = current?.mask
  const cellSplits = current?.splits
  const cellRelief = current?.relief

  const [patch, setPatch] = useState<THREE.BufferGeometry | null>(null)
  // Level top: the riser the sticker sits on, drawn in the model's color.
  const [riser, setRiser] = useState<THREE.BufferGeometry | null>(null)

  useEffect(() => {
    let cancelled = false
    let built: THREE.BufferGeometry[] = []
    ;(async () => {
      try {
        if (!shown) {
          setPatch(null)
          setRiser(null)
          return
        }
        const next = await buildProjectedPreviewParts(source, shown, {
          ghost: !!ghost,
          extraOffsetMm: extraOffset,
          lowerLayers,
          cellMask,
          splits: cellSplits,
          relief: cellRelief,
        })
        if (cancelled) {
          next.patch?.dispose()
          next.riser?.dispose()
          return
        }
        built = [next.patch, next.riser].filter((g): g is THREE.BufferGeometry => !!g)
        setPatch(next.patch)
        setRiser(next.riser)
      } catch {
        if (!cancelled) {
          setPatch(null)
          setRiser(null)
        }
      }
    })()
    return () => {
      cancelled = true
      for (const g of built) g.dispose()
    }
  }, [source, shown, ghost, extraOffset, lowerLayers, cellMask, cellSplits, cellRelief])

  useEffect(() => () => patch?.dispose(), [patch])
  useEffect(() => () => riser?.dispose(), [riser])

  if (!patch) return null

  const renderOrder = Math.max(0, stackIndex) + 10
  // Depth bias toward the camera, so a thin sticker never flickers into the
  // model. Mostly constant (units): the slope term (factor) grows with how
  // steeply a face is seen, and at −8 it pulled a thick sticker's side walls
  // in front of the tops beside them, as slivers at tile corners.
  const offsetUnits = -8 - Math.max(0, stackIndex)
  const offsetFactor = -1

  return (
    <group visible={!concealed}>
      {riser && (
        <mesh geometry={riser} frustumCulled={false} raycast={() => undefined}>
          <meshStandardMaterial
            color={baseColor}
            roughness={0.45}
            metalness={0.08}
            transparent={!!ghost}
            opacity={ghost ? 0.75 : 1}
          />
        </mesh>
      )}
      {!ghost && (
        // Depth pre-pass: records the sticker surface nearest the camera
        // (cells under the export's alpha cutoff are cut out, as they don't
        // print) without drawing color. The color pass below then shows only
        // that nearest surface, still blended with the image's own alpha. A
        // thick sticker made of separate tiles needs this: blended alone, with
        // no depth, other tiles' tops painted over each tile's sides and the
        // tiles looked like floating cards. Opaque materials draw before
        // transparent ones, so every sticker's pre-pass runs first.
        <mesh geometry={patch} frustumCulled={false} raycast={() => undefined} renderOrder={renderOrder}>
          <meshBasicMaterial
            map={texture}
            colorWrite={false}
            depthWrite
            depthTest
            alphaTest={PRINT_ALPHA_MIN / 255}
            polygonOffset
            polygonOffsetFactor={offsetFactor}
            polygonOffsetUnits={offsetUnits}
            side={THREE.FrontSide}
          />
        </mesh>
      )}
      <mesh
        geometry={patch}
        frustumCulled={false}
        // Locked stickers let clicks through to the model and stickers below.
        // Hand back three's own raycast, not undefined: react-three-fiber
        // keeps the no-op it set while placing, so a sticker placed in
        // Sticker mode could never be clicked to select it afterwards.
        raycast={placeMode || ghost || sticker.locked ? () => undefined : THREE.Mesh.prototype.raycast}
        onClick={(e) => {
          e.stopPropagation()
          if (ghost) return
          const toggle = e.shiftKey || e.ctrlKey || e.metaKey
          // A Shift drag that panned the view isn't a Shift click.
          if (!toggle || e.delta <= DRAG_PX) onSelect(toggle)
        }}
        onDoubleClick={(e) => {
          e.stopPropagation()
          // Two quick drags that turn the view aren't a double-click.
          if (!ghost && e.delta <= DRAG_PX) onMove?.()
        }}
        onPointerDown={(e) => {
          if (!onDragStart || ghost) return
          const ev = e.nativeEvent
          // Only a plain left press: modifier and other-button drags still
          // pan, zoom and turn the view as usual.
          if (ev.button !== 0 || ev.shiftKey || ev.ctrlKey || ev.altKey || ev.metaKey) return
          e.stopPropagation()
          onDragStart(ev)
        }}
        renderOrder={renderOrder}
      >
        {/* Lit like the model, so a thick sticker's sides shade apart from
            its top and it reads as a solid, not a flat card. */}
        <meshStandardMaterial
          map={texture}
          roughness={0.6}
          metalness={0}
          transparent
          opacity={ghost ? 0.75 : 1}
          depthWrite={false}
          // Equal depth passes, so the pre-pass's nearest surface draws.
          depthFunc={THREE.LessEqualDepth}
          depthTest
          // The handles outline a selected sticker, so its colors stay true. A
          // locked one has no handles: only it is tinted.
          color={selected && sticker.locked ? '#ffe8d8' : '#ffffff'}
          polygonOffset
          polygonOffsetFactor={offsetFactor}
          polygonOffsetUnits={offsetUnits}
          side={THREE.FrontSide}
        />
      </mesh>
    </group>
  )
}
