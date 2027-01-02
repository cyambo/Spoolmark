import type { AppStore } from '../../hooks/useAppStore'
import { AREA_BRUSH_MAX_MM, AREA_BRUSH_MIN_MM } from '../../lib/paintArea'
import { FILL_ANGLE_MAX_DEG, FILL_ANGLE_MIN_DEG } from '../../lib/surfaceFill'
import { SliderField } from './ui'

/** Brush and fill, for the model's color or for where the selected sticker may print. */
export function PaintPanel({ store }: { store: AppStore }) {
  const tool = store.paintTool
  const sticker = store.selectedSticker
  if (!tool || (tool.target === 'area' && !sticker)) return null
  const model = tool.target === 'model'
  const painted = model ? store.paint.length > 0 : !!sticker?.area?.length
  const chip = (on: boolean, label: string, onClick: () => void) => (
    <button key={label} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={onClick}>
      {label}
    </button>
  )
  return (
    <div className="brush-panel">
      <div className="brush-head">
        <div>
          <strong>{model ? 'Paint model' : 'Paint area'}</strong>
          <p className="meta">
            {tool.mode !== 'fill'
              ? 'Drag on the model to paint'
              : tool.loopEdge
                ? 'Move to a side of the loop and click to fill it'
                : 'Click the highlighted area to fill it, or double-click an edge to pick its loop'}
            {model ? '. ' : ` where ${sticker!.name} may print. `}
            Alt+scroll changes the {tool.mode === 'fill' ? 'edge angle' : 'brush size'}. Drag off the
            model to turn it. {tool.loopEdge ? 'Esc drops the loop.' : 'Esc when done.'}
          </p>
        </div>
      </div>
      {model && (
        <div className="row-wrap" role="group" aria-label="Paint with">
          {store.filaments.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`paint-swatch ${!tool.erase && tool.filamentId === f.id ? 'on' : ''}`}
              style={{ background: f.color }}
              aria-pressed={!tool.erase && tool.filamentId === f.id}
              aria-label={f.name}
              title={f.name}
              onClick={() => store.updatePaintTool({ filamentId: f.id, erase: false })}
            />
          ))}
        </div>
      )}
      <div className="row-wrap" role="group" aria-label="Tool">
        {chip(tool.mode === 'brush', 'Brush', () => store.updatePaintTool({ mode: 'brush' }))}
        {chip(tool.mode === 'fill', 'Fill', () => store.updatePaintTool({ mode: 'fill' }))}
        {tool.mode === 'fill' && chip(tool.wireframe, 'Wireframe', () => store.updatePaintTool({ wireframe: !tool.wireframe }))}
      </div>
      {tool.mode === 'fill' ? (
        <SliderField
          label="Edge angle (°)"
          value={tool.fillDeg}
          min={FILL_ANGLE_MIN_DEG}
          max={FILL_ANGLE_MAX_DEG}
          step={1}
          onChange={(fillDeg) => store.updatePaintTool({ fillDeg })}
        />
      ) : (
        <SliderField
          label="Brush radius (mm)"
          value={tool.radiusMm}
          min={AREA_BRUSH_MIN_MM}
          max={AREA_BRUSH_MAX_MM}
          step={0.5}
          onChange={(radiusMm) => store.updatePaintTool({ radiusMm })}
        />
      )}
      <div className="row-wrap" role="group" aria-label="Paint or erase">
        {chip(!tool.erase, 'Paint', () => store.updatePaintTool({ erase: false }))}
        {chip(tool.erase, 'Erase', () => store.updatePaintTool({ erase: true }))}
      </div>
      <div className="inline-label">
        <button
          type="button"
          className="btn ghost"
          disabled={!painted}
          onClick={() => (model ? store.clearModelPaint() : store.clearPaintedArea(sticker!.id))}
        >
          {model ? 'Clear paint' : 'Clear area'}
        </button>
        <button type="button" className="btn" onClick={store.stopPaint}>
          Done
        </button>
      </div>
      {!model && !painted && <span className="meta">Nothing painted: the whole sticker prints.</span>}
    </div>
  )
}
