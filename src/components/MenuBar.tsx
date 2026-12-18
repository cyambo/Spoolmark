import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

/**
 * A row of floating menu pills (File, Edit, View, Help) at the top of the 3D
 * view. It follows the ARIA menubar pattern: ← → move between the titles,
 * ↓ / Enter opens a menu, ↑ ↓ move through it, Esc closes it. While one
 * menu is open, pointing at another title opens that one instead, as in a
 * desktop menu bar.
 */

export type MenuItem =
  | {
      kind: 'action'
      label: string
      /** An existing shortcut, shown on the right; never a new one. */
      shortcut?: string
      disabled?: boolean
      title?: string
      onSelect: () => void
    }
  | { kind: 'check'; label: string; checked: boolean; title?: string; onSelect: () => void }
  | { kind: 'radio'; label: string; checked: boolean; title?: string; onSelect: () => void }
  | { kind: 'link'; label: string; href: string; title?: string }
  | { kind: 'heading'; label: string }
  | { kind: 'separator' }

export type Menu = { id: string; label: string; items: MenuItem[] }

export function MenuBar({ menus, label = 'Menu' }: { menus: Menu[]; label?: string }) {
  const [open, setOpen] = useState<number | null>(null)
  // The title that takes Tab focus (roving tabindex).
  const [active, setActive] = useState(0)
  const barRef = useRef<HTMLDivElement>(null)
  const titleRefs = useRef<(HTMLButtonElement | null)[]>([])
  // Which item to focus once the open menu has rendered.
  const focusOnOpen = useRef<'first' | 'last' | null>(null)

  // The open menu's items that take focus (disabled ones are skipped).
  const enabledItems = () =>
    Array.from(
      barRef.current?.querySelectorAll<HTMLElement>('[role="menu"] [data-focusable="true"]') ?? [],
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
    setOpen(i)
  }

  const close = (refocusTitle: boolean) => {
    const was = open
    setOpen(null)
    if (refocusTitle && was !== null) titleRefs.current[was]?.focus()
  }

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

  const onMenuKey = (e: ReactKeyboardEvent) => {
    if (open === null) return
    const items = enabledItems()
    const at = items.indexOf(document.activeElement as HTMLElement)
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
    setOpen(null)
    fn()
  }

  const menu = open === null ? null : menus[open]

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
              {menu.items.map((item, j) => {
                switch (item.kind) {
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
                        title={item.title}
                        tabIndex={-1}
                        data-focusable="true"
                        onClick={() => run(item.onSelect)}
                      >
                        <span className="menubar-check" aria-hidden="true">
                          {item.checked ? (item.kind === 'check' ? '✓' : '•') : ''}
                        </span>
                        <span className="menubar-label">{item.label}</span>
                        <span className="menubar-shortcut" />
                      </button>
                    )
                  case 'action':
                    return (
                      <button
                        key={j}
                        type="button"
                        role="menuitem"
                        className="menubar-item"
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
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
