import { useEffect, useRef, useState } from 'react'
import type { CollapsedSidebars } from '../lib/sidebars'
import { FILAMENT_FILE_ACCEPT } from '../lib/filamentLibrary'
import { arrangeUnits, canGroup, copyIds, stickerRows } from '../lib/stickerGroups'
import { ImportClashDialog } from './sidebar/ImportClashDialog'
import { useMyFilamentFiles } from './sidebar/myFilamentFiles'
import type { StickerSettings } from './sidebar/StickerEditor'
import type { AppStore } from '../hooks/useAppStore'
import type { ThemePreference } from '../hooks/useTheme'
import { clearRecentProjects } from '../lib/recentProjects'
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
  copyShareLink,
  suggestedProjectName,
} from './appActions'
import type { HelpTopicId } from './HelpDialog'
import type { FilamentWindow } from './filamentWindow'
import type { StickerWindow } from './stickerWindow'
import { MenuBar, type Menu, type MenuItem } from './MenuBar'
import { useRecentProjects } from './useRecentProjects'
import { useMenuKeys } from './useMenuKeys'
import { SaveProjectDialog } from './SaveProjectDialog'
import { RestoreSettingsDialog, type PendingRestore } from './RestoreSettingsDialog'
import { AboutDialog } from './AboutDialog'

/**
 * The app's File / Edit / View / Stickers / Printer / Filaments / Help menus. Every item runs a command the
 * sidebar or a shortcut already has, and shows the key beside the ones that
 * have one.
 */
