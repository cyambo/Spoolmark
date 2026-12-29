import { useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { AppStore } from '../hooks/useAppStore'
import { buildDirectionForStore, useStickerCheck } from '../hooks/useStickerCheck'
import { useUnusedFilaments } from '../hooks/useFilamentUsage'
import type { ThemePreference } from '../hooks/useTheme'
import { bugReportUrl } from '../lib/bugReport'
import { desktopBridge } from '../lib/desktopMenu'
import { resolveObjectFilament } from '../lib/objectFilament'
import { stickerRows } from '../lib/stickerGroups'
import { stickerHasRelief } from '../lib/stickerRelief'
import { isWebSerialSupported } from '../lib/td1s'
import {
  useGoogleFontsAllowed,
  useHiddenSlicers,
  useTagReaderEnabled,
  useTd1sEnabled,
} from '../hooks/usePreferences'
import { ExportPanel } from './sidebar/ExportPanel'
import { FilamentsPanel } from './sidebar/FilamentsPanel'
import { ModelPanel } from './sidebar/ModelPanel'
import { PrinterPanel } from './sidebar/PrinterPanel'
import { StickerBrushPanel } from './sidebar/StickerBrushPanel'
import { StickerEditor } from './sidebar/StickerEditor'
import { StickerListItem } from './sidebar/StickerListItem'
import { TextStickerForm } from './sidebar/TextStickerForm'
import { TooManyFilamentsDialog } from './sidebar/TooManyFilamentsDialog'
import { SaveFilamentsDialog } from './sidebar/SaveFilamentsDialog'
import { ColourPickDialog } from './sidebar/ColourPickDialog'
import { Panel, type OpenHelp } from './sidebar/ui'
import type { Td1Scan } from './sidebar/filamentActions'
import type { TagScan } from './sidebar/tagScanActions'
import { ScannedTagDialog } from './sidebar/ScannedTagDialog'
import { BrandLogo } from './BrandLogo'
import { resetSpoolmark } from './appActions'
import type { AutosaveState } from '../hooks/useAutosave'
import { isNeutralAdjust } from '../lib/imageAdjust'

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

const THEME_OPTIONS: [ThemePreference, string, string][] = [
  ['system', 'Auto', 'Follow your browser / system light or dark setting'],
  ['light', 'Light', 'Always use the light theme'],
  ['dark', 'Dark', 'Always use the dark theme'],
]

export function Sidebar({
  store,
  autosave,
  geometry,
  onOpenHelp,
  onOpenExamples,
  themePreference,
  onThemePreference,
  td1,
  tags,
  onManageLibrary,
  onOpenPrinterSettings,
}: {
  store: AppStore
  /** The app's scanners, shared with the My filaments window. */
  td1: Td1Scan
  tags: TagScan
  onManageLibrary: () => void
  onOpenPrinterSettings: () => void
  /** Whether the open project is saved in this browser. */
  autosave: AutosaveState
  /** The loaded model's prepared geometry, or null. */
  geometry: THREE.BufferGeometry | null
  /** Opens the help screen, at a topic if given. */
  onOpenHelp: OpenHelp
  onOpenExamples: () => void
  /** Appearance: follow the system, or force light / dark. */
  themePreference: ThemePreference
  onThemePreference: (next: ThemePreference) => void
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
          onOpenExamples={onOpenExamples}
        />
        <PrinterPanel store={store} onOpenSettings={onOpenPrinterSettings} onHelp={onOpenHelp} />
        <FilamentsPanel
          store={store}
          objectFilament={objectFilament}
          td1={td1}
          tags={tags}
          unusedIds={unusedFilaments}
          onHelp={onOpenHelp}
          onManageLibrary={onManageLibrary}
        />
        <ScannedTagDialog
          libraryOnly={tags.libraryOnly}
          scanned={tags.scanned}
          myFilaments={store.myFilaments}
          materialListId="filament-material-suggestions"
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
        <ExportPanel
          store={store}
          geometry={geometry}
          objectFilament={objectFilament}
          onHelp={onOpenHelp}
        />

      </aside>
      <aside className="sidebar sidebar-right" aria-label="Stickers">
        <StickersPanel
          store={store}
          geometry={geometry}
          objectFilament={objectFilament}
          td1={td1}
          tags={tags}
          onHelp={onOpenHelp}
        />
        <SystemPanel
          store={store}
          unusedFilamentCount={unusedFilaments.length}
          onHelp={onOpenHelp}
          themePreference={themePreference}
          onThemePreference={onThemePreference}
        />
      </aside>
    </>
  )
}

/**
 * Status messages, the theme switch, Reset Spoolmark and the license line, folded shut at the
 * bottom of the right column until opened.
 */
function SystemPanel({
  store,
  unusedFilamentCount,
  onHelp,
  themePreference,
  onThemePreference,
}: {
  store: AppStore
  unusedFilamentCount: number
  onHelp: OpenHelp
  themePreference: ThemePreference
  onThemePreference: (next: ThemePreference) => void
}) {
  const googleFonts = useGoogleFontsAllowed()
  const hiddenSlicers = useHiddenSlicers()
  const td1s = useTd1sEnabled()
  const tagReader = useTagReaderEnabled()
  return (
    <Panel title="System" help="system" onHelp={onHelp} className="system-panel" defaultOpen={false}>
      {store.status ? (
        <p className="status" role="status">
          {store.status}
        </p>
      ) : (
        <p className="hint">No messages yet.</p>
      )}
      <div className="theme-toggle" role="radiogroup" aria-label="Theme">
        <span className="theme-toggle-label">Theme</span>
        {THEME_OPTIONS.map(([value, label, hint]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={themePreference === value}
            className={`chip${themePreference === value ? ' on' : ''}`}
            title={hint}
            onClick={() => onThemePreference(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="btn ghost danger tiny system-reset"
        title="Forget every saved setting, filament and printer in this browser and start fresh"
        onClick={resetSpoolmark}
      >
        Reset Spoolmark
      </button>
      <p className="system-legal">
        Free and open source under{' '}
        <a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noreferrer">
          AGPL-3.0-or-later
        </a>
        {' · Built with Claude · '}
        <a href="https://github.com/cyambo/Spoolmark" target="_blank" rel="noreferrer">
          Source code
        </a>
        {' · '}
        <a
          href="https://github.com/cyambo/Spoolmark/discussions"
          target="_blank"
          rel="noreferrer"
          title="Ask a question, share a print or suggest an idea on GitHub"
        >
          Discussions
        </a>
        {' · '}
        <a
          href={bugReportUrl({
            version: __APP_VERSION__,
            commit: __APP_COMMIT__,
            slicerTarget: store.slicerTarget,
            layerHeightMm: store.layerHeightMm,
            mixSublayers: store.mixSublayers,
            changeSeconds: store.changeSecondsCustom ? store.changeSeconds : null,
            modelKind: store.modelKind,
            stickerCount: store.stickers.length,
            adjustedStickerCount: store.stickers.filter((s) => !isNeutralAdjust(s.adjust)).length,
            reliefStickerCount: store.stickers.filter((s) => stickerHasRelief(s)).length,
            filamentCount: store.filaments.length,
            unusedFilamentCount,
            userAgent: navigator.userAgent,
            webSerial: isWebSerialSupported(),
            td1s,
            tagReader,
            googleFonts,
            hiddenSlicers,
            desktop: !!desktopBridge(),
            offlineCopy: !!navigator.serviceWorker?.controller,
            location: window.location.origin + window.location.pathname,
          })}
          target="_blank"
          rel="noreferrer"
          title="Opens a new GitHub issue with diagnostics filled in. Nothing is sent until you submit it."
        >
          Report a bug
        </a>
        {' · '}
        <a href="https://buymeacoffee.com/_cristiana" target="_blank" rel="noreferrer">
          Buy me a coffee
        </a>
        {' · '}
        <a
          href={`${import.meta.env.BASE_URL}THIRD_PARTY_NOTICES.md`}
          target="_blank"
          rel="noreferrer"
        >
          Notices
        </a>
        {' · '}
        <span className="app-version" title={`Build ${__APP_COMMIT__}`}>
          v{__APP_VERSION__}
        </span>
      </p>
    </Panel>
  )
}

function StickersPanel({
  store,
  geometry,
  objectFilament,
  td1,
  tags,
  onHelp,
}: {
  store: AppStore
  geometry: THREE.BufferGeometry | null
  objectFilament: AppStore['filaments'][number] | null
  td1: Td1Scan
  tags: TagScan
  onHelp: OpenHelp
}) {
  const imgInput = useRef<HTMLInputElement>(null)
  const [showTextPanel, setShowTextPanel] = useState(false)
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

  const onImage = (file: File | undefined) => {
    if (!file) return
    void store
      .beginPlaceImageFile(file)
      .catch((err) => store.notify(err instanceof Error ? err.message : 'Could not read image'))
  }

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
        accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
        hidden
        onChange={(e) => {
          onImage(e.target.files?.[0])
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
        {rows.map(({ lead: s, members }, i) => (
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
            onSelect={() =>
              // Clicking a group's row keeps whichever copy was picked in the view.
              store.setSelectedStickerId(
                members.some((m) => m.id === store.selectedStickerId) ? store.selectedStickerId : s.id,
              )
            }
            onMove={(delta) => store.moveSticker(s.id, delta)}
            onToggleHidden={() => store.setStickerHidden(s.id, !s.hidden)}
            onToggleLocked={() => store.setStickerLocked(s.id, !s.locked)}
          />
        ))}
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
          geometry={geometry}
          objectFilament={objectFilament}
          check={selectedCheck}
          copies={selectedCopies}
          td1={td1}
          tags={tags}
          onHelp={onHelp}
        />
      )}
    </Panel>
  )
}
