import * as THREE from 'three'
import type { AppStore } from '../../hooks/useAppStore'
import type { StickerCheck } from '../../hooks/useStickerCheck'
import type { Filament, Sticker } from '../../types'
import { PrintCheckPanel } from './ColourPanels'
import type { Td1Scan } from './filamentActions'
import type { OpenHelp } from './ui'
import { PlaceSection } from './editor/PlaceSection'
import { SurfaceSection } from './editor/SurfaceSection'
import { HeightSection } from './editor/HeightSection'
import { ColourSection } from './editor/ColourSection'
import { ImageSection } from './editor/ImageSection'

/** The selected sticker's settings, in the order you work: place, surface, height, colour, image. */
export function StickerEditor({
  store,
  sticker,
  geometry,
  objectFilament,
  check,
  copies,
  td1,
  onHelp,
}: {
  store: AppStore
  sticker: Sticker
  geometry: THREE.BufferGeometry | null
  objectFilament: Filament | null
  check: StickerCheck | null
  /** Copies in the sticker's group (1 when on its own). */
  copies: number
  /** The app's TD-1 scanner, for Change colour… */
  td1: Td1Scan
  onHelp: OpenHelp
}) {
  const locked = !!sticker.locked
  const id = sticker.id
  const record = () => store.checkpointHistory()
  const update = (patch: Partial<Sticker>) => store.updateSticker(id, patch)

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
      <label>
        Name
        <input
          value={sticker.name}
          onFocus={record}
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>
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
        <SurfaceSection store={store} sticker={sticker} geometry={geometry} onHelp={onHelp} />
        <HeightSection store={store} sticker={sticker} check={check} onHelp={onHelp} />
        <ColourSection
          store={store}
          sticker={sticker}
          geometry={geometry}
          objectFilament={objectFilament}
          check={check}
          td1={td1}
          onHelp={onHelp}
        />
        <ImageSection store={store} sticker={sticker} onHelp={onHelp} />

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