export function AppMenu({
  store,
  fullColor,
  onFullColorChange,
  printPreview,
  onPrintPreviewChange,
  wireframe,
  onWireframeChange,
  measuring,
  onMeasuringChange,
  layerPreview,
  onLayerPreviewChange,
  themePreference,
  onThemePreference,
  onOpenHelp,
  onStartTour,
  onStartSetup,
  onOpenExamples,
  onOpenPreferences,
  onOpenLibrary,
  onOpenFilaments,
  onOpenLogs,
  onOpenExport,
  onOpenPrinter,
  onOpenStickers,
  onOpenIcons,
  onStickerSettings,
  onReportBug,
  collapsedSidebars,
  onToggleSidebar,
}: {
  store: AppStore
  fullColor: boolean
  onFullColorChange: (fullColor: boolean) => void
  printPreview: boolean
  onPrintPreviewChange: (printPreview: boolean) => void
  wireframe: boolean
  onWireframeChange: (wireframe: boolean) => void
  measuring: boolean
  onMeasuringChange: (measuring: boolean) => void
  layerPreview: boolean
  onLayerPreviewChange: (on: boolean) => void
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
  onOpenLogs: () => void
  onOpenExport: () => void
  onOpenPrinter: (dialog: PrinterDialogId) => void
  onOpenStickers: (window: StickerWindow) => void
  onOpenIcons: () => void
  /** Open the selected sticker's Color or Settings view. */
  onStickerSettings: (kind: StickerSettings) => void
  onReportBug: () => void
  collapsedSidebars: CollapsedSidebars
  onToggleSidebar: (side: 'left' | 'right') => void
}) {
  const hiddenSlicers = useHiddenSlicers()
  const modelInput = useRef<HTMLInputElement>(null)
  const projectInput = useRef<HTMLInputElement>(null)
  const settingsInput = useRef<HTMLInputElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const filamentInput = useRef<HTMLInputElement>(null)
  const files = useMyFilamentFiles(store)
  const recent = useRecentProjects()
  const [aboutOpen, setAboutOpen] = useState(false)
  /** The name offered while the Save project dialog is open. */
  const [nameAsked, setNameAsked] = useState<string | null>(null)
  const [restore, setRestore] = useState<(PendingRestore & { backup: SettingsBackup }) | null>(null)

  /** Read a backup the user picked and show what it would change; nothing changes yet. */
  const openSettingsFile = (file: File) => {
    void file
      .arrayBuffer()
      .then((buffer) => {
        const { backup, info } = readSettingsFile(new Uint8Array(buffer))
        const groups = describeRestore(readSettings(localStorage), backup)
        if (!groups.length) {
          store.notify(`${file.name} has no settings to restore`)
          return
        }
        setRestore({ backup, info, groups, fileName: file.name })
      })
      .catch((err: unknown) => {
        store.notify(`Couldn't restore settings: ${err instanceof Error ? err.message : String(err)}`)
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
  // The sticker's place in the list: rows are stack order, bottom first.
  const rows = stickerRows(store.stickers)
  const row = rows.findIndex((r) => r.members.some((m) => m.id === sel?.id))
  const picked = store.stickers.filter((s) => store.selectedStickerIds.includes(s.id))
  const units = arrangeUnits(picked).length
  const copies = sel ? copyIds(store.stickers, sel.id).filter((id) => !store.selectedStickerIds.includes(id)) : []
  const busy = store.placeMode || !!store.repositionId
  const hasMine = store.myFilaments.length > 0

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
          kind: 'submenu',
          label: 'Open recent',
          items: recent.length
            ? [
                ...recent.map((p, i): MenuItem => ({
                  kind: 'action',
                  label: p.name,
                  // The key reopens the newest.
                  ...(i === 0 ? { shortcut: shortcut('openRecent'), command: 'openRecent' as const } : {}),
                  title: `${p.name}, as of ${new Date(p.usedAt).toLocaleString()}`,
                  onSelect: () => store.openProjectFile(new File([p.file], p.name)),
                })),
                { kind: 'separator' },
                {
                  kind: 'action',
                  label: 'Clear recent projects',
                  title: 'Empty this list and delete the copies kept in this browser',
                  onSelect: () =>
                    void clearRecentProjects().catch(() => store.notify('Couldn’t clear the recent projects')),
                },
              ]
            : [{ kind: 'action', label: 'No recent projects yet', disabled: true, onSelect: () => {} }],
        },
        {
          kind: 'action',
          label: 'Save project',
          shortcut: shortcut('saveProject'),
          command: 'saveProject',
          disabled: !hasProject,
          // The first save asks for a name; later ones reuse it.
          onSelect: () => {
            if (store.projectName) saveProject(store, store.projectName)
            else setNameAsked(suggestedProjectName(store))
          },
        },
        {
          kind: 'action',
          label: 'Save project as…',
          shortcut: shortcut('saveProjectAs'),
          command: 'saveProjectAs',
          disabled: !hasProject,
          title: 'Save under another name, which Save project then keeps using',
          onSelect: () => setNameAsked(suggestedProjectName(store)),
        },
        {
          kind: 'action',
          label: 'Copy share link',
          shortcut: shortcut('shareLink'),
          command: 'shareLink',
          disabled: !hasProject,
          title: 'A link that holds the project itself: nothing is uploaded',
          onSelect: () => copyShareLink(store),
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
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: [
        { kind: 'action', label: 'Reset view', shortcut: shortcut('resetView'), command: 'resetView', onSelect: () => store.resetView() },
        { kind: 'separator' },
        {
          kind: 'check',
          label: 'Standard',
          shortcut: shortcut('filamentColors'),
          command: 'filamentColors',
          checked: !fullColor && !printPreview && !wireframe,
          title: 'Show the stickers in the colors your filaments will print',
          onSelect: () => {
            onFullColorChange(false)
            onPrintPreviewChange(false)
            onWireframeChange(false)
          },
        },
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
        {
          kind: 'check',
          label: 'Wireframe',
          shortcut: shortcut('wireframe'),
          command: 'wireframe',
          checked: wireframe,
          title: 'Show the model as its edges',
          onSelect: () => onWireframeChange(!wireframe),
        },
        { kind: 'separator' },
        {
          kind: 'check',
          label: 'Layer preview',
          shortcut: shortcut('layerPreview'),
          command: 'layerPreview',
          checked: layerPreview,
          title: 'Cut the view off at a layer, with a slider to pick it',
          onSelect: () => onLayerPreviewChange(!layerPreview),
        },
        {
          kind: 'check',
          label: 'Measure',
          shortcut: shortcut('measure'),
          command: 'measure',
          checked: measuring,
          title: 'Click two points on the model for the distance between them',
          onSelect: () => onMeasuringChange(!measuring),
        },
        { kind: 'separator' },
        {
          kind: 'check',
          label: 'Left sidebar',
          shortcut: shortcut('leftSidebar'),
          command: 'leftSidebar',
          checked: !collapsedSidebars.left,
          title: 'Show or hide the model, printer and filament panels',
          onSelect: () => onToggleSidebar('left'),
        },
        {
          kind: 'check',
          label: 'Right sidebar',
          shortcut: shortcut('rightSidebar'),
          command: 'rightSidebar',
          checked: !collapsedSidebars.right,
          title: 'Show or hide the sticker list',
          onSelect: () => onToggleSidebar('right'),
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
          label: 'Add icon…',
          shortcut: shortcut('addIcon'),
          command: 'addIcon',
          disabled: !store.modelUrl,
          onSelect: onOpenIcons,
        },
        {
          kind: 'action',
          label: 'Add text…',
          shortcut: shortcut('addText'),
          command: 'addText',
          disabled: !store.modelUrl,
          onSelect: () => onOpenStickers('text'),
        },
        {
          kind: 'action',
          label: 'Add QR code…',
          shortcut: shortcut('addQr'),
          command: 'addQr',
          disabled: !store.modelUrl,
          onSelect: () => onOpenStickers('qr'),
        },
        {
          kind: 'action',
          label: 'Add pattern…',
          shortcut: shortcut('addPattern'),
          command: 'addPattern',
          disabled: !store.modelUrl,
          onSelect: () => onOpenStickers('pattern'),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Color…',
          shortcut: shortcut('stickerColor'),
          command: 'stickerColor',
          disabled: !sel || !!sel.locked || busy,
          onSelect: () => onStickerSettings('color'),
        },
        {
          kind: 'action',
          label: 'Paint area…',
          shortcut: shortcut('paintArea'),
          command: 'paintArea',
          disabled: !sel || !!sel.locked || busy,
          onSelect: () => sel && store.startAreaPaint(sel.id),
        },
        {
          kind: 'action',
          label: 'Sticker settings…',
          shortcut: shortcut('stickerSettings'),
          command: 'stickerSettings',
          disabled: !sel || !!sel.locked || busy,
          onSelect: () => onStickerSettings('edit'),
        },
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
        {
          kind: 'action',
          label: 'Deselect sticker',
          shortcut: shortcut('deselect'),
          disabled: !sel,
          onSelect: () => store.setSelectedStickerId(null),
        },
        {
          kind: 'action',
          label: 'Select all stickers',
          shortcut: shortcut('selectAll'),
          disabled: !store.stickers.length || store.placeMode,
          onSelect: store.selectAllStickers,
        },
        {
          kind: 'action',
          label: 'Select copies',
          shortcut: shortcut('selectCopies'),
          command: 'selectCopies',
          title: 'Select every sticker that uses the same image',
          disabled: !copies.length,
          onSelect: store.selectCopies,
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Raise',
          shortcut: shortcut('moveUp'),
          command: 'moveUp',
          title: 'Print over the sticker above it in the list',
          disabled: !sel || row >= rows.length - 1,
          onSelect: () => sel && store.moveSticker(sel.id, 1),
        },
        {
          kind: 'action',
          label: 'Lower',
          shortcut: shortcut('moveDown'),
          command: 'moveDown',
          title: 'Print under the sticker below it in the list',
          disabled: !sel || row <= 0,
          onSelect: () => sel && store.moveSticker(sel.id, -1),
        },
        {
          kind: 'action',
          label: 'Group',
          shortcut: shortcut('group'),
          command: 'group',
          title: 'Keep the selected stickers together: a click selects them all',
          disabled: !canGroup(store.stickers, store.selectedStickerIds) || picked.some((s) => s.locked),
          onSelect: store.groupSelected,
        },
        {
          kind: 'action',
          label: 'Ungroup',
          shortcut: shortcut('ungroup'),
          command: 'ungroup',
          disabled: !picked.some((s) => s.groupId && !s.locked),
          onSelect: store.ungroupSelected,
        },
        {
          kind: 'submenu',
          label: 'Align',
          items: (
            [
              ['Left', 'alignLeft', 'left'],
              ['Center', 'alignCenter', 'center'],
              ['Right', 'alignRight', 'right'],
              ['Top', 'alignTop', 'top'],
              ['Middle', 'alignMiddle', 'middle'],
              ['Bottom', 'alignBottom', 'bottom'],
              ['Space across', 'spreadAcross', 'spreadAcross'],
              ['Space down', 'spreadDown', 'spreadDown'],
            ] as const
          ).map(([label, command, how]): MenuItem => ({
            kind: 'action',
            label,
            shortcut: shortcut(command),
            command,
            disabled: busy || units < (how.startsWith('spread') ? 3 : 2),
            onSelect: () => store.arrangeSelected(how),
          })),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Delete sticker',
          shortcut: shortcut('delete'),
          disabled: !sel || !!sel.locked,
          onSelect: () => store.removeStickers(store.selectedStickerIds),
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
                  layerHeightMm: store.layerHeightMm,
                  mixSublayers: store.mixSublayers,
                }),
                onSelect: () => store.applySavedPrinter(p.id),
              }))
            : [{ kind: 'action', label: 'No saved printers yet', disabled: true, onSelect: () => {} }],
        },
        { kind: 'action', label: 'Save current…', onSelect: () => onOpenPrinter('save') },
        { kind: 'action', label: 'Select printer model…', onSelect: () => onOpenPrinter('model') },
        { kind: 'action', label: 'Create custom printer…', onSelect: () => onOpenPrinter('custom') },
        { kind: 'separator' },
        { kind: 'action', label: 'Filament setup…', disabled: !store.printer, onSelect: () => onOpenPrinter('setup') },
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
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Printer settings…',
          shortcut: shortcut('printerSettings'),
          command: 'printerSettings',
          onSelect: () => onOpenPrinter('settings'),
        },
      ],
    },
    {
      id: 'filaments',
      label: 'Filaments',
      items: [
        {
          kind: 'action',
          label: 'Paint model…',
          shortcut: shortcut('paintModel'),
          command: 'paintModel',
          disabled: !store.modelUrl || busy,
          onSelect: () => store.startModelPaint(),
        },
        {
          kind: 'action',
          label: 'Add filament…',
          shortcut: shortcut('addFilament'),
          command: 'addFilament',
          onSelect: () => onOpenFilaments('add'),
        },
        {
          kind: 'action',
          label: 'My filaments…',
          shortcut: shortcut('myFilaments'),
          command: 'myFilaments',
          onSelect: onOpenLibrary,
        },
        { kind: 'action', label: 'Suggest filaments…', onSelect: () => onOpenFilaments('suggest') },
        { kind: 'action', label: 'Browse FilamentColors…', onSelect: () => onOpenFilaments('browse') },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Import filaments…',
          title: 'Add to My filaments from a Spoolmark, HueForge or Spoolman file, an OpenPrintTag file (.bin) or a Flipper Zero NFC file (.nfc)',
          onSelect: () => filamentInput.current?.click(),
        },
        {
          kind: 'action',
          label: 'Export filaments',
          title: 'Download My filaments as a filament library file (.json)',
          disabled: !hasMine,
          onSelect: () => files.exportList(store.myFilaments),
        },
        {
          kind: 'action',
          label: 'Export for HueForge',
          title: 'Download My filaments as a HueForge filament library (.json)',
          disabled: !hasMine,
          onSelect: () => files.exportHueForge(store.myFilaments),
        },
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
        { kind: 'action', label: 'Show logs…', onSelect: onOpenLogs },
        { kind: 'separator' },
        {
          kind: 'action',
          label: 'Report a bug…',
          shortcut: shortcut('reportBug'),
          command: 'reportBug',
          title: 'Open a GitHub issue with diagnostics filled in. Nothing is sent until you submit it.',
          onSelect: onReportBug,
        },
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
        { kind: 'separator' },
        { kind: 'action', label: 'About Spoolmark…', onSelect: () => setAboutOpen(true) },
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
        ref={filamentInput}
        type="file"
        aria-label="Import filaments"
        accept={FILAMENT_FILE_ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          files.importFile(file)
          // The table shows what arrived.
          onOpenLibrary()
        }}
      />
      <ImportClashDialog {...files.clashDialog} />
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
      <SaveProjectDialog
        suggested={nameAsked}
        onSave={(name) => {
          setNameAsked(null)
          saveProject(store, name)
        }}
        onClose={() => setNameAsked(null)}
      />
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
      <RestoreSettingsDialog pending={restore} onRestore={applyRestore} onClose={() => setRestore(null)} />
    </>
  )
}
