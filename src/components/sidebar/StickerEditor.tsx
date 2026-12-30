import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import * as THREE from 'three'
import type { AppStore } from '../../hooks/useAppStore'
import { buildDirectionForStore, type StickerCheck } from '../../hooks/useStickerCheck'
import { buildFilamentMixPalette } from '../../lib/color'
import {
  MAX_SMOOTHING,
  MAX_SPECK_MM2,
  printCheckSpeckMm2,
  stickerSmoothing,
  stickerSpeckMm2,
} from '../../lib/cellColors'
import {
  MAX_THICKNESS_MM,
  MIN_THICKNESS_MM,
  stickerInsetMm,
  stickerMatchThicknessMm,
  stickerThicknessMm,
  thicknessPatch,
} from '../../lib/stickerFrame'
import {
  DEFAULT_CELL_MM,
  defaultCellMm,
  MAX_CHAMFER_MM,
  MAX_GRID,
  projectStickerFieldCached,
  stickerChamferMm,
  stickerProjectionRes,
  wrapSideAngles,
} from '../../lib/stickerProjection'
import {
  RELIEF_MIN_BASE_MM,
  RELIEF_MIN_RANGE_MM,
  stickerHasRelief,
  stickerReliefBaseMm,
} from '../../lib/stickerRelief'
import { linkedSize, SIZE_MAX, SIZE_MIN, wrapRotation } from '../../lib/stickerSize'
import type { Filament, Sticker, StickerMode } from '../../types'
import { ColorPinsPanel, PosterizePreview, PrintCheckPanel, StickerColorPanel } from './ColourPanels'
import { addLibraryFilament, addMyFilament, type Td1Scan } from './filamentActions'
import type { TagScan } from './tagScanActions'
import { TextStickerForm } from './TextStickerForm'
import {
  CommitNumber,
  HelpLink,
  More,
  Reason,
  RotationControl,
  Section,
  SliderField,
  WidthHeightFields,
  type OpenHelp,
} from './ui'
import { MOD_KEY } from './uiState'
import {
  CELL_MM_MAX,
  CELL_MM_MIN,
  INSET_MM_MAX,
  INSET_MM_MIN,
  MAX_MIX_COLORS,
  WRAP_DEG_MAX,
  WRAP_DEG_MIN,
} from '../../lib/limits'
import { groupCandidates } from '../../lib/stickerGroups'
import { describeAdjust, isNeutralAdjust } from '../../lib/imageAdjust'
import { EditImageDialog, LazyPart } from '../lazyParts'
import { useFarColors } from '../../hooks/useFarColors'
import { FarColorsNote } from './FarColorsNote'
import { SuggestFilamentsDialog } from './SuggestFilamentsDialog'

const MODES: { id: StickerMode; label: string; title: string }[] = [
  { id: 'raise', label: 'On top', title: 'Stands on the surface, as thick as Thickness' },
  { id: 'inset', label: 'Flush', title: 'Sunk into the model so its top is level with the surface (3MF)' },
]

/** Cell size the projection really uses: larger than asked once the grid hits MAX_GRID. */
function effectiveCellMm(sticker: { width: number; height: number; cellMm?: number }): number {
  const { gridW, gridH } = stickerProjectionRes(sticker)
  return Math.max(sticker.width / gridW, sticker.height / gridH)
}

/**
 * The selected sticker's place on the model, under the list. Its color, and its
 * surface, height and image, open in the main area from its row.
 */
