/**
 * Labels for the app's existing keyboard shortcuts, written the way each
 * platform writes its own: ⌘ and ⇧ on a Mac, Ctrl+ elsewhere. The menus and
 * button tooltips show these. Sticker keys are handled in App.tsx; menu keys
 * are matched here and handled by the menus (AppMenu and MenuBar).
 */

export type ShortcutId =
  | 'undo'
  | 'redo'
  | 'duplicate'
  | 'delete'
  | 'hide'
  | 'lock'
  | 'reposition'
  | 'deselect'
  | 'selectAll'
  | 'help'
  | MenuCommand

/** Menu items whose keys the menus handle themselves (see matchMenuKey). */
export type MenuCommand =
  | 'newProject'
  | 'openProject'
  | 'openRecent'
  | 'saveProject'
  | 'saveProjectAs'
  | 'shareLink'
  | 'openModel'
  | 'export'
  | 'preferences'
  | 'addImage'
  | 'addIcon'
  | 'addText'
  | 'addQr'
  | 'addPattern'
  | 'paintArea'
  | 'paintModel'
  | 'resetView'
  | 'filamentColors'
  | 'fullColor'
  | 'printPreview'
  | 'wireframe'
  | 'layerPreview'
  | 'measure'
  | 'leftSidebar'
  | 'rightSidebar'
  | 'stickerColor'
  | 'stickerSettings'
  | 'moveUp'
  | 'moveDown'
  | 'group'
  | 'ungroup'
  | 'selectCopies'
  | 'alignLeft'
  | 'alignCenter'
  | 'alignRight'
  | 'alignTop'
  | 'alignMiddle'
  | 'alignBottom'
  | 'spreadAcross'
  | 'spreadDown'
  | 'printerSettings'
  | 'addFilament'
  | 'myFilaments'
  | 'reportBug'

/** The letter that opens each menu with Alt (⌥ on a Mac). Filaments is L: F is File's. */
export const MENU_LETTERS: Record<string, string> = {
  file: 'F',
  edit: 'E',
  view: 'V',
  stickers: 'S',
  printer: 'P',
  filaments: 'L',
  help: 'H',
}

export function menuKeyLabel(menuId: string, mac: boolean): string {
  return mac ? `⌥${MENU_LETTERS[menuId]}` : `Alt+${MENU_LETTERS[menuId]}`
}

/**
 * Single keys, and Mod keys a browser lets a page take. ⌘N and Ctrl+N are the
 * browser's own, so New project is Alt+N there and Mod+N in the desktop app.
 */
const COMMAND_KEYS: Record<MenuCommand, { key: string; mod?: boolean; shift?: boolean; alt?: boolean }> = {
  newProject: { key: 'n', alt: true },
  openProject: { key: 'o', mod: true },
  openRecent: { key: 'l', mod: true, shift: true },
  saveProject: { key: 's', mod: true },
  saveProjectAs: { key: 's', mod: true, shift: true },
  shareLink: { key: 'y' },
  openModel: { key: 'o', mod: true, shift: true },
  export: { key: 'e', mod: true },
  preferences: { key: ',', mod: true },
  addImage: { key: 'i' },
  addIcon: { key: 'n' },
  addText: { key: 't' },
  addQr: { key: 'q' },
  addPattern: { key: 'x' },
  paintArea: { key: 'd' },
  paintModel: { key: 'k' },
  resetView: { key: '0' },
  filamentColors: { key: 'f' },
  fullColor: { key: 'c' },
  printPreview: { key: 'p' },
  wireframe: { key: 'w' },
  layerPreview: { key: 'v' },
  measure: { key: 'u' },
  leftSidebar: { key: '1' },
  rightSidebar: { key: '2' },
  stickerColor: { key: 'o' },
  stickerSettings: { key: 'e' },
  moveUp: { key: ']', mod: true },
  moveDown: { key: '[', mod: true },
  group: { key: 'g', mod: true },
  ungroup: { key: 'g', mod: true, shift: true },
  selectCopies: { key: 'i', shift: true },
  alignLeft: { key: 'l', shift: true },
  alignCenter: { key: 'c', shift: true },
  alignRight: { key: 'r', shift: true },
  alignTop: { key: 't', shift: true },
  alignMiddle: { key: 'm', shift: true },
  alignBottom: { key: 'b', shift: true },
  spreadAcross: { key: 'h', shift: true },
  spreadDown: { key: 'v', shift: true },
  printerSettings: { key: 's' },
  addFilament: { key: 'a' },
  myFilaments: { key: 'm' },
  reportBug: { key: 'b' },
}

