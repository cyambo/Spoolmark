import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { AppStore } from '../hooks/useAppStore'
import { addStickerImage, IMAGE_ACCEPT } from './appActions'
import type { StickerWindow } from './stickerWindow'
import { shortcut } from '../lib/shortcuts'
import { buildDirectionForStore, useStickerCheck } from '../hooks/useStickerCheck'
import { resolveObjectFilament } from '../lib/objectFilament'
import type { PrinterDialogId } from './sidebar/PrinterDialogs'
import { stickerRows } from '../lib/stickerGroups'
import { PaintPanel } from './sidebar/PaintPanel'
import { FilamentsPanel, MATERIAL_LIST_ID } from './sidebar/FilamentsPanel'
import { ImportedFilamentDialog } from './sidebar/ImportedFilamentDialog'
import { ModelPanel } from './sidebar/ModelPanel'
import { PrinterPanel } from './sidebar/PrinterPanel'
import { StickerBrushPanel } from './sidebar/StickerBrushPanel'
import { StickerEditor, StickerSettingsView, type StickerSettings } from './sidebar/StickerEditor'
import { SelectionPanel } from './sidebar/SelectionPanel'
import { StickerListItem } from './sidebar/StickerListItem'
import { ChangeCount } from './sidebar/ChangeCount'
import { TooManyFilamentsDialog } from './sidebar/TooManyFilamentsDialog'
import { SaveFilamentsDialog } from './sidebar/SaveFilamentsDialog'
import { ColourPickDialog } from './sidebar/ColourPickDialog'
import { Panel, type OpenHelp } from './sidebar/ui'
import type { Td1Scan } from './sidebar/filamentActions'
import type { TagScan } from './sidebar/tagScanActions'
import { ScannedTagDialog } from './sidebar/ScannedTagDialog'
import { LogsDialog } from './LogsDialog'
import { BrandLogo } from './BrandLogo'
import type { AutosaveState } from '../hooks/useAutosave'

export function Sidebar({
  store,
  autosave,
  geometry,
  onOpenHelp,
  logsOpen,
  onCloseLogs,
  td1,
  tags,
  onAddFilament,
  onOpenPrinter,
  unusedFilaments,
  stickerSettings,
  onStickerSettings,
  onOpenStickers,
  onOpenIcons,
}: {
  /** Opens a sticker window, as Add text in the Stickers menu does. */
  onOpenStickers: (window: StickerWindow) => void
  onOpenIcons: () => void
  /** The sticker panel under the 3D view (Color or Settings), if one is open. */
  stickerSettings: StickerSettings | null
  onStickerSettings: (kind: StickerSettings | null) => void
  store: AppStore
  /** The app's scanners, shared with the My filaments window. */
  td1: Td1Scan
  tags: TagScan
  /** Opens the Add filament window. */
  onAddFilament: () => void
  onOpenPrinter: (dialog: PrinterDialogId) => void
  /** Filaments neither the model nor any sticker prints with. */
  unusedFilaments: readonly string[]
  /** Whether the open project is saved in this browser. */
  autosave: AutosaveState
  /** The loaded model's prepared geometry, or null. */
  geometry: THREE.BufferGeometry | null
  /** Opens the help screen, at a topic if given. */
  onOpenHelp: OpenHelp
  /** Help › Show logs…: every status message. */
  logsOpen: boolean
  onCloseLogs: () => void
}) {
  const objectFilament = resolveObjectFilament(store.filaments, store.baseFilamentId)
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
        <PrinterPanel store={store} onOpen={onOpenPrinter} onHelp={onOpenHelp} />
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
        <AddStickerBar store={store} onOpenStickers={onOpenStickers} onOpenIcons={onOpenIcons} />
      </aside>
      <LogsDialog
        open={logsOpen}
        onClose={onCloseLogs}
        log={store.statusLog}
        onHelp={onOpenHelp}
      />
    </>
  )
}

