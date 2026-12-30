import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { IS_MAC, matchMenuKey, menuKeyLabel, type MenuCommand } from '../lib/shortcuts'
import { isModalOpen, isTextEntry } from './keyTargets'

/**
 * A row of floating menu pills (File, Edit, View, Help) at the top of the 3D
 * view. It follows the ARIA menubar pattern: ← → move between the titles,
 * ↓ / Enter opens a menu, ↑ ↓ move through it, Esc closes it. Alt (⌥) with
 * a menu's letter opens it from anywhere. While one
 * menu is open, pointing at another title opens that one instead, as in a
 * desktop menu bar.
 */

export type MenuItem =
  | {
      kind: 'action'
      label: string
      /** The item's key, shown on the right. */
      shortcut?: string
      /** Set when the menus run that key themselves (useMenuKeys). */
      command?: MenuCommand
      disabled?: boolean
      title?: string
      onSelect: () => void
    }
  | {
      kind: 'check'
      label: string
      checked: boolean
      title?: string
      shortcut?: string
      command?: MenuCommand
      onSelect: () => void
    }
  | { kind: 'radio'; label: string; checked: boolean; title?: string; onSelect: () => void }
  | { kind: 'link'; label: string; href: string; title?: string }
  | { kind: 'heading'; label: string }
  | { kind: 'separator' }
  /** Opens a popout beside the menu. */
  | { kind: 'submenu'; label: string; items: MenuItem[] }

export type Menu = { id: string; label: string; items: MenuItem[] }