export function StickerEditor({
  store,
  sticker,
  check,
  copies,
  onHelp,
}: {
  store: AppStore
  sticker: Sticker
  check: StickerCheck | null
  /** Copies in the sticker's group (1 when on its own). */
  copies: number
  onHelp: OpenHelp
}) {
  const locked = !!sticker.locked
  const id = sticker.id

  return (
    <div className="sticker-editor">
      {copies > 1 && (
        <div className="group-bar">
          <span className="meta">
            Group of {copies} — edits apply to every copy. Move (R) and delete (Del) act on the copy
            you picked in the view.
          </span>
          <div className="mode-row">
            <button type="button" className="btn ghost" onClick={() => store.ungroupSticker(id)}>
              Ungroup
            </button>
            <button
              type="button"
              className="btn ghost danger"
              disabled={locked}
              onClick={() => store.removeGroup(id)}
            >
              Delete all {copies}
            </button>
          </div>
        </div>
      )}
      {!locked && <GroupWithBar store={store} sticker={sticker} />}
      <div className="mode-row">
        <button
          type="button"
          className={`chip ${sticker.hidden ? 'on' : ''}`}
          aria-pressed={!!sticker.hidden}
          onClick={() => store.setStickerHidden(id, !sticker.hidden)}
          title="Hide in the 3D view (H). Hidden stickers are still exported."
        >
          {sticker.hidden ? 'Hidden in view' : 'Hide in view'}
        </button>
        <button
          type="button"
          className={`chip ${locked ? 'on' : ''}`}
          aria-pressed={locked}
          onClick={() => store.setStickerLocked(id, !locked)}
          title="Lock (L): clicks in the view pass through it; it can't be moved, edited or deleted"
        >
          {locked ? 'Sticker locked' : 'Lock sticker'}
        </button>
      </div>
      {locked && (
        <p className="hint">
          Locked — clicks in the view go through it to whatever is below. Unlock to edit.
        </p>
      )}

      <PrintCheckPanel result={check} nozzleMm={store.nozzleMm} />

      <fieldset className="plain-fieldset" disabled={locked}>
        <PlaceSection store={store} sticker={sticker} onHelp={onHelp} />

        <button
          type="button"
          className="btn ghost danger"
          onClick={() => store.removeSticker(id)}
          title="Delete (Del / Backspace)"
        >
          Delete sticker
        </button>
      </fieldset>
    </div>
  )
}

/** Which of a sticker row's views is open. */
export type StickerSettings = 'color' | 'edit'

/**
 * What a sticker row's Color or Edit button opens: it takes the main area,
 * where the 3D view is, with the sticker shown large. The sidebars stay, so
 * picking another row shows that sticker.
 */
export function StickerSettingsView({
  kind,
  store,
  sticker,
  geometry,
  objectFilament,
  check,
  copies,
  td1,
  tags,
  onHelp,
  onClose,
}: {
  kind: StickerSettings
  store: AppStore
  sticker: Sticker
  geometry: THREE.BufferGeometry | null
  objectFilament: Filament | null
  check: StickerCheck | null
  copies: number
  /** The app's TD-1 scanner, for Change color… */
  td1: Td1Scan
  /** The app's NFC tag scanner, for Change color… */
  tags: TagScan
  onHelp: OpenHelp
  onClose: () => void
}) {
  const onEscape = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    if (document.querySelector('dialog[open], [role="menu"]')) return
    onClose()
  })
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onEscape(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])
  const title = kind === 'color' ? 'Color' : 'Edit sticker'
  const locked = !!sticker.locked
  // It is opened from the sidebar but belongs in the page's middle column.
  return createPortal(
    <section className="sticker-view sticker-editor" aria-labelledby="sticker-view-title">
      <header className="sticker-view-head">
        <h2 id="sticker-view-title">{title}</h2>
        {kind === 'color' && <HelpLink topic="color" onHelp={onHelp} label="Color" />}
        <span className="meta">
          {sticker.name}
          {copies > 1 && ` — group of ${copies}: edits apply to every copy.`}
          {locked && ' — locked'}
        </span>
        <button type="button" className="btn" onClick={onClose}>
          Done
        </button>
      </header>
      <fieldset className="plain-fieldset sticker-view-body" disabled={locked}>
        {kind === 'color' ? (
          <>
            <ColourSection
              store={store}
              sticker={sticker}
              geometry={geometry}
              objectFilament={objectFilament}
              check={check}
              td1={td1}
              tags={tags}
              onHelp={onHelp}
            />
          </>
        ) : (
          <>
            <div className="sticker-view-column">
              <EditGroup title={sticker.text ? 'Text' : 'Image'} help="image" onHelp={onHelp}>
                <PosterizePreview
                  imageDataUrl={sticker.imageDataUrl}
                  filaments={store.filaments}
                  maxColors={sticker.maxColors}
                  objectFilament={objectFilament}
                  thicknessMm={stickerMatchThicknessMm(sticker)}
                  stickers={store.stickers}
                  stickerId={sticker.id}
                  geometry={geometry}
                  print={buildDirectionForStore(store).print}
                />
                <ImageSection store={store} sticker={sticker} onHelp={onHelp} />
              </EditGroup>
            </div>
            <div className="sticker-view-column">
              <label>
                Name
                <input
                  value={sticker.name}
                  onFocus={() => store.checkpointHistory()}
                  onChange={(e) => store.updateSticker(sticker.id, { name: e.target.value })}
                />
              </label>
              <EditGroup title="Surface" help="surface" onHelp={onHelp}>
                <SurfaceSection store={store} sticker={sticker} geometry={geometry} />
              </EditGroup>
              <EditGroup title="Height" help="height" onHelp={onHelp}>
                <HeightSection store={store} sticker={sticker} check={check} />
              </EditGroup>
              <PrintCheckPanel result={check} nozzleMm={store.nozzleMm} />
            </div>
          </>
        )}
      </fieldset>
      {store.status && (
        <p className="meta sticker-view-status" role="status">
          {store.status}
        </p>
      )}
    </section>,
    document.querySelector('.app')!,
  )
}

