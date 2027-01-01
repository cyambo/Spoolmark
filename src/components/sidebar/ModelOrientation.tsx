import { useState } from 'react'
import type * as THREE from 'three'
import type { AppStore } from '../../hooks/useAppStore'
import { stickerFaceSamples } from '../../hooks/useStickerCheck'
import { resolveObjectFilament } from '../../lib/objectFilament'
import { autoOrient, describeUp, type Vec3 } from '../../lib/printOrientation'
import { StepperNumber } from './ui'

/** Which way up the model prints: as in the file, turned for the stickers, or a chosen face down. */
export function ModelOrientation({
  store,
  geometry,
}: {
  store: AppStore
  geometry: THREE.BufferGeometry
}) {
  const objectFilament = resolveObjectFilament(store.filaments, store.baseFilamentId)
  const [orienting, setOrienting] = useState(false)
  /** What Auto last said, shown while the orientation it describes still holds. */
  const [note, setNote] = useState<{ text: string; up: Vec3 | null } | null>(null)
  /** Turn the print so the stickers print best (mixes facing up, nothing facing down). */
  const doAutoOrient = async () => {
    if (!geometry) return
    setOrienting(true)
    try {
      setNote(null)
      store.setStatus('Finding the best way up for the stickers…')
      const samples = await stickerFaceSamples({
        stickers: store.stickers,
        geometry,
        filaments: store.filaments,
        objectFilament,
        layeredMixes: store.slicerTarget !== 'prusa',
      })
      const result = autoOrient({
        geometry,
        samples,
        stickerNormals: store.stickers.map((s) => s.normal as Vec3),
        current: store.printUp,
      })
      const pct = (x: number) => `${Math.round(x * 100)}%`
      const bed = result.smallBedContact
        ? ' · little of the model touches the bed this way: it may need supports, a brim or a raft'
        : ''
      /** Say it here as well: the status line is only in Help › Show logs…. */
      const report = (text: string, up: Vec3 | null) => {
        store.setStatus(text)
        setNote({ text, up })
      }
      if (result.unchanged) {
        report(`Auto orient: the current way up already suits the stickers best${bed}`, store.printUp)
        return
      }
      const isFile = Math.abs(result.up[2] - 1) < 1e-6
      const up = isFile ? null : result.up
      store.setPrintUp(up)
      const down = result.downShare > 0 ? ` · ${pct(result.downShare)} faces down` : ''
      report(
        `Auto orient: ${describeUp(result.up)} now faces up · ${pct(result.mixedUpShare)} of mixed colors face up${down}${bed} — check strength and supports in the slicer`,
        up,
      )
    } catch (err) {
      store.notify(err instanceof Error ? err.message : 'Auto orient failed')
    } finally {
      setOrienting(false)
    }
  }

  return (
    <div className="model-orientation" role="group" aria-label="Orientation">
      <span className="hint">Orientation</span>
      <div className="mode-row">
        <button
          type="button"
          className={store.printUp ? 'btn ghost' : 'btn ghost toggled'}
          aria-pressed={!store.printUp}
          onClick={() => store.setPrintUp(null)}
          title="Print the way up the file is (its +Z up)"
        >
          Default
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={!store.stickers.length || orienting}
          onClick={doAutoOrient}
          title="Turn the print so the stickers print best. Needs a sticker."
        >
          {orienting ? 'Orienting…' : 'Auto'}
        </button>
        <button
          type="button"
          className={store.facePick ? 'btn ghost toggled' : 'btn ghost'}
          aria-pressed={store.facePick}
          onClick={() => (store.facePick ? store.cancelFacePick() : store.beginFacePick())}
          title="Click the face of the model that goes on the bed"
        >
          Lay Face On Bed
        </button>
      </div>
      <div className="model-scale-row">
        <label className="hint" htmlFor="model-rotation">
          Rotation (°)
        </label>
        <StepperNumber
          id="model-rotation"
          label="Rotation (°)"
          value={Math.round(store.printSpin * 10) / 10}
          min={-180}
          max={180}
          slider={{ min: -180, max: 180, step: 1 }}
          onChange={store.setPrintSpin}
        />
        <button
          type="button"
          className="btn ghost"
          disabled={!store.printSpin}
          onClick={() => store.setPrintSpin(0)}
          title="Back to 0°"
          aria-label="Reset rotation"
        >
          Reset
        </button>
      </div>
      {store.facePick ? (
        <p className="hint" role="status">
          Click the face of the model that goes on the bed. Esc cancels.
        </p>
      ) : (
        note &&
        String(note.up) === String(store.printUp) && (
          <p className="hint" role="status">
            {note.text}
          </p>
        )
      )}
    </div>
  )
}
