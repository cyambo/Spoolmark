import type { AppStore } from '../../hooks/useAppStore'
import { AREA_BRUSH_MAX_MM, AREA_BRUSH_MIN_MM } from '../../lib/paintArea'
import { SliderField } from './ui'

/** The area brush: paint on the model where the selected sticker may print. */
export function AreaPaintPanel({ store }: { store: AppStore }) {
  const paint = store.areaPaint
  const sticker = store.selectedSticker
  if (!paint || !sticker) return null
  return (
    <div className="brush-panel">
      <div className="brush-head">
        <div>
          <strong>Paint area</strong>
          <p className="meta">
            Drag on the model to paint where {sticker.name} may print. Drag off the model to turn
            it. Esc when done.
          </p>
        </div>
      </div>
      <SliderField
        label="Brush radius (mm)"
        value={paint.radiusMm}
        min={AREA_BRUSH_MIN_MM}
        max={AREA_BRUSH_MAX_MM}
        step={0.5}
        onChange={(radiusMm) => store.setAreaBrush({ radiusMm })}
      />
      <div className="inline-label" role="group" aria-label="Brush">
        {[false, true].map((erase) => (
          <button
            key={String(erase)}
            type="button"
            className={`chip ${paint.erase === erase ? 'on' : ''}`}
            aria-pressed={paint.erase === erase}
            onClick={() => store.setAreaBrush({ erase })}
          >
            {erase ? 'Erase' : 'Paint'}
          </button>
        ))}
      </div>
      <div className="inline-label">
        <button
          type="button"
          className="btn ghost"
          disabled={!sticker.area?.length}
          onClick={() => store.clearPaintedArea(sticker.id)}
        >
          Clear area
        </button>
        <button type="button" className="btn" onClick={store.stopAreaPaint}>
          Done
        </button>
      </div>
      {!sticker.area?.length && <span className="meta">Nothing painted: the whole sticker prints.</span>}
    </div>
  )
}