/** A titled part of the Edit view. */
function EditGroup({
  title,
  help,
  onHelp,
  children,
}: {
  title: string
  help: 'surface' | 'height' | 'image'
  onHelp: OpenHelp
  children: ReactNode
}) {
  return (
    <section className="edit-group" aria-label={title}>
      <div className="colour-pick-head">
        <h3>{title}</h3>
        <HelpLink topic={help} onHelp={onHelp} label={title} />
      </div>
      {children}
    </section>
  )
}

/** Nudge buttons: label, arrow, then the step to the image's right and top. */
const NUDGES = [
  ['Nudge left', '←', -1, 0],
  ['Nudge up', '↑', 0, 1],
  ['Nudge down', '↓', 0, -1],
  ['Nudge right', '→', 1, 0],
] as const

function PlaceSection({
  store,
  sticker,
  onHelp,
}: {
  store: AppStore
  sticker: Sticker
  onHelp: OpenHelp
}) {
  /** When on, width and height stay proportional (equal when square). */
  const [lockAspect, setLockAspect] = useState(true)
  const record = () => store.checkpointHistory()
  const setSize = (next: number, axis: 'width' | 'height') =>
    store.updateSticker(
      sticker.id,
      lockAspect ? linkedSize(next, sticker.width, sticker.height, axis) : { [axis]: next },
    )
  return (
    <Section id="place" title="Place" help="place" onHelp={onHelp}>
      <div className="mode-row">
        <button
          type="button"
          className="btn ghost"
          disabled={!store.modelUrl}
          onClick={() => store.beginRepositionSticker(sticker.id)}
          title="Move: click the model where it should go (R). You can also drag the sticker in the 3D view."
        >
          Move
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={() => store.duplicateSticker(sticker.id)}
          title={`Duplicate (${MOD_KEY}+D)`}
        >
          Duplicate
        </button>
      </div>
      <WidthHeightFields
        width={sticker.width}
        height={sticker.height}
        min={SIZE_MIN}
        max={SIZE_MAX}
        step={0.5}
        unit="mm"
        locked={lockAspect}
        onToggleLock={() => setLockAspect((v) => !v)}
        onStart={record}
        onChange={setSize}
      />
      <span className="meta">
        Before wrapping round curves. <kbd>[</kbd> <kbd>]</kbd> resize the selected sticker.
      </span>
      <RotationControl
        label="Rotate (°)"
        deg={(sticker.rotation * 180) / Math.PI}
        onStart={record}
        onChange={(deg) =>
          store.updateSticker(sticker.id, { rotation: wrapRotation((deg * Math.PI) / 180) })
        }
      />
      <div className="mode-row nudge-row" role="group" aria-label="Nudge">
        {NUDGES.map(([label, arrow, dx, dy]) => (
          <button
            key={label}
            type="button"
            className="btn ghost"
            aria-label={label}
            title={`${label} 1 mm (${arrow} key; Shift: 10 mm)`}
            disabled={!store.modelUrl}
            onClick={(e) => {
              const step = e.shiftKey ? 10 : 1
              store.nudgeSticker(sticker.id, dx * step, dy * step)
            }}
          >
            {arrow}
          </button>
        ))}
        <button
          type="button"
          className="btn ghost"
          disabled={!store.modelUrl}
          onClick={() => store.centerSticker(sticker.id)}
          title="Put it in the middle of the model, as seen facing the sticker"
        >
          Center
        </button>
      </div>
      <More id="place" names="Position, Mirror copy">
        <div className="position-row" role="group" aria-label="Position (mm)">
          {(['X', 'Y', 'Z'] as const).map((axis, i) => (
            <label key={axis}>
              {axis} (mm)
              <CommitNumber
                label={`Position ${axis} (mm)`}
                signed
                value={Math.round(sticker.position[i]! * 100) / 100}
                onCommit={(v) => {
                  const next = [...sticker.position] as [number, number, number]
                  next[i] = v
                  store.setStickerPosition(sticker.id, next)
                }}
              />
            </label>
          ))}
        </div>
        <span className="meta">The sticker goes to the surface nearest what you type.</span>
        <div className="mode-row" role="group" aria-label="Mirror copy">
          <span className="meta">Mirror copy across</span>
          {(['X', 'Y', 'Z'] as const).map((axis, i) => (
            <button
              key={axis}
              type="button"
              className="btn ghost"
              aria-label={`Mirror copy across ${axis}`}
              disabled={!store.modelUrl}
              onClick={() =>
                void store
                  .mirrorSticker(sticker.id, i as 0 | 1 | 2)
                  .catch((err) => store.setStatus(err instanceof Error ? err.message : 'Mirror failed'))
              }
            >
              {axis}
            </button>
          ))}
        </div>
      </More>
    </Section>
  )
}

