import { useEffect, useEffectEvent } from 'react'
import { IS_DESKTOP, IS_MAC, matchMenuKey, type MenuCommand } from '../lib/shortcuts'
import { isModalOpen, isTextEntry } from './keyTargets'
import type { Menu, MenuItem } from './MenuBar'

type CommandItem = Extract<MenuItem, { kind: 'action' | 'check' }>

function findCommand(items: MenuItem[], command: MenuCommand): CommandItem | undefined {
  for (const item of items) {
    if ((item.kind === 'action' || item.kind === 'check') && item.command === command) return item
    if (item.kind === 'submenu') {
      const found = findCommand(item.items, command)
      if (found) return found
    }
  }
}

/**
 * Run a menu item when its key is pressed, in the browser and the desktop app
 * alike. The item itself says what to do and whether it is disabled.
 */
export function useMenuKeys(menus: Menu[]) {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const match = matchMenuKey(e, IS_MAC, IS_DESKTOP)
    if (!match || !('command' in match)) return
    const withModifier = e.metaKey || e.ctrlKey || e.altKey
    // Plain letters type into a text box; ⌘S and friends still work there.
    if (isTextEntry(e.target) && (!withModifier || e.altKey)) return
    // Even when nothing runs, ⌘S must not save the web page.
    if (withModifier) e.preventDefault()
    if (e.repeat || isModalOpen()) return
    const item = findCommand(menus.flatMap((m) => m.items), match.command)
    if (!item || (item.kind === 'action' && item.disabled)) return
    e.preventDefault()
    item.onSelect()
  })
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])
}
