import { useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { AppStore } from '../hooks/useAppStore'
import { buildDirectionForStore, useStickerCheck } from '../hooks/useStickerCheck'
import { useUnusedFilaments } from '../hooks/useFilamentUsage'
import { resolveObjectFilament } from '../lib/objectFilament'
import { stickerRows } from '../lib/stickerGroups'
import { FilamentsPanel, MATERIAL_LIST_ID } from './sidebar/FilamentsPanel'
import { ImportedFilamentDialog } from './sidebar/ImportedFilamentDialog'
import { addStickerImage, IMAGE_ACCEPT } from './appActions'
import { ModelPanel } from './sidebar/ModelPanel'
import { PrinterPanel } from './sidebar/PrinterPanel'
import { StickerBrushPanel } from './sidebar/StickerBrushPanel'
import { StickerEditor, StickerSettingsView, type StickerSettings } from './sidebar/StickerEditor'
import { StickerListItem } from './sidebar/StickerListItem'
import { TextStickerForm } from './sidebar/TextStickerForm'
import { TooManyFilamentsDialog } from './sidebar/TooManyFilamentsDialog'
import { SaveFilamentsDialog } from './sidebar/SaveFilamentsDialog'
import { ColourPickDialog } from './sidebar/ColourPickDialog'
import { Panel, type OpenHelp } from './sidebar/ui'
import type { Td1Scan } from './sidebar/filamentActions'
import type { TagScan } from './sidebar/tagScanActions'
import { ScannedTagDialog } from './sidebar/ScannedTagDialog'
import { SystemDialog } from './SystemDialog'
import { BrandLogo } from './BrandLogo'
import type { AutosaveState } from '../hooks/useAutosave'

/** Scroll the Filaments panel into view and flash it, then focus its first field. */
function showFilamentsPanel() {
  const panel = document.querySelector<HTMLElement>('[data-panel="filaments"]')
  if (!panel) return
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  panel.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  panel.classList.remove('panel-flash')
  // Restart the animation if it is already running.
  void panel.offsetWidth
  panel.classList.add('panel-flash')
  panel.addEventListener('animationend', () => panel.classList.remove('panel-flash'), { once: true })
  panel.querySelector<HTMLInputElement>('.filament-list .inline-input:not(.meta-input)')?.focus({ preventScroll: true })
}

export function Sidebar({
  store,
  autosave,
  geometry,
  onOpenHelp,
  systemOpen,
  onCloseSystem,
  td1,
  tags,
  onAddFilament,
  onOpenPrinterSettings,
  stickerSettings,
  onStickerSettings,
}: {
  /** The sticker view over the main area (Color or Edit), if one is open. */
  stickerSettings: StickerSettings | null
  onStickerSettings: (kind: StickerSettings | null) => void
  store: AppStore
  /** The app's scanners, shared with the My filaments window. */
  td1: Td1Scan
  tags: TagScan
  /** Opens the Add filament window. */
  onAddFilament: () => void
  onOpenPrinterSettings: () => void
  /** Whether the open project is saved in this browser. */
  autosave: AutosaveState
  /** The loaded model's prepared geometry, or null. */
  geometry: THREE.BufferGeometry | null
  /** Opens the help screen, at a topic if given. */
  onOpenHelp: OpenHelp
  /** Help › System…: status, Reset Spoolmark and the license line. */
  systemOpen: boolean
  onCloseSystem: () => void
}) {
  const objectFilament = resolveObjectFilament(store.filaments, store.baseFilamentId)
  const print = useMemo(
    () =>
      buildDirectionForStore({
        printUp: store.printUp,
        slicerTarget: store.slicerTarget,
        layerHeightMm: store.layerHeightMm,
        mixSublayers: store.mixSublayers,
      }).print,
    [store.printUp, store.slicerTarget, store.layerHeightMm, store.mixSublayers],
  )
  const unusedFilaments = useUnusedFilaments({
    stickers: store.stickers,
    geometry,
    filaments: store.filaments,
    objectFilament,
    print,
  })

  return (
    <>
      <aside className="sidebar sidebar-left" aria-label="Project">
        <header className="brand">
          <BrandLogo className="brand-logo" />
          <div className="brand-text">
            <div className="brand-mark">Spoolmark</div>
          </div>
          <button
            type="button"
            className="btn ghost help-button"
            onClick={() => onOpenHelp()}
            aria-haspopup="dialog"
            aria-label="Help"
            title="Help (?)"
          >
            <span className="help-button-icon" aria-hidden="true">
              ?
            </span>
            <span className="help-button-label">Help</span>
          </button>
        </header>

        <ModelPanel
          store={store}
          autosave={autosave}
          geometry={geometry}
          onHelp={onOpenHelp}
        />
        <PrinterPanel store={store} onOpenSettings={onOpenPrinterSettings} onHelp={onOpenHelp} />
        <FilamentsPanel
          store={store}
          objectFilament={objectFilament}
          unusedIds={unusedFilaments}
          onHelp={onOpenHelp}
          onAddFilament={onAddFilament}
        />
        <ImportedFilamentDialog store={store} td1={td1} materialListId={MATERIAL_LIST_ID} />
        <ScannedTagDialog
          libraryOnly={tags.libraryOnly}
          scanned={tags.scanned}
          myFilaments={store.myFilaments}
          materialListId={MATERIAL_LIST_ID}
          onAdd={tags.add}
          onClose={tags.close}
        />
        <TooManyFilamentsDialog store={store} />
        <SaveFilamentsDialog store={store} />
        <ColourPickDialog
          store={store}
          geometry={geometry}
          objectFilament={objectFilament}
          td1={td1}
          tags={tags}
          onHelp={onOpenHelp}
        />
      </aside>
      <aside className="sidebar sidebar-right" aria-label="Stickers">
        <StickersPanel
          settings={stickerSettings}
          onSettings={onStickerSettings}
          store={store}
          geometry={geometry}
          objectFilament={objectFilament}
          td1={td1}
          tags={tags}
          onHelp={onOpenHelp}
        />
      </aside>
      <SystemDialog
        open={systemOpen}
        onClose={onCloseSystem}
        store={store}
        unusedFilamentCount={unusedFilaments.length}
        onHelp={onOpenHelp}
      />
    </>
  )
}

function StickersPanel({
  settings,
  onSettings,
  store,
  geometry,
  objectFilament,
  td1,
  tags,
  onHelp,
}: {
  settings: StickerSettings | null
  onSettings: (kind: StickerSettings | null) => void
  store: AppStore
  geometry: THREE.BufferGeometry | null
  objectFilament: AppStore['filaments'][number] | null
  td1: Td1Scan
  tags: TagScan
  onHelp: OpenHelp
}) {
  const imgInput = useRef<HTMLInputElement>(null)
  const [showTextPanel, setShowTextPanel] = useState(false)
  // Nothing selected (deleted, cleared): there is nothing to set.
  if (settings && !store.selectedSticker) onSettings(null)
  const build = useMemo(
    () =>
      buildDirectionForStore({
        printUp: store.printUp,
        slicerTarget: store.slicerTarget,
        layerHeightMm: store.layerHeightMm,
        mixSublayers: store.mixSublayers,
      }),
    [store.printUp, store.slicerTarget, store.layerHeightMm, store.mixSublayers],
  )
  const selectedCheck = useStickerCheck({
    sticker: store.selectedSticker,
    stickers: store.stickers,
    geometry,
    filaments: store.filaments,
    objectFilament,
    nozzleMm: store.nozzleMm,
    build,
  })
  const rows = useMemo(() => stickerRows(store.stickers), [store.stickers])
  const selectedGroupId = store.selectedSticker?.groupId
  const selectedCopies = selectedGroupId
    ? store.stickers.filter((s) => s.groupId === selectedGroupId).length
    : 1

  return (
    <Panel title="Stickers" help="stickers" onHelp={onHelp}>
      {store.filamentsNeedSetup && (
        <div className="setup-callout" role="note">
          <p>
            <strong>Set up your filaments first.</strong> How a sticker looks depends on the
            filaments it is mixed from, and these are still the starter White, Black and Red.
          </p>
          <button type="button" className="btn" onClick={showFilamentsPanel}>
            Set up filaments
          </button>
        </div>
      )}
      <input
        ref={imgInput}
        type="file"
        accept={IMAGE_ACCEPT}
        hidden
        onChange={(e) => {
          addStickerImage(store, e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <button
        type="button"
        className="btn primary"
        disabled={!store.modelUrl}
        onClick={() => imgInput.current?.click()}
      >
        Add sticker image
      </button>
      <button
        type="button"
        className="btn secondary"
        disabled={!store.modelUrl}
        onClick={() => setShowTextPanel((v) => !v)}
      >
        {showTextPanel ? 'Hide text sticker' : 'Add text sticker'}
      </button>
      {showTextPanel && (
        <TextStickerForm
          submitLabel="Place text"
          disabled={!store.modelUrl}
          onSubmit={(text, css) =>
            store
              .beginPlaceTextSticker(text, css)
              .catch((err) => store.setStatus(err instanceof Error ? err.message : 'Text failed'))
          }
        />
      )}
      {store.placeMode && !store.repositionId && store.pendingImage && (
        <StickerBrushPanel store={store} geometry={geometry} />
      )}
      {store.placeMode && (
        <button
          type="button"
          className={store.stampCount > 0 ? 'btn' : 'btn ghost'}
          onClick={() => store.cancelPlaceMode()}
          title="Esc"
        >
          {store.stampCount > 0 ? `Done placing (${store.stampCount})` : 'Cancel placement'}
        </button>
      )}

      <p className="hint">
        List order is the print stack — bottom first, top last. Overlaps composite with TD + alpha;
        upper shells offset outward. PNG / JPEG / WebP / SVG.
      </p>
      <ul className="sticker-list">
        {rows.map(({ lead: s, members }, i) => {
          // Clicking a group's row keeps whichever copy was picked in the view.
          const select = () =>
            store.setSelectedStickerId(
              members.some((m) => m.id === store.selectedStickerId) ? store.selectedStickerId : s.id,
            )
          const open = (kind: StickerSettings) => {
            select()
            onSettings(kind)
          }
          return (
          <StickerListItem
            key={s.groupId ?? s.id}
            sticker={s}
            copies={members.length}
            index={i}
            total={rows.length}
            active={members.some((m) => m.id === store.selectedStickerId)}
            filaments={store.filaments}
            objectFilament={objectFilament}
            stickers={store.stickers}
            geometry={geometry}
            nozzleMm={store.nozzleMm}
            build={build}
            onSelect={select}
            onColor={() => open('color')}
            onEdit={() => open('edit')}
            onMove={(delta) => store.moveSticker(s.id, delta)}
            onToggleHidden={() => store.setStickerHidden(s.id, !s.hidden)}
            onToggleLocked={() => store.setStickerLocked(s.id, !s.locked)}
          />
          )
        })}
      </ul>

      {store.stickers.length > 0 && (
        <button type="button" className="btn ghost danger" onClick={() => store.clearStickers()}>
          Clear all stickers
        </button>
      )}

      {store.selectedSticker && (
        <StickerEditor
          key={store.selectedSticker.id}
          store={store}
          sticker={store.selectedSticker}
          check={selectedCheck}
          copies={selectedCopies}
          onHelp={onHelp}
        />
      )}
      {settings && store.selectedSticker && (
        <StickerSettingsView
          key={`${settings}:${store.selectedSticker.id}`}
          kind={settings}
          store={store}
          sticker={store.selectedSticker}
          geometry={geometry}
          objectFilament={objectFilament}
          check={selectedCheck}
          copies={selectedCopies}
          td1={td1}
          tags={tags}
          onHelp={onHelp}
          onClose={() => onSettings(null)}
        />
      )}
    </Panel>
  )
}