function SurfaceSection({
  store,
  sticker,
  geometry,
}: {
  store: AppStore
  sticker: Sticker
  geometry: THREE.BufferGeometry | null
}) {
  const mapping = sticker.mapping ?? 'project'
  const wrap = mapping === 'wrap'
  // Wrap: which sides run 90° or more round the model (measured without the
  // back cut, on a coarse grid) — only those need "Don't wrap to back".
  const { position, normal, rotation, width, height } = sticker
  const wrapBackSides = useMemo(() => {
    if (!geometry || !wrap) return []
    const field = projectStickerFieldCached(
      geometry,
      { position, normal, rotation, width, height, mapping: 'wrap' },
      48,
    )
    const angles = wrapSideAngles(field)
    return (Object.keys(angles) as (keyof typeof angles)[]).filter((side) => angles[side] >= 90)
  }, [geometry, wrap, position, normal, rotation, width, height])
  const canCutBack = wrapBackSides.length > 0 || !!sticker.noWrapBack

  return (
    <>
      <div className="mode-row" role="group" aria-label="How the sticker goes on">
        {(
          [
            {
              id: 'wrap',
              label: 'Wrap',
              title: 'Lay it on the surface like vinyl — follows curves all the way round',
            },
            {
              id: 'project',
              label: 'Project',
              title: 'Shoot it straight along the surface normal — best on rough, bumpy models',
            },
          ] as const
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            title={m.title}
            className={`chip ${mapping === m.id ? 'on' : ''}`}
            aria-pressed={mapping === m.id}
            onClick={() => store.updateSticker(sticker.id, { mapping: m.id }, { record: true })}
          >
            {m.label}
          </button>
        ))}
      </div>
      {wrap ? (
        <>
          <div className="mode-row">
            <button
              type="button"
              className={`chip ${sticker.noWrapBack ? 'on' : ''}`}
              aria-pressed={!!sticker.noWrapBack}
              disabled={!canCutBack}
              title="Stop the sticker where the surface turns more than 90° away, and at the rim of a hollow, instead of wrapping round onto the back or down the outside"
              onClick={() =>
                store.updateSticker(
                  sticker.id,
                  { noWrapBack: sticker.noWrapBack ? undefined : true },
                  { record: true },
                )
              }
            >
              Don't wrap to back
            </button>
            {wrapBackSides.length > 0 && (
              <span className="meta">Wraps 90°+ on the {wrapBackSides.join(', ')}</span>
            )}
          </div>
          {!canCutBack && (
            <Reason>
              Not needed here: no side of this sticker runs 90° or more round the model.
            </Reason>
          )}
        </>
      ) : (
        <SliderField
          label={`Edge cut-off (${sticker.wrapDeg ?? 110}°)`}
          value={sticker.wrapDeg ?? 110}
          min={WRAP_DEG_MIN}
          max={WRAP_DEG_MAX}
          step={1}
          onStart={() => store.checkpointHistory()}
          onChange={(v) => store.updateSticker(sticker.id, { wrapDeg: v })}
          note="Where the surface turns further than this from the sticker's direction, it stops."
        />
      )}
    </>
  )
}

