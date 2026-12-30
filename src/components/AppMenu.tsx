import { useEffect, useRef, useState } from 'react'
import type { AppStore } from '../hooks/useAppStore'
import type { ThemePreference } from '../hooks/useTheme'
import { desktopBridge, runMenuCommand, toDesktopMenus } from '../lib/desktopMenu'
import { shortcut } from '../lib/shortcuts'
import { useHiddenSlicers } from '../hooks/usePreferences'
import { NOZZLE_OPTIONS_MM } from '../lib/printCheck'
import { isCurrentSavedPrinter } from '../lib/savedPrinters'
import { SLICER_NAMES } from '../types'
import type { PrinterDialogId } from './sidebar/PrinterDialogs'
import { SLICERS } from './sidebar/slicers'
import {
  applyBrowserLayout,
  applyBrowserPreferences,
  describeRestore,
  pickGroups,
  readSettings,
  readSettingsFile,
  SETTINGS_ACCEPT,
  SETTINGS_GROUP_NAMES,
  SETTINGS_GROUPS,
  type SettingsBackup,
  type SettingsGroup,
} from '../lib/settingsBackup'
import {
  addStickerImage,
  backUpSettings,
  canSaveProject,
  IMAGE_ACCEPT,
  MODEL_ACCEPT,
  openModelFile,
  PROJECT_ACCEPT,
  resetSpoolmark,
  saveProject,
} from './appActions'
import type { HelpTopicId } from './HelpDialog'
import type { FilamentWindow } from './filamentWindow'
import type { StickerWindow } from './stickerWindow'
import { MenuBar, type Menu } from './MenuBar'
import { useMenuKeys } from './useMenuKeys'
import { RestoreSettingsDialog, type PendingRestore } from './RestoreSettingsDialog'

/**
 * The app's File / Edit / Stickers / View / Printer / Filaments / Help menus. Every item runs a command the
 * sidebar or a shortcut already has, and shows the key beside the ones that
 * have one.
 */
