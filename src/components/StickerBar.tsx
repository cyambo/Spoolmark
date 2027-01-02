import { alignedRotation, modelUpAxis } from '../lib/stickerFrame'
import { useRef, useState } from 'react'
import type { BufferGeometry } from 'three'
import type { AppStore } from '../hooks/useAppStore'
import { usePosterizedImage } from '../hooks/usePosterizedImage'
import { buildDirectionForStore } from '../hooks/useStickerCheck'
import { resolveObjectFilament } from '../lib/objectFilament'
import { stickerMatchThicknessMm } from '../lib/stickerFrame'
import { linkedSize, SIZE_MAX, SIZE_MIN, wrapRotation } from '../lib/stickerSize'
import type { Sticker } from '../types'
import { SliderField, StepperNumber, WidthHeightFields } from './sidebar/ui'
import { MOD_KEY } from './sidebar/uiState'

/**
 * The selected sticker's everyday controls (applied to the whole selection), in a line under the menus:
 * its preview, Move, Duplicate, size, rotation and position, with its name on a tab below.
 */
export function StickerBar({
  store,
  sticker,
  geometry,
}: {
  store: AppStore
  sticker: Sticker
  /** The loaded model's prepared geometry, or null. */
  geometry: BufferGeometry | null
}) {
  // The same arguments as the sticker list's row, so the two previews match.
  const thumb = usePosterizedImage(
    sticker.imageDataUrl,
    store.filaments,
    sticker.maxColors,
    true,
    resolveObjectFilament(store.filaments, store.baseFilamentId),
    stickerMatchThicknessMm(sticker),
    {
      stickers: store.stickers,
      stickerId: sticker.id,
      baseGeometry: geometry,
      print: buildDirectionForStore(store).print,
    },
  )
  /** When on, width and height stay proportional (equal when square). */
  const [lockAspect, setLockAspect] = useState(true)
  const record = () => store.checkpointHistory()
  /** One undo step per press of a position arrow, however long it is held. */
  const recordMove = useRef(true)
  // Shown from upright, as placing it would set it: the stored angle is measured
  // from a direction on the surface that lies sideways on some walls.
  const upright = alignedRotation(sticker.normal, modelUpAxis(store.modelKind))
  const deg = (wrapRotation(sticker.rotation - upright) * 180) / Math.PI
  const rotate = (next: number) =>
    store.updateSticker(sticker.id, { rotation: wrapRotation(upright + (next * Math.PI) / 180) })
  const step = (by: number) => {
    record()
    rotate(deg + by)
  }
  return (
    <div className="sticker-bar-wrap">
      <fieldset
        className="plain-fieldset sticker-bar"
        aria-label="Selected sticker"
        // With several selected, each control shows the last one clicked.
        disabled={!!sticker.locked}
      >
        <img className={`sticker-bar-thumb ${sticker.hidden ? 'is-hidden' : ''}`} src={thumb} alt="" />
        <div className="sticker-bar-clip">
          <div className="sticker-bar-sections">
            <div className="sticker-bar-actions">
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
              <button
                type="button"
                className={`btn ghost ${store.autoAlign ? 'toggled' : ''}`}
                aria-pressed={store.autoAlign}
                onClick={() => store.setAutoAlign(!store.autoAlign)}
                title={
                  store.autoAlign
                    ? 'Auto align is on: moving a sticker onto a wall stands it upright'
                    : 'Auto align is off: a moved sticker only turns as the surface does'
                }
              >
                Auto align
              </button>
            </div>
            <WidthHeightFields
              width={sticker.width}
              height={sticker.height}
              min={SIZE_MIN}
              max={SIZE_MAX}
              step={0.5}
              unit="mm"
              compact
              locked={lockAspect}
              onToggleLock={() => setLockAspect((v) => !v)}
              onStart={record}
              onChange={(next, axis) =>
                store.updateSticker(
                  sticker.id,
                  lockAspect ? linkedSize(next, sticker.width, sticker.height, axis) : { [axis]: next },
                )
              }
            />
            <div className="sticker-bar-rotate">
              <SliderField
                label="↻"
                ariaName="Rotate (°)"
                value={Math.round(deg)}
                min={-180}
                max={180}
                step={1}
                onStart={record}
                onChange={rotate}
              />
              <button type="button" className="btn ghost" title="Turn 15° (,)" onClick={() => step(-15)}>
                −15°
              </button>
              <button type="button" className="btn ghost" title="Turn 15° (.)" onClick={() => step(15)}>
                +15°
              </button>
            </div>
            <div className="sticker-bar-position" role="group" aria-label="Sticker position">
              {(['X', 'Y', 'Z'] as const).map((axis, i) => (
                <label key={axis}>
                  <span>{axis}</span>
                  <StepperNumber
                    label={`${axis} position (mm)`}
                    value={Math.round(sticker.position[i]! * 100) / 100}
                    min={-Infinity}
                    max={Infinity}
                    applyOnCommit
                    onStart={() => {
                      recordMove.current = true
                    }}
                    onChange={(v) => {
                      const next: [number, number, number] = [...sticker.position]
                      next[i] = v
                      const moved = store.positionSticker(sticker.id, next, { record: recordMove.current })
                      if (moved) recordMove.current = false
                    }}
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
      </fieldset>
      <div className="sticker-bar-name" title={sticker.name}>
        {store.selectedStickerIds.length > 1
          ? `${sticker.name} + ${store.selectedStickerIds.length - 1} more`
          : sticker.name}
      </div>
    </div>
  )
}