function HeightSection({
  store,
  sticker,
  check,
}: {
  store: AppStore
  sticker: Sticker
  check: StickerCheck | null
}) {
  const flush = sticker.mode === 'inset'
  const record = () => store.checkpointHistory()
  const mapInput = useRef<HTMLInputElement>(null)
  const chamfer = stickerChamferMm(sticker)
  const levelTopReason = flush
    ? 'Flush stickers are already level with the surface.'
    : check && !check.overLower && !sticker.levelTop
      ? 'Nothing under this sticker: it only matters where it lies over a lower sticker.'
      : null
  return (
    <>
      <input
        ref={mapInput}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) {
            void store
              .setStickerReliefMap(sticker.id, file)
              .catch((err) => store.setStatus(err instanceof Error ? err.message : 'Could not read the map'))
          }
          e.target.value = ''
        }}
      />
      <div className="mode-row" role="group" aria-label="On top or flush">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            title={m.title}
            className={`chip ${sticker.mode === m.id ? 'on' : ''}`}
            aria-pressed={sticker.mode === m.id}
            onClick={() => store.setStickerMode(sticker.id, m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>
      {flush ? (
        <SliderField
          label="Flush depth (mm)"
          value={stickerInsetMm(sticker)}
          min={INSET_MM_MIN}
          max={INSET_MM_MAX}
          step={0.05}
          onStart={record}
          onChange={(v) => store.updateSticker(sticker.id, { insetMm: v })}
          note="Sunk flush into the model — the slicer cuts the pocket (3MF). Also the TD match thickness. A full-color GLB is not cut."
        />
      ) : (
        <SliderField
          label="Thickness (mm)"
          value={stickerThicknessMm(sticker)}
          min={MIN_THICKNESS_MM}
          max={MAX_THICKNESS_MM}
          step={0.05}
          onStart={record}
          onChange={(v) => store.updateSticker(sticker.id, thicknessPatch(v))}
          note="How far it stands off the model. Thicker → less of the object filament shows through (TD match thickness)."
        />
      )}
      {!flush && (
        <>
          <div className="mode-row">
            <button
              type="button"
              className={`chip ${sticker.relief ? 'on' : ''}`}
              aria-pressed={!!sticker.relief}
              title="Make the top follow the image's brightness: white stands at the full Thickness, black at the Base"
              onClick={() =>
                store.updateSticker(
                  sticker.id,
                  { relief: sticker.relief ? undefined : { source: 'luminance' } },
                  { record: true },
                )
              }
            >
              Relief
            </button>
            {sticker.relief && (
              <button
                type="button"
                className={`chip ${sticker.relief.invert ? 'on' : ''}`}
                aria-pressed={!!sticker.relief.invert}
                title="Dark stands high and light stays low"
                onClick={() =>
                  store.updateSticker(
                    sticker.id,
                    { relief: { ...sticker.relief!, invert: sticker.relief!.invert ? undefined : true } },
                    { record: true },
                  )
                }
              >
                Invert
              </button>
            )}
            {!sticker.relief && (
              <span className="meta">Off: one flat Thickness.</span>
            )}
          </div>
          {sticker.relief && (
            <>
              <div className="mode-row" role="group" aria-label="Relief source">
                <button
                  type="button"
                  className={`chip ${sticker.relief.source === 'luminance' ? 'on' : ''}`}
                  aria-pressed={sticker.relief.source === 'luminance'}
                  title="Heights come from the sticker's own brightness"
                  onClick={() =>
                    store.updateSticker(
                      sticker.id,
                      { relief: { ...sticker.relief!, source: 'luminance' } },
                      { record: true },
                    )
                  }
                >
                  Brightness
                </button>
                <button
                  type="button"
                  className={`chip ${sticker.relief.source === 'image' ? 'on' : ''}`}
                  aria-pressed={sticker.relief.source === 'image'}
                  title="Heights come from a separate grayscale image"
                  onClick={() =>
                    sticker.relief!.imageDataUrl
                      ? store.updateSticker(
                          sticker.id,
                          { relief: { ...sticker.relief!, source: 'image' } },
                          { record: true },
                        )
                      : mapInput.current?.click()
                  }
                >
                  Grayscale image
                </button>
                {sticker.relief.source === 'image' && (
                  <button type="button" className="btn ghost" onClick={() => mapInput.current?.click()}>
                    {sticker.relief.imageDataUrl ? 'Replace map…' : 'Choose map…'}
                  </button>
                )}
              </div>
              {sticker.relief.source === 'image' && (
                <p className="hint">
                  {sticker.relief.imageDataUrl
                    ? 'The map is stretched over the sticker and turns, flips and crops with it. White is high, black is low; clear is black.'
                    : 'Choose a grayscale image: until then the sticker prints flat.'}
                </p>
              )}
            </>
          )}
          {sticker.relief && (
            <SliderField
              label="Base (mm)"
              value={stickerReliefBaseMm(sticker)}
              min={RELIEF_MIN_BASE_MM}
              max={Math.max(RELIEF_MIN_BASE_MM, stickerThicknessMm(sticker) - RELIEF_MIN_RANGE_MM)}
              step={0.05}
              onStart={record}
              onChange={(v) => store.updateSticker(sticker.id, { relief: { ...sticker.relief!, baseMm: v } })}
              note={
                stickerHasRelief(sticker)
                  ? `Height where the ${sticker.relief.source === 'image' ? 'map' : 'image'} is ${
                      sticker.relief.invert ? 'white' : 'black'
                    }; ${sticker.relief.invert ? 'black' : 'white'} stands at the full Thickness. Colors still come from the sticker's image.`
                  : 'Raise Thickness to leave room for a relief above the Base.'
              }
            />
          )}
        </>
      )}
      <More id="height" names="Chamfer, Level top">
        <SliderField
          label="Chamfer (mm)"
          value={chamfer}
          min={0}
          max={MAX_CHAMFER_MM}
          step={0.05}
          onStart={record}
          onChange={(v) => store.updateSticker(sticker.id, { chamferMm: v })}
          note={
            chamfer > 0
              ? `${chamfer.toFixed(2)} mm bevel on the outline — ${
                  flush
                    ? 'the pocket narrows toward its floor (the surface stays flush)'
                    : 'the top slopes down to the model'
                }. 45° up to the ${flush ? 'flush depth' : 'thickness'}, shallower past it.`
              : 'Off — square edges.'
          }
        />
        <div className="mode-row">
          <button
            type="button"
            className={`chip ${sticker.levelTop ? 'on' : ''}`}
            aria-pressed={!!sticker.levelTop}
            disabled={!!levelTopReason}
            title="Where this sticker lies over stickers below it, build the rest up in the object filament so its top is level instead of stepping up over them"
            onClick={() =>
              store.updateSticker(
                sticker.id,
                { levelTop: sticker.levelTop ? undefined : true },
                { record: true },
              )
            }
          >
            Level top
          </button>
          {!levelTopReason && (
            <span className="meta">
              {sticker.levelTop
                ? 'Raised on a riser in the object filament wherever it is not over a lower sticker.'
                : 'Off: it steps up where it lies over a lower sticker.'}
            </span>
          )}
        </div>
        {levelTopReason && <Reason>{levelTopReason}</Reason>}
      </More>
    </>
  )
}

