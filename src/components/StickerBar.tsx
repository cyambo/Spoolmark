import { useState } from 'react'
import type { AppStore } from '../hooks/useAppStore'
import { linkedSize, SIZE_MAX, SIZE_MIN, wrapRotation } from '../lib/stickerSize'
import type { Sticker } from '../types'
import { SliderField, WidthHeightFields } from './sidebar/ui'
import { MOD_KEY } from './sidebar/uiState'

/**
 * The selected sticker's everyday controls, in a line under the menus:
 * Move, Duplicate, size and rotation.
 */
export function StickerBar({ store, sticker }: { store: AppStore; sticker: Sticker }) {
  /** When on, width and height stay proportional (equal when square). */
  const [lockAspect, setLockAspect] = useState(true)
  const record = () => store.checkpointHistory()
  const deg = (sticker.rotation * 180) / Math.PI
  const rotate = (next: number) =>
    store.updateSticker(sticker.id, { rotation: wrapRotation((next * Math.PI) / 180) })
  const step = (by: number) => {
    record()
    rotate(deg + by)
  }
  return (
    <fieldset
      className="plain-fieldset sticker-bar"
      aria-label="Selected sticker"
      disabled={!!sticker.locked}
    >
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
      </div>
      <button type="button" className="btn ghost" title="Turn 15° (,)" onClick={() => step(-15)}>
        −15°
      </button>
      <button type="button" className="btn ghost" title="Turn 15° (.)" onClick={() => step(15)}>
        +15°
      </button>
    </fieldset>
  )
}
