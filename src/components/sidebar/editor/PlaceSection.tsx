import { useState } from 'react'
import type { AppStore } from '../../../hooks/useAppStore'
import { linkedSize, SIZE_MAX, SIZE_MIN, wrapRotation } from '../../../lib/stickerSize'
import type { Sticker } from '../../../types'
import { RotationControl, Section, SliderField, type OpenHelp } from '../ui'
import { MOD_KEY } from '../uiState'

export function PlaceSection({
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
          title="Move: click the model where it should go (R)"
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
      <div className="inline-label">
        <span>Size</span>
        <button
          type="button"
          className={`chip ${lockAspect ? 'on' : ''}`}
          aria-pressed={lockAspect}
          title={
            lockAspect
              ? 'Width and height are locked — change either to scale both'
              : 'Lock width and height to the same aspect'
          }
          onClick={() => setLockAspect((v) => !v)}
        >
          {lockAspect ? 'Aspect locked' : 'Lock aspect'}
        </button>
      </div>
      <SliderField
        label="Width (mm)"
        value={sticker.width}
        min={SIZE_MIN}
        max={SIZE_MAX}
        step={0.5}
        onStart={record}
        onChange={(v) => setSize(v, 'width')}
      />
      <SliderField
        label="Height (mm)"
        value={sticker.height}
        min={SIZE_MIN}
        max={SIZE_MAX}
        step={0.5}
        onStart={record}
        onChange={(v) => setSize(v, 'height')}
        note={
          <>
            Before wrapping round curves. <kbd>[</kbd> <kbd>]</kbd> resize the selected sticker.
          </>
        }
      />
      <RotationControl
        label="Rotate (°)"
        deg={(sticker.rotation * 180) / Math.PI}
        onStart={record}
        onChange={(deg) =>
          store.updateSticker(sticker.id, { rotation: wrapRotation((deg * Math.PI) / 180) })
        }
      />
    </Section>
  )
}