function ColourSection({
  store,
  sticker,
  geometry,
  objectFilament,
  check,
  td1,
  tags,
  onHelp,
}: {
  store: AppStore
  sticker: Sticker
  geometry: THREE.BufferGeometry | null
  objectFilament: Filament | null
  check: StickerCheck | null
  td1: Td1Scan
  tags: TagScan
  onHelp: OpenHelp
}) {
  const mixPaletteSize = useMemo(
    () =>
      buildFilamentMixPalette(store.filaments, MAX_MIX_COLORS, {
        objectFilament,
        thicknessMm: stickerMatchThicknessMm(sticker),
      }).length,
    [store.filaments, objectFilament, sticker],
  )
  const max = Math.min(MAX_MIX_COLORS, Math.max(store.filaments.length, mixPaletteSize))
  const min = Math.max(1, store.filaments.length)
  const cellMm = sticker.cellMm ?? DEFAULT_CELL_MM
  const realCell = effectiveCellMm(sticker)
  const smoothing = stickerSmoothing(sticker)
  const speckMm2 = stickerSpeckMm2(sticker)
  const far = useFarColors(sticker, store.filaments, objectFilament)
  const [suggesting, setSuggesting] = useState(false)
  return (
    <>
      <div className="sticker-view-column">
      <PosterizePreview
        imageDataUrl={sticker.imageDataUrl}
        filaments={store.filaments}
        maxColors={sticker.maxColors}
        objectFilament={objectFilament}
        thicknessMm={stickerMatchThicknessMm(sticker)}
        stickers={store.stickers}
        stickerId={sticker.id}
        geometry={geometry}
        print={buildDirectionForStore(store).print}
      />
      <FarColorsNote
        far={far}
        onSuggest={store.myFilaments.length ? () => setSuggesting(true) : undefined}
      />
      {suggesting && (
        <SuggestFilamentsDialog
          store={store}
          objectFilament={objectFilament}
          onClose={() => setSuggesting(false)}
          onHelp={onHelp}
        />
      )}
        <PrintCheckPanel result={check} nozzleMm={store.nozzleMm} />
      </div>
      <div className="sticker-view-column">
      <SliderField
        label={`Mix colors (${sticker.maxColors})`}
        value={Math.min(max, Math.max(min, sticker.maxColors))}
        min={min}
        max={max}
        step={1}
        onStart={() => store.checkpointHistory()}
        onChange={(v) => store.updateSticker(sticker.id, { maxColors: v })}
        note={`${min} filaments ← → ${max} mixed colors`}
      />
      <SliderField
        label={`Smoothing (${smoothing ? `${smoothing} cell${smoothing === 1 ? '' : 's'}` : 'off'})`}
        value={smoothing}
        min={0}
        max={MAX_SMOOTHING}
        step={1}
        onStart={() => store.checkpointHistory()}
        onChange={(v) => store.updateSticker(sticker.id, { smoothing: v || undefined })}
        note="Before matching: flattens grain and noise into even areas and snaps soft edges to one side."
      />
      <SliderField
        label={`Remove specks (${speckMm2 > 0 ? `under ${speckMm2.toFixed(2)} mm²` : 'off'})`}
        value={speckMm2}
        min={0}
        max={MAX_SPECK_MM2}
        step={0.02}
        onStart={() => store.checkpointHistory()}
        onChange={(v) => store.updateSticker(sticker.id, { speckMm2: v > 0 ? v : undefined })}
        note={`After matching: color islands smaller than this, and thin seams of an in-between color along edges, join the color around them. Print check flags islands under ${printCheckSpeckMm2(store.nozzleMm).toFixed(2)} mm².`}
      />
      <StickerColorPanel
        result={check}
        sticker={sticker}
        filaments={store.filaments}
        baseFilamentId={store.baseFilamentId}
        scanning={td1.scanning}
        onPick={(filamentId) => store.setStickerSolidFilament(sticker.id, filamentId)}
        onScan={() => void td1.scan({ onAdded: (f) => store.setStickerSolidFilament(sticker.id, f.id) })}
        onCancelScan={td1.cancel}
        tagScanning={tags.scanning}
        onScanTag={() => void tags.scan({ onAdded: (f) => store.setStickerSolidFilament(sticker.id, f.id) })}
        onCancelTagScan={tags.cancel}
        onAddLibrary={(filament) => {
          const f = addLibraryFilament(store, filament)
          if (f) store.setStickerSolidFilament(sticker.id, f.id)
        }}
        myFilaments={store.myFilaments}
        onHelp={() => onHelp('myfilaments')}
        onUseMyFilament={(entry) => {
          const f = addMyFilament(store, entry)
          if (f) {
            store.setStickerSolidFilament(sticker.id, f.id)
            store.setStatus(`${sticker.name} prints in ${f.name}`)
          }
        }}
        onStatus={(message) => store.setStatus(message)}
      />
      <ColorPinsPanel
        result={check}
        sticker={sticker}
        filaments={store.filaments}
        onPin={(from, to) => store.setColorPin(sticker.id, from, to)}
        onClear={() => store.clearColorPins(sticker.id)}
      />
      <More id="colour" names="Detail">
        <SliderField
          label={`Detail (${cellMm.toFixed(2)} mm cells)`}
          value={cellMm}
          min={CELL_MM_MIN}
          max={CELL_MM_MAX}
          step={0.05}
          onStart={() => store.checkpointHistory()}
          onChange={(v) => store.updateSticker(sticker.id, { cellMm: v })}
          note={
            `Size of one printed color cell. New stickers start at half a nozzle line (${defaultCellMm(store.nozzleMm)} mm for the ${store.nozzleMm} mm nozzle set under Printer); smaller gives finer color edges, larger is faster.` +
            (realCell > cellMm + 0.005
              ? ` This sticker is too large for that: its cells are ${realCell.toFixed(2)} mm (at most ${MAX_GRID} cells per side).`
              : '')
          }
        />
      </More>
      </div>
    </>
  )
}

