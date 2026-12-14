import { useMemo } from 'react'
import * as THREE from 'three'
import type { AppStore } from '../../../hooks/useAppStore'
import type { StickerCheck } from '../../../hooks/useStickerCheck'
import { buildFilamentMixPalette } from '../../../lib/color'
import { stickerMatchThicknessMm } from '../../../lib/stickerFrame'
import { DEFAULT_CELL_MM, MAX_GRID, stickerProjectionRes } from '../../../lib/stickerProjection'
import type { Filament, Sticker } from '../../../types'
import { ColorPinsPanel, PosterizePreview, StickerColorPanel } from '../ColourPanels'
import { addLibraryFilament, type Td1Scan } from '../filamentActions'
import { More, Section, SliderField, type OpenHelp } from '../ui'

/** Cell size the projection really uses: larger than asked once the grid hits MAX_GRID. */
function effectiveCellMm(sticker: { width: number; height: number; cellMm?: number }): number {
  const { gridW, gridH } = stickerProjectionRes(sticker)
  return Math.max(sticker.width / gridW, sticker.height / gridH)
}

export function ColourSection({
  store,
  sticker,
  geometry,
  objectFilament,
  check,
  td1,
  onHelp,
}: {
  store: AppStore
  sticker: Sticker
  geometry: THREE.BufferGeometry | null
  objectFilament: Filament | null
  check: StickerCheck | null
  td1: Td1Scan
  onHelp: OpenHelp
}) {
  const mixPaletteSize = useMemo(
    () =>
      buildFilamentMixPalette(store.filaments, 32, {
        objectFilament,
        thicknessMm: stickerMatchThicknessMm(sticker),
      }).length,
    [store.filaments, objectFilament, sticker],
  )
  const max = Math.min(32, Math.max(store.filaments.length, mixPaletteSize))
  const min = Math.max(1, store.filaments.length)
  const cellMm = sticker.cellMm ?? DEFAULT_CELL_MM
  const realCell = effectiveCellMm(sticker)
  return (
    <Section id="colour" title="Colour" help="colour" onHelp={onHelp}>
      <PosterizePreview
        imageDataUrl={sticker.imageDataUrl}
        filaments={store.filaments}
        maxColors={sticker.maxColors}
        objectFilament={objectFilament}
        thicknessMm={stickerMatchThicknessMm(sticker)}
        stickers={store.stickers}
        stickerId={sticker.id}
        geometry={geometry}
      />
      <SliderField
        label={`Mix colors (${sticker.maxColors})`}
        value={Math.min(max, Math.max(min, sticker.maxColors))}
        min={min}
        max={max}
        step={1}
        onStart={() => store.checkpointHistory()}
        onChange={(v) => store.updateSticker(sticker.id, { maxColors: v })}
        note={`${min} filaments ← → ${max} mixed colors`}
      />
      <StickerColorPanel
        result={check}
        sticker={sticker}
        filaments={store.filaments}
        baseFilamentId={store.baseFilamentId}
        scanning={td1.scanning}
        onPick={(filamentId) => store.setStickerSolidFilament(sticker.id, filamentId)}
        onScan={() =>
          void td1.scan({ onAdded: (f) => store.setStickerSolidFilament(sticker.id, f.id) })
        }
        onCancelScan={td1.cancel}
        onAddLibrary={(filament) => {
          const f = addLibraryFilament(store, filament)
          if (f) store.setStickerSolidFilament(sticker.id, f.id)
        }}
        onStatus={(message) => store.setStatus(message)}
      />
      <ColorPinsPanel
        result={check}
        sticker={sticker}
        filaments={store.filaments}
        onPin={(from, to) => store.setColorPin(sticker.id, from, to)}
        onClear={() => store.clearColorPins(sticker.id)}
      />
      <More id="colour" names="Detail">
        <SliderField
          label={`Detail (${cellMm.toFixed(1)} mm cells)`}
          value={cellMm}
          min={0.2}
          max={2}
          step={0.1}
          onStart={() => store.checkpointHistory()}
          onChange={(v) => store.updateSticker(sticker.id, { cellMm: v })}
          note={
            `Size of one printed colour cell. New stickers start at one nozzle line (${store.nozzleMm} mm, set under Printer); larger is faster.` +
            (realCell > cellMm + 0.005
              ? ` This sticker is too large for that: its cells are ${realCell.toFixed(2)} mm (at most ${MAX_GRID} cells per side).`
              : '')
          }
        />
      </More>
    </Section>
  )
}
