import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { icons } from '@phosphor-icons/core'
import { defaultIconColor, gridStep, iconSvg, searchIcons } from '../lib/phosphorIcons'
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
 * Add icon…: pick a Phosphor icon from the grid, check it large beside it, then
 * place it like an image. Both are in the theme's text color; the sticker's own
 * color is changed afterwards, under its Color button.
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
  const grid = useRef<HTMLUListElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const found = useMemo(() => searchIcons(ICONS, query), [query])
  // A search that hides the selected icon leaves nothing to place.
  const index = found.findIndex((i) => i.name === selected)
  const icon = index < 0 ? null : found[index]

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])

  const place = () => {
    if (!icon) return
    const drawn = preview.current?.querySelector('svg')?.getBBox()
    const color = defaultIconColor(filaments, objectColor)
    onClose()
    onPick(
      new File([iconSvg(icon.svg, color, drawn)], `${icon.name}.svg`, { type: 'image/svg+xml' }),
    )
  }

  // A stable callback, so picking a cell redraws two cells and not all of them.
  const placeRef = useRef(place)
  useEffect(() => {
    placeRef.current = place
  })
  const placeSelected = useCallback(() => placeRef.current(), [])

  const onKeyDown = (e: KeyboardEvent) => {
    const inSearch = e.target instanceof HTMLInputElement
    const inGrid = grid.current?.contains(e.target as Node) ?? false
    if (e.key === 'Enter' && icon && (inSearch || inGrid)) {
      e.preventDefault()
      place()
      return
    }
    // In the search box, Left and Right stay with the text cursor.
    if (!inGrid && !(inSearch && e.key === 'ArrowDown')) return
    const cells = grid.current?.querySelectorAll('button')
    if (!cells?.length) return
    const top = cells[0].offsetTop
    let columns = 1
    while (columns < cells.length && cells[columns].offsetTop === top) columns++
    const next = inSearch ? Math.max(0, index) : gridStep(Math.max(0, index), e.key, columns, cells.length)
    if (next === null) return
    // Not the app's arrows too, which would nudge the selected sticker.
    e.preventDefault()
    e.stopPropagation()
    setSelected(found[next].name)
    cells[next].focus()
  }

  return (
    <dialog
      ref={ref}
      className="help-dialog icon-picker"
      aria-labelledby="icon-picker-title"
      onClose={onDialogClosed(onClose)}
      onKeyDown={onKeyDown}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {open ? (
        <div className="icon-picker-body">
          <header className="help-dialog-head">
            <h2 id="icon-picker-title">Icons</h2>
            <input
              type="search"
              className="icon-picker-search"
              aria-label="Search icons"
              placeholder="Search icons…"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </header>
          <div className="icon-picker-split">
            <div className="icon-picker-content">
              {found.length ? (
                <ul className="icon-grid" ref={grid}>
                  {found.map(({ name, svg }, i) => (
                    <IconCell
                      key={name}
                      name={name}
                      svg={svg}
                      selected={name === selected}
                      // One tab stop for the whole grid; arrows move inside it.
                      tabbable={i === Math.max(0, index)}
                      onSelect={setSelected}
                      onPlace={placeSelected}
                    />
                  ))}
                </ul>
              ) : (
                <p className="meta">No icons match.</p>
              )}
            </div>
            <div className="icon-picker-preview">
              {icon ? (
                <>
                  <div
                    ref={preview}
                    className="icon-picker-large"
                    // Our own build's files from the Phosphor package, not user input.
                    dangerouslySetInnerHTML={{ __html: icon.svg }}
                  />
                  <p>{icon.name.replaceAll('-', ' ')}</p>
                </>
              ) : (
                <p className="meta">Select an icon to see it here.</p>
              )}
            </div>
          </div>
          <footer className="icon-picker-actions">
            <button type="button" className="btn ghost" onClick={onClose}>
              Close
            </button>
            <button type="button" className="btn primary" disabled={!icon} onClick={place}>
              Place
            </button>
          </footer>
        </div>
      ) : null}
    </dialog>
  )
}

const IconCell = memo(function IconCell({
  name,
  svg,
  selected,
  tabbable,
  onSelect,
  onPlace,
}: {
  name: string
  svg: string
  selected: boolean
  tabbable: boolean
  onSelect: (name: string) => void
  onPlace: () => void
}) {
  return (
    <li>
      <button
        type="button"
        title={name.replaceAll('-', ' ')}
        aria-label={name.replaceAll('-', ' ')}
        aria-pressed={selected}
        tabIndex={tabbable ? 0 : -1}
        onClick={() => onSelect(name)}
        onDoubleClick={onPlace}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    </li>
  )
})