function ImageSection({
  store,
  sticker,
  onHelp,
}: {
  store: AppStore
  sticker: Sticker
  onHelp: OpenHelp
}) {
  const replaceInput = useRef<HTMLInputElement>(null)
  const [editing, setEditing] = useState(false)
  const report = (fallback: string) => (err: unknown) =>
    store.setStatus(err instanceof Error ? err.message : fallback)
  const isText = !!sticker.text
  return (
    <>
      <input
        ref={replaceInput}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void store.replaceStickerImage(sticker.id, file).catch(report('Replace failed'))
          e.target.value = ''
        }}
      />
      {isText && (
        <>
          <TextStickerForm
            key={`${sticker.id}:${JSON.stringify(sticker.text)}`}
            initial={sticker.text}
            submitLabel="Update text"
            onSubmit={(text, css) =>
              store.updateStickerText(sticker.id, text, css).catch(report('Text failed'))
            }
          />
          <p className="hint">
            Updating redraws the text: flips, turns, crop, dropped colors, Drop bg, Drop all white and Flatten are undone.
          </p>
        </>
      )}
      <div className="mode-row">
        <button
          type="button"
          className="btn"
          onClick={() => setEditing(true)}
          title="Crop, rotate, presets, Exposure, Contrast, Warmth and the other sliders, and Drop color, on a large preview"
        >
          Edit image…
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={() => void store.flipSelectedSticker({ horizontal: true })}
        >
          Flip H
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={() => void store.flipSelectedSticker({ vertical: true })}
        >
          Flip V
        </button>
        {!isText && (
          <button type="button" className="btn ghost" onClick={() => replaceInput.current?.click()}>
            Replace image
          </button>
        )}
      </div>
      {!isNeutralAdjust(sticker.adjust) && (
        <div className="adjust-summary">
          <span className="meta">{describeAdjust(sticker.adjust)}</span>
          <button
            type="button"
            className="btn ghost"
            onClick={() => store.updateSticker(sticker.id, { adjust: undefined }, { record: true })}
          >
            Reset adjustments
          </button>
        </div>
      )}
      {editing && (
        <LazyPart>
          <EditImageDialog store={store} sticker={sticker} onClose={() => setEditing(false)} onHelp={onHelp} />
        </LazyPart>
      )}
      <div className="mode-row">
        <button
          type="button"
          className="btn ghost"
          onClick={() => void store.dropBackgroundOnSelected('edges').catch(report('Drop bg failed'))}
          title="Make the light background around the image transparent; white inside it stays"
        >
          Drop bg
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={() => void store.dropBackgroundOnSelected('all').catch(report('Drop all white failed'))}
          title="Make every near-white pixel transparent, including enclosed ones like the inside of an O"
        >
          Drop all white
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={() => void store.flattenColorsOnSelected().catch(report('Flatten failed'))}
          title="Solid colors with hard edges: removes anti-aliasing, so soft edges don't print as an extra color or a see-through fringe. Best for logos and flat art, not photos."
        >
          Flatten
        </button>
        {isText && (
          <button
            type="button"
            className="btn ghost"
            onClick={() => replaceInput.current?.click()}
            title="Use an image instead: it stops being a text sticker"
          >
            Replace with image
          </button>
        )}
      </div>
    </>
  )
}