const commandKey = (id: MenuCommand, desktop: boolean) =>
  id === 'newProject' && desktop ? { key: 'n', mod: true } : COMMAND_KEYS[id]

export function isMacPlatform(platform: string): boolean {
  return /Mac|iPhone|iPad/.test(platform)
}

/**
 * Redo answers to both Mod+Shift+Z and Mod+Y, but each platform shows its
 * usual one: ⌘Y opens History in Chrome on a Mac, so the Mac shows ⇧⌘Z.
 */
export function shortcutLabel(id: ShortcutId, mac: boolean, desktop = false): string {
  const mod = (key: string) => (mac ? `⌘${key}` : `Ctrl+${key}`)
  switch (id) {
    case 'undo':
      return mod('Z')
    case 'redo':
      return mac ? '⇧⌘Z' : 'Ctrl+Y'
    case 'duplicate':
      return mod('D')
    case 'delete':
      // A Mac's Delete key is Backspace, which the app also takes.
      return mac ? '⌫' : 'Del'
    case 'hide':
      return 'H'
    case 'lock':
      return 'L'
    case 'reposition':
      return 'R'
    case 'deselect':
      return 'Esc'
    case 'selectAll':
      return mod('A')
    case 'help':
      return '?'
    default: {
      // Mac order: ⌥ ⇧ ⌘, then the key.
      const k = commandKey(id, desktop)
      const key = k.key.toUpperCase()
      if (mac) return `${k.alt ? '⌥' : ''}${k.shift ? '⇧' : ''}${k.mod ? '⌘' : ''}${key}`
      return `${k.mod ? 'Ctrl+' : ''}${k.alt ? 'Alt+' : ''}${k.shift ? 'Shift+' : ''}${key}`
    }
  }
}

export type KeyPress = Pick<
  KeyboardEvent,
  'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'
>

export type MenuKey = { menu: string } | { command: MenuCommand }

/**
 * The menu or menu command a key press asks for, or null. Numpad keys move
 * the view, so they never match.
 */
export function matchMenuKey(e: KeyPress, mac: boolean, desktop: boolean): MenuKey | null {
  if (e.code.startsWith('Numpad')) return null
  const mod = mac ? e.metaKey : e.ctrlKey
  // The other platform's modifier is never part of a key here. This also
  // leaves AltGr alone, which arrives as Ctrl+Alt.
  if (mac ? e.ctrlKey : e.metaKey) return null
  // ⌥ types another character on a Mac (⌥F is ƒ), so read the physical key.
  const physical = /^Key([A-Z])$/.exec(e.code)?.[1]
  const typed = /^[a-z0-9,]$/i.test(e.key) ? e.key : (physical ?? e.key)
  const key = (e.altKey && mac ? (physical ?? typed) : typed).toLowerCase()

  // The desktop app has the operating system's menu bar, which opens itself.
  if (e.altKey && !mod && !e.shiftKey && !desktop) {
    const menu = Object.keys(MENU_LETTERS).find((id) => MENU_LETTERS[id].toLowerCase() === key)
    if (menu) return { menu }
  }
  for (const command of Object.keys(COMMAND_KEYS) as MenuCommand[]) {
    const k = commandKey(command, desktop)
    if (k.key === key && !!k.mod === mod && !!k.alt === e.altKey && !!k.shift === e.shiftKey) {
      return { command }
    }
  }
  return null
}

/** The running browser's labels. */
export const IS_MAC = typeof navigator !== 'undefined' && isMacPlatform(navigator.platform)

/** True inside the desktop app (its preload script sets this). */
export const IS_DESKTOP = typeof window !== 'undefined' && 'spoolmarkDesktop' in window

export function shortcut(id: ShortcutId): string {
  return shortcutLabel(id, IS_MAC, IS_DESKTOP)
}
