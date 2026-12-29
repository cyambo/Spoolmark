import { useState } from 'react'
import * as THREE from 'three'
import type { AppStore } from '../../hooks/useAppStore'
import { stickerFaceSamples } from '../../hooks/useStickerCheck'
import { autoOrient, describeUp, type Vec3 } from '../../lib/printOrientation'
import type { Filament } from '../../types'
import { ExportActions } from './ExportActions'
import { Panel, type OpenHelp } from './ui'

export function ExportPanel({
  store,
  geometry,
  objectFilament,
  onHelp,
}: {
  store: AppStore
  geometry: THREE.BufferGeometry | null
  objectFilament: Filament | null
  onHelp: OpenHelp
}) {
  const [exporting, setExporting] = useState(false)
  const [orienting, setOrienting] = useState(false)
  /** Turn the print so the stickers print best (mixes facing up, nothing facing down). */
  const doAutoOrient = async () => {
    if (!geometry) return
    setOrienting(true)
    try {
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
      if (result.unchanged) {
        store.setStatus(`Auto orient: the current way up already suits the stickers best${bed}`)
        return
      }
      const isFile = Math.abs(result.up[2] - 1) < 1e-6
      store.setPrintUp(isFile ? null : result.up)
      const down = result.downShare > 0 ? ` · ${pct(result.downShare)} faces down` : ''
      store.setStatus(
        `Auto orient: ${describeUp(result.up)} now faces up · ${pct(result.mixedUpShare)} of mixed colors face up${down}${bed} — check strength and supports in the slicer`,
      )
    } catch (err) {
      store.setStatus(err instanceof Error ? err.message : 'Auto orient failed')
    } finally {
      setOrienting(false)
    }
  }

  return (
    <Panel title="Export" help="export" onHelp={onHelp} className="export">
      <div className="print-orientation" role="group" aria-label="Print orientation">
        <h3>Print orientation</h3>
        <div className="print-up">
          <span>
            {store.printUp
              ? `Turned: ${describeUp(store.printUp)} is up`
              : 'As in the file (+Z is up)'}
          </span>
          <button
            type="button"
            className="btn ghost"
            disabled={!geometry}
            onClick={() => store.setPrintUp(store.printUp)}
            title="Turn the view to show the model as it sits on the bed"
          >
            View
          </button>
          {store.printUp && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => store.setPrintUp(null)}
              title="Go back to the file's own way up"
            >
              Reset
            </button>
          )}
        </div>
        <p className="hint">Turn it:</p>
        <button
          type="button"
          className="btn ghost"
          disabled={!geometry || !store.stickers.length || orienting || exporting}
          onClick={doAutoOrient}
          title="Turn the print so the stickers print best: mixed colors up, as little as possible facing down"
        >
          {orienting ? 'Orienting…' : 'Auto orient for stickers'}
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={!geometry || !store.selectedSticker}
          onClick={() => store.selectedSticker && store.turnStickerUp(store.selectedSticker.id)}
          title="Turn the print so the selected sticker faces up"
        >
          Selected sticker up
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={!geometry}
          onClick={() => (store.facePick ? store.cancelFacePick() : store.beginFacePick())}
          title="Click the face of the model that goes on the bed"
        >
          {store.facePick ? 'Cancel picking' : 'Place face on bed…'}
        </button>
        {store.facePick && (
          <p className="hint" role="status">
            Click the face of the model that goes on the bed. Esc cancels.
          </p>
        )}
        {store.printUp && (
          <p className="hint warn" role="note">
            Check strength, supports and bed adhesion in the slicer.
          </p>
        )}
      </div>
      <ExportActions
        store={store}
        geometry={geometry}
        objectFilament={objectFilament}
        exporting={exporting}
        setExporting={setExporting}
      />
    </Panel>
  )
}