export function MenuBar({ menus, label = 'Menu' }: { menus: Menu[]; label?: string }) {
  const [open, setOpen] = useState<number | null>(null)
  // The title that takes Tab focus (roving tabindex).
  const [active, setActive] = useState(0)
  const barRef = useRef<HTMLDivElement>(null)
  const titleRefs = useRef<(HTMLButtonElement | null)[]>([])
  // The submenu (by index) popped out of the open menu.
  const [sub, setSub] = useState<number | null>(null)
  const focusSub = useRef(false)
  // Which item to focus once the open menu has rendered.
  const focusOnOpen = useRef<'first' | 'last' | null>(null)

  // The items of one menu or submenu that take focus (disabled ones are skipped).
  const enabledItems = (within = barRef.current?.querySelector('[role="menu"]')) =>
    Array.from(within?.querySelectorAll<HTMLElement>('[data-focusable="true"]') ?? []).filter(
      (el) => el.closest('[role="menu"]') === within,
    )

  // A click anywhere outside the bar closes the open menu, and so does Esc
  // wherever the focus is (the menu's own keys handle it first when it has
  // the focus).
  useEffect(() => {
    if (open === null) return
    const onPointerDown = (e: PointerEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setOpen(null)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setOpen(null)
      titleRefs.current[open]?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  // Before paint, so a key pressed right after a menu opens (or the one it
  // replaced unmounts) never lands on the page instead.
  useLayoutEffect(() => {
    const popout = barRef.current?.querySelector<HTMLElement>('.menubar-submenu')
    if (popout) {
      // To the left instead when there is no room on the right.
      popout.classList.toggle(
        'flip',
        popout.parentElement!.getBoundingClientRect().right + popout.offsetWidth > window.innerWidth,
      )
      if (focusSub.current) enabledItems(popout)[0]?.focus()
    }
    focusSub.current = false
    if (open === null || !focusOnOpen.current) return
    const where = focusOnOpen.current
    focusOnOpen.current = null
    const items = enabledItems()
    const item = where === 'first' ? items[0] : items[items.length - 1]
    // A menu with nothing to choose (Edit with no sticker selected) keeps
    // the focus on its title, so the arrow keys and Esc still work.
    ;(item ?? titleRefs.current[open])?.focus()
  })

  const openMenu = (i: number, focus: 'first' | 'last' | null) => {
    focusOnOpen.current = focus
    setActive(i)
    setSub(null)
    setOpen(i)
  }

  const close = (refocusTitle: boolean) => {
    const was = open
    setOpen(null)
    if (refocusTitle && was !== null) titleRefs.current[was]?.focus()
  }

  // Alt (⌥) and a letter opens a menu; a command's key closes the open one,
  // so the command's window isn't left under it.
  const onMenuLetter = useEffectEvent((e: KeyboardEvent) => {
    if (isTextEntry(e.target) || isModalOpen()) return
    const match = matchMenuKey(e, IS_MAC, false)
    if (!match) return
    if ('command' in match) {
      setOpen(null)
      return
    }
    const i = menus.findIndex((m) => m.id === match.menu)
    if (i < 0) return
    e.preventDefault()
    if (open === i) close(true)
    else openMenu(i, 'first')
  })
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onMenuLetter(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  const step = (i: number, by: number) => (i + by + menus.length) % menus.length

  const onTitleKey = (e: ReactKeyboardEvent, i: number) => {
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowLeft': {
        e.preventDefault()
        const next = step(i, e.key === 'ArrowRight' ? 1 : -1)
        setActive(next)
        titleRefs.current[next]?.focus()
        if (open !== null) openMenu(next, null)
        break
      }
      case 'ArrowDown':
      case 'Enter':
      case ' ':
        e.preventDefault()
        openMenu(i, 'first')
        break
      case 'ArrowUp':
        e.preventDefault()
        openMenu(i, 'last')
        break
      case 'Escape':
        if (open !== null) {
          e.preventDefault()
          e.stopPropagation()
          close(true)
        }
        break
    }
  }

  const openSub = (j: number) => {
    focusSub.current = true
    setSub(j)
  }

  const closeSub = () => {
    barRef.current?.querySelector<HTMLElement>('[aria-haspopup="menu"][data-sub-open]')?.focus()
    setSub(null)
  }

  const onMenuKey = (e: ReactKeyboardEvent) => {
    if (open === null) return
    const focused = document.activeElement as HTMLElement
    const within = focused.closest('[role="menu"]')
    const inSub = !!within?.classList.contains('menubar-submenu')
    const items = enabledItems(within)
    const at = items.indexOf(focused)
    if (inSub && (e.key === 'ArrowLeft' || e.key === 'Escape')) {
      e.preventDefault()
      e.stopPropagation()
      closeSub()
      return
    }
    const opens = focused.dataset.sub
    if (opens && (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      openSub(Number(opens))
      return
    }
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        e.preventDefault()
        const by = e.key === 'ArrowDown' ? 1 : -1
        items[(at + by + items.length) % items.length]?.focus()
        break
      }
      case 'Home':
      case 'End':
        e.preventDefault()
        ;(e.key === 'Home' ? items[0] : items[items.length - 1])?.focus()
        break
      case 'ArrowRight':
      case 'ArrowLeft': {
        e.preventDefault()
        const next = step(open, e.key === 'ArrowRight' ? 1 : -1)
        openMenu(next, 'first')
        break
      }
      case 'Escape':
        // Only the menu closes: the app's own Esc (leave sticker mode) waits.
        e.preventDefault()
        e.stopPropagation()
        close(true)
        break
      case 'Tab':
        setOpen(null)
        break
    }
  }

  const run = (fn: () => void) => {
    // Close first, so a dialog the command opens gets the focus.
    setSub(null)
    setOpen(null)
    fn()
  }

  const menu = open === null ? null : menus[open]

  const renderItem = (item: MenuItem, j: number, inSub: boolean): ReactNode => {
    const leave = inSub ? {} : { onPointerEnter: () => setSub(null) }
    switch (item.kind) {
      case 'submenu':
      return (
        <div key={j} role="presentation" className="menubar-sub">
          <button
            type="button"
            role="menuitem"
            className="menubar-item"
            aria-haspopup="menu"
            aria-expanded={sub === j}
            data-sub={j}
            data-sub-open={sub === j || undefined}
            data-focusable="true"
            tabIndex={-1}
            onPointerEnter={() => setSub(j)}
            onClick={() => setSub(j)}
          >
            <span className="menubar-check" aria-hidden="true" />
            <span className="menubar-label">{item.label}</span>
            <span className="menubar-shortcut" aria-hidden="true">
              ▸
            </span>
          </button>
          {sub === j && (
            <div className="menubar-menu menubar-submenu" role="menu" aria-label={item.label}>
              {item.items.map((child, k) => renderItem(child, k, true))}
            </div>
          )}
        </div>
      )
    case 'separator':
        return <div key={j} role="separator" className="menubar-separator" />
      case 'heading':
        return (
          <div key={j} role="presentation" className="menubar-heading">
            {item.label}
          </div>
        )
      case 'link':
        return (
          <a
            key={j}
            role="menuitem"
            className="menubar-item"
          {...leave}
            href={item.href}
            target="_blank"
            rel="noreferrer"
            title={item.title}
            tabIndex={-1}
            data-focusable="true"
            onClick={() => setOpen(null)}
          >
            <span className="menubar-check" aria-hidden="true" />
            <span className="menubar-label">{item.label}</span>
            <span className="menubar-shortcut" aria-hidden="true">
              ↗
            </span>
          </a>
        )
      case 'check':
      case 'radio':
        return (
          <button
            key={j}
            type="button"
            role={item.kind === 'check' ? 'menuitemcheckbox' : 'menuitemradio'}
            aria-checked={item.checked}
            className="menubar-item"
          {...leave}
            title={item.title}
            tabIndex={-1}
            data-focusable="true"
            onClick={() => run(item.onSelect)}
          >
            <span className="menubar-check" aria-hidden="true">
              {item.checked ? (item.kind === 'check' ? '✓' : '•') : ''}
            </span>
            <span className="menubar-label">{item.label}</span>
            <span className="menubar-shortcut">{(item.kind === 'check' && item.shortcut) || ''}</span>
          </button>
        )
      case 'action':
        return (
          <button
            key={j}
            type="button"
            role="menuitem"
            className="menubar-item"
          {...leave}
            title={item.title}
            disabled={item.disabled}
            aria-disabled={item.disabled || undefined}
            tabIndex={-1}
            data-focusable={item.disabled ? 'false' : 'true'}
            onClick={() => run(item.onSelect)}
          >
            <span className="menubar-check" aria-hidden="true" />
            <span className="menubar-label">{item.label}</span>
            <span className="menubar-shortcut">{item.shortcut ?? ''}</span>
          </button>
        )
    }
  }

  return (
    <div className="menubar" role="menubar" aria-label={label} ref={barRef}>
      {menus.map((m, i) => (
        <div key={m.id} className="menubar-entry">
          <button
            ref={(el) => {
              titleRefs.current[i] = el
            }}
            type="button"
            role="menuitem"
            id={`menubar-${m.id}`}
            className={`menubar-title${open === i ? ' on' : ''}`}
            aria-haspopup="menu"
            aria-expanded={open === i}
            tabIndex={active === i ? 0 : -1}
            title={`${m.label} (${menuKeyLabel(m.id, IS_MAC)})`}
            onClick={() => (open === i ? setOpen(null) : openMenu(i, null))}
            onPointerEnter={() => {
              if (open !== null && open !== i) openMenu(i, null)
            }}
            onKeyDown={(e) => onTitleKey(e, i)}
          >
            {m.label}
          </button>
          {menu && open === i && (
            <div
              className="menubar-menu"
              role="menu"
              aria-labelledby={`menubar-${m.id}`}
              onKeyDown={onMenuKey}
            >
              {menu.items.map((item, j) => renderItem(item, j, false))}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
