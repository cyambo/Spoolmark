import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { icons } from '@phosphor-icons/core'
import { defaultIconColor, iconSvg, searchIcons } from '../lib/phosphorIcons'
import { onDialogClosed } from './onDialogClosed'

// Built into this chunk, so picking an icon asks no other site for anything.
const FILES = import.meta.glob<string>('/node_modules/@phosphor-icons/core/assets/fill/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
})

const ICONS = icons.flatMap((icon) => {
  const svg = FILES[`/node_modules/@phosphor-icons/core/assets/fill/${icon.name}-fill.svg`]
  return svg ? [{ name: icon.name as string, tags: icon.tags as readonly string[], svg }] : []
})

/**
 * Add icon…: pick a Phosphor icon, then place it like an image. The grid is in
 * the theme's text color; the sticker's own color is changed afterwards, under
 * its Color button.
 */
export function IconPickerDialog({
  open,
  onClose,
  onPick,
  filaments,
  objectColor,
}: {
  open: boolean
  onClose: () => void
  /** The chosen icon as an SVG file, named after the icon. */
  onPick: (file: File) => void
  filaments: readonly { color: string }[]
  objectColor: string | undefined
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const found = useMemo(() => searchIcons(ICONS, query), [query])

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])

  const choose = (name: string, svg: string, button: HTMLButtonElement) => {
    const drawn = button.querySelector('svg')?.getBBox()
    onClose()
    const color = defaultIconColor(filaments, objectColor)
    onPick(new File([iconSvg(svg, color, drawn)], `${name}.svg`, { type: 'image/svg+xml' }))
  }

  return (
    <dialog
      ref={ref}
      className="help-dialog icon-picker"
      aria-labelledby="icon-picker-title"
      onClose={onDialogClosed(onClose)}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {open ? (
        <div className="icon-picker-body">
          <header className="help-dialog-head">
            <h2 id="icon-picker-title">Icons</h2>
            <button type="button" className="btn ghost" onClick={onClose}>
              Close
            </button>
          </header>
          <div className="icon-picker-controls">
            <input
              type="search"
              aria-label="Search icons"
              placeholder="Search icons (heart, home, star…)"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="icon-picker-content">
            {found.length ? (
              <IconGrid icons={found} onChoose={choose} />
            ) : (
              <p className="meta">No icons match.</p>
            )}
          </div>
        </div>
      ) : null}
    </dialog>
  )
}

const IconGrid = memo(function IconGrid({
  icons,
  onChoose,
}: {
  icons: typeof ICONS
  onChoose: (name: string, svg: string, button: HTMLButtonElement) => void
}) {
  return (
    <ul className="icon-grid">
      {icons.map(({ name, svg }) => (
        <li key={name}>
          <button
            type="button"
            title={name.replaceAll('-', ' ')}
            aria-label={name.replaceAll('-', ' ')}
            onClick={(e) => onChoose(name, svg, e.currentTarget)}
            // Our own build's files from the Phosphor package, not user input.
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </li>
      ))}
    </ul>
  )
})
