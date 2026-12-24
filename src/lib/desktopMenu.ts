/**
 * The desktop app (desktop/) shows the app's menus as the operating system's.
 * The menus stay defined once, in AppMenu: here they become plain data to send
 * to Electron, and a picked item's id is turned back into its command.
 */
import type { Menu, MenuItem } from '../components/MenuBar'

export type DesktopMenuItem = {
  id: string
  kind: MenuItem['kind']
  label?: string
  shortcut?: string
  disabled?: boolean
  checked?: boolean
  title?: string
}

export type DesktopMenu = { id: string; label: string; items: DesktopMenuItem[] }

export type DesktopBridge = {
  setMenus: (menus: DesktopMenu[]) => void
  /** Ask for files the OS opens with the app, including any already waiting. */
  onOpenFile: (open: (name: string, bytes: Uint8Array<ArrayBuffer>) => void) => void
}

declare global {
  interface Window {
    /** Set by the desktop app's preload script; absent in a browser. */
    spoolmarkDesktop?: DesktopBridge
    /** The desktop app calls this when an OS menu item is picked. */
    spoolmarkMenuCommand?: (id: string) => void
  }
}

export const desktopBridge = (): DesktopBridge | undefined =>
  typeof window === 'undefined' ? undefined : window.spoolmarkDesktop

const itemId = (menu: Menu, item: MenuItem) => `${menu.id}:${'label' in item ? item.label : ''}`

export function toDesktopMenus(menus: Menu[]): DesktopMenu[] {
  return menus.map((menu) => ({
    id: menu.id,
    label: menu.label,
    items: menu.items.map((item) => {
      const data: DesktopMenuItem = { id: itemId(menu, item), kind: item.kind }
      if ('label' in item) data.label = item.label
      if ('title' in item) data.title = item.title
      if (item.kind === 'action') {
        data.shortcut = item.shortcut
        data.disabled = item.disabled
      }
      if (item.kind === 'check' || item.kind === 'radio') data.checked = item.checked
      return data
    }),
  }))
}

/** Run the command behind an id; disabled and unknown items do nothing. */
export function runMenuCommand(menus: Menu[], id: string, openLink: (href: string) => void): void {
  for (const menu of menus) {
    for (const item of menu.items) {
      if (item.kind === 'separator' || item.kind === 'heading' || itemId(menu, item) !== id) continue
      if (item.kind === 'link') openLink(item.href)
      else if (!(item.kind === 'action' && item.disabled)) item.onSelect()
      return
    }
  }
}
