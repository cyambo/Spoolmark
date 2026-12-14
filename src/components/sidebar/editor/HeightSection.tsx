import type { AppStore } from '../../../hooks/useAppStore'
import type { StickerCheck } from '../../../hooks/useStickerCheck'
import {
  MAX_THICKNESS_MM,
  MIN_THICKNESS_MM,
  stickerInsetMm,
  stickerThicknessMm,
  thicknessPatch,
} from '../../../lib/stickerFrame'
import { MAX_CHAMFER_MM, stickerChamferMm } from '../../../lib/stickerChamferGeometry'
import type { Sticker, StickerMode } from '../../../types'
import { More, Reason, Section, SliderField, type OpenHelp } from '../ui'

const MODES: { id: StickerMode; label: string; title: string }[] = [
  { id: 'raise', label: 'On top', title: 'Stands on the surface, as thick as Thickness' },
  { id: 'inset', label: 'Flush', title: 'Sunk into the model so its top is level with the surface (3MF)' },
]

export function HeightSection({
  store,
  sticker,
  check,
  onHelp,
}: {
  store: AppStore
  sticker: Sticker
  check: StickerCheck | null
  onHelp: OpenHelp
}) {
  const flush = sticker.mode === 'inset'
  const record = () => store.checkpointHistory()
  const chamfer = stickerChamferMm(sticker)
  const levelTopReason = flush
    ? 'Flush stickers are already level with the surface.'
    : check && !check.overLower && !sticker.levelTop
      ? 'Nothing under this sticker: it only matters where it lies over a lower sticker.'
      : null
  return (
    <Section id="height" title="Height" help="height" onHelp={onHelp}>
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
          min={0.2}
          max={2}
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
    </Section>
  )
}