/** Add image and Add text, pinned to the bottom of the sticker sidebar. */
function AddStickerBar({
  store,
  onOpenStickers,
  onOpenIcons,
}: {
  store: AppStore
  onOpenStickers: (window: StickerWindow) => void
  onOpenIcons: () => void
}) {
  const imageInput = useRef<HTMLInputElement>(null)
  return (
    <div className="sticker-add-bar">
      <button
        type="button"
        className="btn"
        disabled={!store.modelUrl}
        title={shortcut('addImage')}
        onClick={() => imageInput.current?.click()}
      >
        Add image…
      </button>
      <button
        type="button"
        className="btn"
        disabled={!store.modelUrl}
        title={shortcut('addIcon')}
        onClick={onOpenIcons}
      >
        Add icon…
      </button>
      <button
        type="button"
        className="btn"
        disabled={!store.modelUrl}
        title={shortcut('addText')}
        onClick={() => onOpenStickers('text')}
      >
        Add text…
      </button>
      <button
        type="button"
        className="btn"
        disabled={!store.modelUrl}
        title={shortcut('addQr')}
        onClick={() => onOpenStickers('qr')}
      >
        Add QR code…
      </button>
      <button
        type="button"
        className="btn"
        disabled={!store.modelUrl}
        title={shortcut('addPattern')}
        onClick={() => onOpenStickers('pattern')}
      >
        Add pattern…
      </button>
      <input
        ref={imageInput}
        type="file"
        accept={IMAGE_ACCEPT}
        hidden
        onChange={(e) => {
          addStickerImage(store, e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </div>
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
  // Nothing selected (deleted, cleared): there is nothing to set. In an
  // effect, as the state is App's and can't be set while this renders.
  const orphaned = !!settings && !store.selectedSticker
  useEffect(() => {
    if (orphaned) onSettings(null)
  }, [orphaned, onSettings])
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

  return (
    <Panel title="Stickers" help="stickers" onHelp={onHelp} collapsible={false}>
      {store.placeMode && !store.repositionId && store.pendingImage && (
        <StickerBrushPanel store={store} geometry={geometry} />
      )}
      <PaintPanel store={store} />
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

      <ul className="sticker-list">
        {rows.toReversed().map(({ lead: s, members }, at) => {
          const i = rows.length - 1 - at
          const active = members.some((m) => store.selectedStickerIds.includes(m.id))
          // Clicking a row keeps whichever member was picked in the view as the lead.
          const select = (toggle = false) =>
            store.selectSticker(
              members.some((m) => m.id === store.selectedStickerId) ? store.selectedStickerId! : s.id,
              toggle,
            )
          const open = (kind: StickerSettings) => {
            if (!active) select()
            onSettings(kind)
          }
          return (
          <StickerListItem
            key={s.groupId ?? s.id}
            sticker={s}
            copies={members.length}
            index={i}
            total={rows.length}
            active={active}
            members={members}
            selectedIds={store.selectedStickerIds}
            onSelectMember={store.selectMember}
            filaments={store.filaments}
            objectFilament={objectFilament}
            stickers={store.stickers}
            geometry={geometry}
            nozzleMm={store.nozzleMm}
            build={build}
            onSelect={select}
            onColor={() => open('color')}
            onEdit={() => open('edit')}
            onDelete={() => store.removeStickers(members.map((m) => m.id))}
            onMove={(delta) => store.moveSticker(s.id, delta)}
            onToggleHidden={() => store.setStickerHidden(s.id, !s.hidden)}
            onToggleLocked={() => store.setStickerLocked(s.id, !s.locked)}
          />
          )
        })}
      </ul>
      <ChangeCount store={store} geometry={geometry} objectFilament={objectFilament} />

      {store.selectedSticker && !settings && !store.placeMode && !store.repositionId && (
        <fieldset className="plain-fieldset" disabled={!!store.selectedSticker.locked}>
          <SelectionPanel store={store} />
        </fieldset>
      )}

      {/* The Color and Settings views show the print check themselves. */}
      {store.selectedSticker && !settings && (
        <StickerEditor
          key={store.selectedSticker.id}
          store={store}
          sticker={store.selectedSticker}
          check={selectedCheck}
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
          selected={store.selectedStickerIds.length}
          td1={td1}
          tags={tags}
          onHelp={onHelp}
          onClose={() => onSettings(null)}
        />
      )}
    </Panel>
  )
}
