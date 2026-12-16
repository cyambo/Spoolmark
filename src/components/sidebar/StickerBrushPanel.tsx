import * as THREE from 'three'
import type { AppStore } from '../../hooks/useAppStore'
import { defaultStickerSize } from '../../lib/loadModelGeometry'
import { BRUSH_MAX_MM, BRUSH_MIN_MM } from '../../lib/stickerBrush'
import { RotationControl, SliderField } from './ui'

/**
 * Sticker mode's brush: Size and Rotate change the preview under the cursor
 * and every stamp after it.
 */
export function StickerBrushPanel({
  store,
  geometry,
}: {
  store: AppStore
  geometry: THREE.BufferGeometry | null
}) {
  const autoSize = defaultStickerSize(geometry)
  const size = store.brush.size ?? autoSize
  const image = store.stampTemplate?.imageDataUrl ?? store.pendingImage
  const sliderMax = Math.max(BRUSH_MIN_MM + 1, Math.min(BRUSH_MAX_MM, Math.ceil(autoSize * 5)))
  return (
    <div className="brush-panel">
      <div className="brush-head">
        {image && <img className="brush-preview" src={image} alt="" />}
        <div>
          <strong>Sticker mode</strong>
          <p className="meta">
            Click to stamp, as many times as you like. Drag to turn the model. Resize with
            Alt+scroll or <kbd>[</kbd> <kbd>]</kbd>; turn 15° with <kbd>,</kbd> <kbd>.</kbd>.
            Esc when done.
          </p>
        </div>
      </div>
      <SliderField
        label="Size (mm)"
        value={size}
        min={BRUSH_MIN_MM}
        max={Math.max(sliderMax, size)}
        step={0.5}
        onChange={(v) => store.setBrush({ size: v })}
      />
      <RotationControl
        label="Rotate (°)"
        deg={store.brush.spinDeg}
        onChange={(deg) => store.setBrush({ spinDeg: deg })}
      />
      <div className="inline-label">
        <button
          type="button"
          className={`chip ${store.brush.wrapBack ? '' : 'on'}`}
          aria-pressed={!store.brush.wrapBack}
          onClick={() => store.setBrush({ wrapBack: !store.brush.wrapBack })}
          title="New stamps stop where the surface turns away, and at the rim of a hollow, instead of wrapping round onto the back"
        >
          Don't wrap to back
        </button>
      </div>
      <span className="meta">
        {store.brush.wrapBack
          ? 'Off — a stamp bigger than the part wraps round it and laps over itself, each lap a shell higher.'
          : 'On — a stamp bigger than the part is trimmed where the surface turns away, and at the rim of a hollow.'}
      </span>
      {store.stampGrouping === 'ask' ? (
        <span className="meta">
          When you finish, the view asks whether to merge the stamps into one group.
        </span>
      ) : (
        <div className="inline-label">
          <span className="meta">
            Stamps are{' '}
            {store.stampGrouping === 'merge' ? 'merged into one group' : 'kept separate'} when you
            finish.
          </span>
          <button type="button" className="btn ghost" onClick={() => store.setStampGrouping('ask')}>
            Ask each time
          </button>
        </div>
      )}
    </div>
  )
}