export function AppMenu({
  store,
  fullColor,
  onFullColorChange,
  printPreview,
  onPrintPreviewChange,
  themePreference,
  onThemePreference,
  onOpenHelp,
  onStartTour,
  onStartSetup,
  onOpenExamples,
  onOpenPreferences,
  onOpenLibrary,
  onOpenFilaments,
  onOpenSystem,
  onOpenExport,
  onOpenPrinter,
  onOpenStickers,
}: {
  store: AppStore
  fullColor: boolean
  onFullColorChange: (fullColor: boolean) => void
  printPreview: boolean
  onPrintPreviewChange: (printPreview: boolean) => void
  themePreference: ThemePreference
  onThemePreference: (next: ThemePreference) => void
  onOpenHelp: (topic?: HelpTopicId) => void
  onStartTour: () => void
  /** Opens the first-visit setup again (printer, filaments, fonts). */
  onStartSetup: () => void
  onOpenExamples: () => void
  onOpenPreferences: () => void
  onOpenLibrary: () => void
  onOpenFilaments: (window: FilamentWindow) => void
  onOpenSystem: () => void
  onOpenExport: () => void
  onOpenPrinter: (dialog: PrinterDialogId) => void
  onOpenStickers: (window: StickerWindow) => void
}) {
  const hiddenSlicers = useHiddenSlicers()
  const modelInput = useRef<HTMLInputElement>(null)
  const projectInput = useRef<HTMLInputElement>(null)
  const settingsInput = useRef<HTMLInputElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const [restore, setRestore] = useState<(PendingRestore & { backup: SettingsBackup }) | null>(null)

  /** Read a backup the user picked and show what it would change; nothing changes yet. */
  const openSettingsFile = (file: File) => {
    void file
      .arrayBuffer()
      .then((buffer) => {
        const { backup, info } = readSettingsFile(new Uint8Array(buffer))
        const groups = describeRestore(readSettings(localStorage), backup)
        if (!groups.length) {
          store.setStatus(`${file.name} has no settings to restore`)
          return
        }
        setRestore({ backup, info, groups, fileName: file.name })
      })
      .catch((err: unknown) => {
        store.setStatus(`Couldn't restore settings: ${err instanceof Error ? err.message : String(err)}`)
      })
  }

  const applyRestore = (groups: Set<SettingsGroup>) => {
    if (!restore) return
    const picked = pickGroups(restore.backup, groups)
    setRestore(null)
    store.restoreSettings(picked)
    if (picked.layout) applyBrowserLayout(picked.layout)
    if (picked.preferences) {
      applyBrowserPreferences(picked.preferences)
      if (picked.preferences.theme) onThemePreference(picked.preferences.theme)
    }
    const names = SETTINGS_GROUPS.filter((g) => groups.has(g)).map((g) => SETTINGS_GROUP_NAMES[g])
    store.setStatus(`Restored ${names.join(', ')} from ${restore.fileName}`)
  }
  const sel = store.selectedSticker
  const hasProject = canSaveProject(store)

  const menus: Menu[] = [
    {
      id: 'file',
      label: 'File',
      items: [
        {
          kind: 'action',
          label: 'New project…',
          shortcut: shortcut('newProject'),
          command: 'newProject',
          disabled: !hasProject,
          title: 'Start over with no model and no stickers. Filaments and printer setup stay.',
          onSelect: () => store.requestNewProject(),
        },
        { kind: 'action', label: 'Open project…', shortcut: shortcut('openProject'), command: 'openProject', onSelect: () => projectInput.current?.click() },
        {
          kind: 'action',
          label: 'Save project',
          shortcut: shortcut('saveProject'),
          command: 'saveProject',
          disabled: !hasProject,
          onSelect: () => saveProject(store),
        },
        { kind: 'separator' },
        { kind: 'action', label: 'Open model…', shortcut: shortcut('openModel'), command: 'openModel', onSelect: () => modelInput.current?.click() },
        { kind: 'action', label: 'Export…', shortcut: shortcut('export'), command: 'export', disabled: !store.modelUrl, onSelect: onOpenExport },
        { kind: 'separator' },
        { kind: 'action', label: 'Preferences…', shortcut: shortcut('preferences'), command: 'preferences', onSelect: onOpenPreferences },
        {
          kind: 'action',
          label: 'Back up all settings',
          title:
            'Download every setting saved in this browser as one file: preferences, printer, filaments, My filaments and layout',
          onSelect: () => backUpSettings(store),
        },
        {
          kind: 'action',
          label: 'Restore settings…',
          title: 'Open a settings backup, see what it would change, and choose what to put back',
          onSelect: () => settingsInput.current?.click(),
        },
        {
          kind: 'action',
          label: 'Reset Spoolmark…',
          title: 'Forget every saved setting, filament and printer in this browser and start fresh',
          onSelect: resetSpoolmark,
        },
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: [
        {
          kind: 'action',
          label: 'Undo',
          shortcut: shortcut('undo'),
          disabled: !store.canUndo,
          onSelect: store.undo,
        },
        {
          kind: 'action',
          label: 'Redo',
          shortcut: shortcut('redo'),
          disabled: !store.canRedo,
          onSelect: store.redo,
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Duplicate sticker',
          shortcut: shortcut('duplicate'),
          disabled: !sel,
          onSelect: () => sel && store.duplicateSticker(sel.id),
        },
        {
          kind: 'action',
          label: 'Move sticker',
          shortcut: shortcut('reposition'),
          disabled: !sel || !store.modelUrl || store.placeMode,
          onSelect: () => sel && store.beginRepositionSticker(sel.id),
        },
        {
          kind: 'action',
          label: sel?.hidden ? 'Show sticker' : 'Hide sticker',
          shortcut: shortcut('hide'),
          disabled: !sel,
          onSelect: () => sel && store.setStickerHidden(sel.id, !sel.hidden),
        },
        {
          kind: 'action',
          label: sel?.locked ? 'Unlock sticker' : 'Lock sticker',
          shortcut: shortcut('lock'),
          disabled: !sel,
          onSelect: () => sel && store.setStickerLocked(sel.id, !sel.locked),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Delete sticker',
          shortcut: shortcut('delete'),
          disabled: !sel || !!sel.locked,
          onSelect: () => sel && store.removeSticker(sel.id),
        },
      ],
    },
    {
      id: 'stickers',
      label: 'Stickers',
      items: [
        {
          kind: 'action',
          label: 'Add image…',
          shortcut: shortcut('addImage'),
          command: 'addImage',
          disabled: !store.modelUrl,
          onSelect: () => imageInput.current?.click(),
        },
        {
          kind: 'action',
          label: 'Add text…',
          shortcut: shortcut('addText'),
          command: 'addText',
          disabled: !store.modelUrl,
          onSelect: () => onOpenStickers('text'),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Group…',
          disabled: !store.stickers.length,
          onSelect: () => onOpenStickers('group'),
        },
        {
          kind: 'action',
          label: 'Clear all',
          disabled: !store.stickers.some((s) => !s.locked),
          title: 'Remove every sticker that isn’t locked. Undo puts them back.',
          onSelect: () => store.clearStickers(),
        },
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: [
        { kind: 'action', label: 'Reset view', shortcut: shortcut('resetView'), command: 'resetView', onSelect: () => store.resetView() },
        {
          kind: 'check',
          label: 'Full color',
          shortcut: shortcut('fullColor'),
          command: 'fullColor',
          checked: fullColor,
          title: 'Show the stickers in their own colors instead of the filament preview',
          onSelect: () => onFullColorChange(!fullColor),
        },
        {
          kind: 'check',
          label: 'Print preview',
          shortcut: shortcut('printPreview'),
          command: 'printPreview',
          checked: printPreview,
          title: 'Show the stickers as your nozzle and layer height are likely to print them',
          onSelect: () => onPrintPreviewChange(!printPreview),
        },
        { kind: 'separator' },
        { kind: 'heading', label: 'Theme' },
        {
          kind: 'radio',
          label: 'Auto',
          checked: themePreference === 'system',
          title: 'Follow your browser / system light or dark setting',
          onSelect: () => onThemePreference('system'),
        },
        {
          kind: 'radio',
          label: 'Light',
          checked: themePreference === 'light',
          onSelect: () => onThemePreference('light'),
        },
        {
          kind: 'radio',
          label: 'Dark',
          checked: themePreference === 'dark',
          onSelect: () => onThemePreference('dark'),
        },
      ],
    },
    {
      id: 'printer',
      label: 'Printer',
      items: [
        {
          kind: 'submenu',
          label: 'Saved printers',
          items: store.savedPrinters.length
            ? store.savedPrinters.map((p) => ({
                kind: 'check' as const,
                label: p.name,
                checked: isCurrentSavedPrinter(p, {
                  slicerTarget: store.slicerTarget,
                  printerId: store.printerId,
                  filamentSetupId: store.filamentSetupId,
                  nozzleMm: store.nozzleMm,
                }),
                onSelect: () => store.applySavedPrinter(p.id),
              }))
            : [{ kind: 'action', label: 'No saved printers yet', disabled: true, onSelect: () => {} }],
        },
        { kind: 'action', label: 'Save current…', onSelect: () => onOpenPrinter('save') },
        { kind: 'action', label: 'Select printer model…', onSelect: () => onOpenPrinter('model') },
        { kind: 'action', label: 'Create custom printer…', onSelect: () => onOpenPrinter('custom') },
        { kind: 'separator' },
        {
          kind: 'submenu',
          label: 'Nozzle size',
          items: NOZZLE_OPTIONS_MM.map((mm) => ({
            kind: 'check' as const,
            label: `${mm} mm`,
            checked: store.nozzleMm === mm,
            onSelect: () => store.setNozzleMm(mm),
          })),
        },
        {
          kind: 'submenu',
          label: 'Slicer',
          items: SLICERS.filter(
            (s) => !hiddenSlicers.includes(s.id) || s.id === store.slicerTarget,
          ).map((s) => ({
            kind: 'check' as const,
            label: SLICER_NAMES[s.id],
            checked: store.slicerTarget === s.id,
            onSelect: () => store.setSlicerTarget(s.id),
          })),
        },
        { kind: 'action', label: 'Layer height…', onSelect: () => onOpenPrinter('layer') },
      ],
    },
    {
      id: 'filaments',
      label: 'Filaments',
      items: [
        { kind: 'action', label: 'Add filament…', onSelect: () => onOpenFilaments('add') },
        { kind: 'action', label: 'My filaments…', onSelect: () => onOpenFilaments('mine') },
        { kind: 'action', label: 'Manage My filaments…', onSelect: onOpenLibrary },
        { kind: 'action', label: 'Suggest My Filaments…', onSelect: () => onOpenFilaments('suggest') },
        { kind: 'action', label: 'Browse FilamentColors…', onSelect: () => onOpenFilaments('browse') },
        { kind: 'separator' },
        { kind: 'action', label: 'Import filaments…', onSelect: () => onOpenFilaments('import') },
        { kind: 'action', label: 'Export filaments…', onSelect: () => onOpenFilaments('export') },
      ],
    },
    {
      id: 'help',
      label: 'Help',
      items: [
        { kind: 'action', label: 'Help', shortcut: shortcut('help'), onSelect: () => onOpenHelp() },
        { kind: 'action', label: 'Shortcuts', onSelect: () => onOpenHelp('keys') },
        { kind: 'action', label: 'Take the tour', onSelect: onStartTour },
        { kind: 'action', label: 'Examples…', onSelect: onOpenExamples },
        { kind: 'action', label: 'Set up…', onSelect: onStartSetup },
        { kind: 'action', label: 'System…', onSelect: onOpenSystem },
        { kind: 'separator' },
        { kind: 'link', label: 'Source code', href: 'https://github.com/cyambo/Spoolmark' },
        {
          kind: 'link',
          label: 'Discussions',
          href: 'https://github.com/cyambo/Spoolmark/discussions',
        },
        {
          kind: 'link',
          label: 'Notices',
          href: `${import.meta.env.BASE_URL}THIRD_PARTY_NOTICES.md`,
        },
      ],
    },
  ]

  useMenuKeys(menus)

  // In the desktop app the OS shows these menus, so the page doesn't.
  const desktop = desktopBridge()
  const sent = useRef('')
  useEffect(() => {
    if (!desktop) return
    window.spoolmarkMenuCommand = (id) => {
      // An open dialog covers the in-page menus; the OS menu must wait too.
      if (document.querySelector('dialog[open], [aria-modal="true"]')) return
      runMenuCommand(menus, id, (href) => window.open(href, '_blank', 'noreferrer'))
    }
    const data = toDesktopMenus(menus)
    const json = JSON.stringify(data)
    if (json === sent.current) return
    sent.current = json
    desktop.setMenus(data)
  })

  return (
    <>
      {!desktop && <MenuBar menus={menus} />}
      <input
        ref={modelInput}
        type="file"
        accept={MODEL_ACCEPT}
        hidden
        onChange={(e) => {
          openModelFile(store, e.target.files?.[0])
          // Clear so choosing the same file again still fires onChange.
          e.target.value = ''
        }}
      />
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
      <input
        ref={projectInput}
        type="file"
        accept={PROJECT_ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) store.openProjectFile(file)
          e.target.value = ''
        }}
      />
      <input
        ref={settingsInput}
        type="file"
        accept={SETTINGS_ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) openSettingsFile(file)
          e.target.value = ''
        }}
      />
      <RestoreSettingsDialog pending={restore} onRestore={applyRestore} onClose={() => setRestore(null)} />
    </>
  )
}
