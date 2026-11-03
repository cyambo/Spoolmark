import type { Sticker, StickerMode } from '../types'

const MODES: { id: StickerMode; label: string }[] = [
  { id: 'color', label: 'Color' },
  { id: 'raise', label: 'Raise' },
  { id: 'recess', label: 'Lower' },
  { id: 'combined', label: 'Combined' },
]

export function StickerEditor({
  sticker,
  paletteCount,
  previewUrl,
  recipeNote,
  previewBusy,
  coverage,
  onChange,
  onDelete,
}: {
  sticker: Sticker
  paletteCount: number
  previewUrl: string | null
  recipeNote: string | null
  previewBusy: boolean
  coverage: number | null
  onChange: (patch: Partial<Sticker>) => void
  onDelete: () => void
}) {
  const stacked = (sticker.matchMode ?? 'stack') === 'stack'

  return (
    <div className="sticker-editor">
      <div className="preview-pair">
        <figure>
          <img src={sticker.imageDataUrl} alt="" />
          <figcaption>Original</figcaption>
        </figure>
        <figure>
          <img src={previewUrl ?? sticker.imageDataUrl} alt="" className={previewBusy ? 'dim' : ''} />
          <figcaption>{stacked ? 'Print preview' : 'Nearest colors'}</figcaption>
        </figure>
      </div>
      {stacked && recipeNote && <p className="recipe">{recipeNote}</p>}

      <label>
        Name
        <input value={sticker.name} onChange={(e) => onChange({ name: e.target.value })} />
      </label>

      <div className="mode-row" role="group" aria-label="Sticker style">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`chip ${sticker.mode === m.id ? 'on' : ''}`}
            onClick={() => onChange({ mode: m.id })}
          >
            {m.label}
          </button>
        ))}
      </div>

      <label>
        Width {sticker.width.toFixed(1)}
        <input
          type="range"
          min={2}
          max={80}
          step={0.5}
          value={sticker.width}
          onChange={(e) => onChange({ width: Number(e.target.value) })}
        />
      </label>
      <label>
        Height {sticker.height.toFixed(1)}
        <input
          type="range"
          min={2}
          max={80}
          step={0.5}
          value={sticker.height}
          onChange={(e) => onChange({ height: Number(e.target.value) })}
        />
      </label>
      <label>
        Rotation {Math.round((sticker.rotation * 180) / Math.PI)}°
        <input
          type="range"
          min={-Math.PI}
          max={Math.PI}
          step={0.01}
          value={sticker.rotation}
          onChange={(e) => onChange({ rotation: Number(e.target.value) })}
        />
      </label>
      <label>
        Wrap {Math.round(sticker.wrapDeg ?? 80)}°
        <input
          type="range"
          min={30}
          max={160}
          step={5}
          value={sticker.wrapDeg ?? 80}
          onChange={(e) => onChange({ wrapDeg: Number(e.target.value) })}
        />
      </label>
      <label>
        Projection {sticker.projectRes ?? 20}
        <input
          type="range"
          min={8}
          max={36}
          step={2}
          value={sticker.projectRes ?? 20}
          onChange={(e) => onChange({ projectRes: Number(e.target.value) })}
        />
      </label>
      {coverage != null && (
        <p className="hint">
          Projects onto {Math.round(coverage * 100)}% of this pose. Raise / lower follow the surface
          normals.
        </p>
      )}

      {(sticker.mode === 'raise' || sticker.mode === 'combined') && (
        <label>
          Raise {sticker.raiseMm.toFixed(2)} mm
          <input
            type="range"
            min={0.1}
            max={3}
            step={0.05}
            value={sticker.raiseMm}
            onChange={(e) => onChange({ raiseMm: Number(e.target.value) })}
          />
        </label>
      )}
      {(sticker.mode === 'raise' || sticker.mode === 'combined') && (
        <p className="hint">Preview sits on the surface. Raise height is used on export.</p>
      )}
      {(sticker.mode === 'recess' || sticker.mode === 'combined') && (
        <p className="hint">Lower boolean-cuts a pocket into the model.</p>
      )}
      {(sticker.mode === 'recess' || sticker.mode === 'combined') && (
        <label>
          Lower {sticker.recessMm.toFixed(2)} mm
          <input
            type="range"
            min={0.1}
            max={3}
            step={0.05}
            value={sticker.recessMm}
            onChange={(e) => onChange({ recessMm: Number(e.target.value) })}
          />
        </label>
      )}

      <div className="mode-row" role="group" aria-label="Color matching">
        <button
          type="button"
          className={`chip ${!stacked ? 'on' : ''}`}
          onClick={() => onChange({ matchMode: 'nearest' })}
        >
          Nearest
        </button>
        <button
          type="button"
          className={`chip ${stacked ? 'on' : ''}`}
          onClick={() => onChange({ matchMode: 'stack' })}
        >
          TD stack
        </button>
      </div>

      {stacked ? (
        <>
          <label>
            Layer height {(sticker.layerHeightMm ?? 0.08).toFixed(2)} mm
            <input
              type="range"
              min={0.04}
              max={0.2}
              step={0.02}
              value={sticker.layerHeightMm ?? 0.08}
              onChange={(e) => onChange({ layerHeightMm: Number(e.target.value) })}
            />
          </label>
          <label>
            Max layers {sticker.maxLayers ?? 8}
            <input
              type="range"
              min={1}
              max={12}
              step={1}
              value={sticker.maxLayers ?? 8}
              onChange={(e) => onChange({ maxLayers: Number(e.target.value) })}
            />
          </label>
          <div className="mode-row" role="group" aria-label="Lighting">
            <button
              type="button"
              className={`chip ${(sticker.lighting ?? 'front') === 'front' ? 'on' : ''}`}
              onClick={() => onChange({ lighting: 'front' })}
            >
              Front-lit
            </button>
            <button
              type="button"
              className={`chip ${sticker.lighting === 'back' ? 'on' : ''}`}
              onClick={() => onChange({ lighting: 'back' })}
            >
              Backlit
            </button>
          </div>
          <p className="hint">
            HueForge TD: T = 0.05^(thickness/TD). Front-lit uses a T² round-trip so one measured TD
            still matches a print you look at.
          </p>
        </>
      ) : (
        <label>
          Max colors {sticker.maxColors}
          <input
            type="range"
            min={1}
            max={Math.max(1, paletteCount)}
            step={1}
            value={sticker.maxColors}
            onChange={(e) => onChange({ maxColors: Number(e.target.value) })}
          />
        </label>
      )}

      <button type="button" className="btn ghost danger" onClick={onDelete}>
        Delete sticker
      </button>
    </div>
  )
}
