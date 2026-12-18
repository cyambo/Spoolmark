/**
 * Labels for the app's existing keyboard shortcuts, written the way each
 * platform writes its own: ⌘ and ⇧ on a Mac, Ctrl+ elsewhere. The menus and
 * button tooltips show these, so they only list keys the app already
 * handles (App.tsx); they never invent new ones.
 */

export type ShortcutId =
  | 'undo'
  | 'redo'
  | 'duplicate'
  | 'delete'
  | 'hide'
  | 'lock'
  | 'reposition'
  | 'help'

export function isMacPlatform(platform: string): boolean {
  return /Mac|iPhone|iPad/.test(platform)
}

/**
 * Redo answers to both Mod+Shift+Z and Mod+Y, but each platform shows its
 * usual one: ⌘Y opens History in Chrome on a Mac, so the Mac shows ⇧⌘Z.
 */
export function shortcutLabel(id: ShortcutId, mac: boolean): string {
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
    case 'help':
      return '?'
  }
}

/** The running browser's labels. */
export const IS_MAC = typeof navigator !== 'undefined' && isMacPlatform(navigator.platform)

export function shortcut(id: ShortcutId): string {
  return shortcutLabel(id, IS_MAC)
}
