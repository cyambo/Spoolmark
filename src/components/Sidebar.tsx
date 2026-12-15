import { useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { AppStore } from '../hooks/useAppStore'
import { useStickerCheck } from '../hooks/useStickerCheck'
import type { ThemePreference } from '../hooks/useTheme'
import { bugReportUrl } from '../lib/bugReport'
import { stickerRows } from '../lib/stickerGroups'
import { isWebSerialSupported } from '../lib/td1s'
import { ExportPanel } from './sidebar/ExportPanel'
import { FilamentsPanel } from './sidebar/FilamentsPanel'
import { ModelPanel } from './sidebar/ModelPanel'
import { PrinterPanel } from './sidebar/PrinterPanel'
import { StickerBrushPanel } from './sidebar/StickerBrushPanel'
import { StickerEditor } from './sidebar/StickerEditor'
import { StickerListItem } from './sidebar/StickerListItem'
import { TextStickerForm } from './sidebar/TextStickerForm'
import { TooManyFilamentsDialog } from './sidebar/TooManyFilamentsDialog'
import { Panel, type OpenHelp } from './sidebar/ui'
import { useTd1Scan, type Td1Scan } from './sidebar/filamentActions'

const THEME_OPTIONS: [ThemePreference, string, string][] = [
  ['system', 'Auto', 'Follow your browser / system light or dark setting'],
  ['light', 'Light', 'Always use the light theme'],
  ['dark', 'Dark', 'Always use the dark theme'],
]

export function Sidebar({
  store,
  geometry,
  onOpenHelp,
  onOpenExamples,
  themePreference,
  onThemePreference,
}: {
  store: AppStore
  /** The loaded model's prepared geometry, or null. */
  geometry: THREE.BufferGeometry | null
  /** Opens the help screen, at a topic if given. */
  onOpenHelp: OpenHelp
  onOpenExamples: () => void
  /** Appearance: follow the system, or force light / dark. */
  themePreference: ThemePreference
  onThemePreference: (next: ThemePreference) => void
}) {
  const objectFilament =
    store.filaments.find((f) => f.id === store.baseFilamentId) ?? store.filaments[0] ?? null
  const td1 = useTd1Scan(store)

  return (
    <>
      <aside className="sidebar sidebar-left" aria-label="Project">
        <header className="brand">
          <div className="brand-text">
            <div className="brand-mark">Spoolmark</div>
            <div className="brand-sub">Model → filament mixes → 3MF</div>
          </div>
          <button
            type="button"
            className="btn ghost help-button"
            onClick={() => onOpenHelp()}
            aria-haspopup="dialog"
            title="Help (?)"
          >
            <span className="help-button-icon" aria-hidden="true">
              ?
            </span>
            Help
          </button>
        </header>

        <ModelPanel store={store} onHelp={onOpenHelp} onOpenExamples={onOpenExamples} />
        <PrinterPanel store={store} geometry={geometry} onHelp={onOpenHelp} />
        <FilamentsPanel store={store} objectFilament={objectFilament} td1={td1} onHelp={onOpenHelp} />
        <TooManyFilamentsDialog store={store} />
        <ExportPanel
          store={store}
          geometry={geometry}
          objectFilament={objectFilament}
          onHelp={onOpenHelp}
        />

        <footer className="sidebar-footer">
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
          <p>
            Free software under{' '}
            <a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noreferrer">
              AGPL-3.0-or-later
            </a>
            {' · '}
            <a href="https://github.com/cyambo/Spoolmark" target="_blank" rel="noreferrer">
              Source code
            </a>
            {' · '}
            <a
              href={bugReportUrl({
                version: __APP_VERSION__,
                commit: __APP_COMMIT__,
                slicerTarget: store.slicerTarget,
                modelKind: store.modelKind,
                stickerCount: store.stickers.length,
                filamentCount: store.filaments.length,
                userAgent: navigator.userAgent,
                webSerial: isWebSerialSupported(),
                location: window.location.origin + window.location.pathname,
              })}
              target="_blank"
              rel="noreferrer"
              title="Opens a new GitHub issue with diagnostics filled in. Nothing is sent until you submit it."
            >
              Report a bug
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
        </footer>
      </aside>
      <aside className="sidebar sidebar-right" aria-label="Stickers">
        <StickersPanel
          store={store}
          geometry={geometry}
          objectFilament={objectFilament}
          td1={td1}
          onHelp={onOpenHelp}
        />
        {store.status && <p className="status">{store.status}</p>}
      </aside>
    </>
  )
}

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
  panel.querySelector<HTMLInputElement>('.filament-list .inline-input')?.focus({ preventScroll: true })
}

function StickersPanel({
  store,
  geometry,
  objectFilament,
  td1,
  onHelp,
}: {
  store: AppStore
  geometry: THREE.BufferGeometry | null
  objectFilament: AppStore['filaments'][number] | null
  td1: Td1Scan
  onHelp: OpenHelp
}) {
  const imgInput = useRef<HTMLInputElement>(null)
  const [showTextPanel, setShowTextPanel] = useState(false)
  const selectedCheck = useStickerCheck({
    sticker: store.selectedSticker,
    stickers: store.stickers,
    geometry,
    filaments: store.filaments,
    objectFilament,
    nozzleMm: store.nozzleMm,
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
      .catch((err) => store.setStatus(err instanceof Error ? err.message : 'Could not read image'))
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
          onHelp={onHelp}
        />
      )}
    </Panel>
  )
}
