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
  items?: DesktopMenuItem[]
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

const itemId = (parent: string, item: MenuItem) => `${parent}:${'label' in item ? item.label : ''}`

function toDesktopItem(parent: string, item: MenuItem): DesktopMenuItem {
  const data: DesktopMenuItem = { id: itemId(parent, item), kind: item.kind }
  if ('label' in item) data.label = item.label
  if ('title' in item) data.title = item.title
  if (item.kind === 'action') {
    data.shortcut = item.shortcut
    data.disabled = item.disabled
  }
  if (item.kind === 'check' || item.kind === 'radio') data.checked = item.checked
  if (item.kind === 'check') data.shortcut = item.shortcut
  if (item.kind === 'submenu') data.items = item.items.map((i) => toDesktopItem(data.id, i))
  return data
}

export function toDesktopMenus(menus: Menu[]): DesktopMenu[] {
  return menus.map((menu) => ({
    id: menu.id,
    label: menu.label,
    items: menu.items.map((item) => toDesktopItem(menu.id, item)),
  }))
}

/** Run the command behind an id; disabled and unknown items do nothing. */
export function runMenuCommand(menus: Menu[], id: string, openLink: (href: string) => void): void {
  const run = (parent: string, items: MenuItem[]): boolean =>
    items.some((item) => {
      if (item.kind === 'separator' || item.kind === 'heading') return false
      if (item.kind === 'submenu') return run(itemId(parent, item), item.items)
      if (itemId(parent, item) !== id) return false
      if (item.kind === 'link') openLink(item.href)
      else if (!(item.kind === 'action' && item.disabled)) item.onSelect()
      return true
    })
  menus.some((menu) => run(menu.id, menu.items))
}
