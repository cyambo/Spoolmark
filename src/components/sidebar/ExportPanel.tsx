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
      <p className="hint">Print orientation</p>
      <div className="mode-row" role="group" aria-label="Print orientation">
        <button
          type="button"
          className="btn ghost"
          disabled={!geometry || !store.stickers.length || orienting || exporting}
          onClick={doAutoOrient}
        >
          {orienting ? 'Orienting…' : 'Auto orient'}
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={!geometry}
          onClick={() => store.setPrintUp(store.printUp)}
        >
          Show on bed
        </button>
        {store.printUp && (
          <button type="button" className="btn ghost" onClick={() => store.setPrintUp(null)}>
            Use file orientation
          </button>
        )}
      </div>
      <div className="mode-row" role="group" aria-label="Choose the way up">
        <button
          type="button"
          className="btn ghost"
          disabled={!geometry}
          onClick={() => (store.facePick ? store.cancelFacePick() : store.beginFacePick())}
        >
          {store.facePick ? 'Cancel picking' : 'Place face on bed…'}
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={!geometry || !store.selectedSticker}
          onClick={() => store.selectedSticker && store.turnStickerUp(store.selectedSticker.id)}
          title="Turn the print so the selected sticker faces up"
        >
          Sticker up
        </button>
      </div>
      {store.facePick && (
        <p className="hint" role="status">
          Click the face of the model that goes on the bed. Esc cancels.
        </p>
      )}
      <p className="hint">
        {store.printUp
          ? `The 3MF is turned so ${describeUp(store.printUp)} faces up.`
          : 'The 3MF prints the way up the file is (its +Z up).'}{' '}
        Auto orient turns it so the stickers print best: mixed colors facing up, nothing facing
        down.
      </p>
      {store.printUp && (
        <p className="hint warn" role="note">
          Turned for the stickers only. It may not be the best way up for strength, supports or bed
          adhesion: check it in the slicer before printing.
        </p>
      )}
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