/**
 * Group with copies: other stickers showing the same image (stamps kept
 * separate, duplicates) can join this one's group afterwards, as if they had
 * been merged when stamped. Every candidate starts ticked.
 */
function GroupWithBar({ store, sticker }: { store: AppStore; sticker: Sticker }) {
  const candidates = useMemo(() => groupCandidates(store.stickers, sticker.id), [store.stickers, sticker.id])
  const [open, setOpen] = useState(false)
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set())
  if (!candidates.length) return null
  const copies = candidates.reduce((n, r) => n + r.members.length, 0)
  const picked = candidates.filter((r) => !skipped.has(r.lead.id))
  if (!open) {
    return (
      <div className="group-bar group-with-bar">
        <span className="meta">
          {copies === 1 ? '1 other sticker uses' : `${copies} other stickers use`} this image.
        </span>
        <div className="mode-row">
          <button type="button" className="btn ghost" onClick={() => setOpen(true)}>
            Group with copies…
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="group-bar group-with-bar">
      <span className="meta">
        Group with these copies. They take this sticker's settings and keep their own place.
      </span>
      {candidates.map((r) => (
        <label key={r.lead.id} className="inline-label">
          <input
            type="checkbox"
            checked={!skipped.has(r.lead.id)}
            onChange={(e) =>
              setSkipped((prev) => {
                const next = new Set(prev)
                if (e.target.checked) next.delete(r.lead.id)
                else next.add(r.lead.id)
                return next
              })
            }
          />
          {r.lead.name}
          {r.members.length > 1 ? ` ×${r.members.length}` : ''}
        </label>
      ))}
      <div className="mode-row">
        <button
          type="button"
          className="btn"
          disabled={!picked.length}
          onClick={() => {
            store.groupStickerWith(
              sticker.id,
              picked.map((r) => r.lead.id),
            )
            setOpen(false)
          }}
        >
          Group
        </button>
        <button type="button" className="btn ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  )
}
