import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  filterPrinterGroups,
  NO_PRINTER,
  printerMatches,
  type PrinterProfile,
} from '../../lib/printerProfiles'

export const KEEP_LABEL = "Keep the slicer's printer"

/**
 * The Printer menu: a text field that is also the dropdown. Typing filters the
 * list (every word must appear in the maker or model, see printerMatches), and
 * the arrow keys, Enter and Escape work as in a native select. Several hundred
 * printers are too many to scroll through, which is why it isn't a <select>.
 */
export function PrinterPicker({
  id,
  value,
  selected,
  custom,
  groups,
  onChange,
}: {
  id: string
  /** The picked printer id, or NO_PRINTER. */
  value: string
  /** The picked printer, for its label; null when none is picked. */
  selected: PrinterProfile | null
  custom: readonly PrinterProfile[]
  groups: { brand: string; printers: PrinterProfile[] }[]
  onChange: (id: string) => void
}) {
  const listId = useId()
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)

  const sections = useMemo(() => {
    const out: { label: string | null; options: { id: string; label: string }[] }[] = []
    // Without a search the list starts with "keep", as the old menu did; with
    // one, Enter should pick the first printer that matches.
    if (!query.trim()) out.push({ label: null, options: [{ id: NO_PRINTER, label: KEEP_LABEL }] })
    const mine = custom.filter((p) => printerMatches(p, query))
    if (mine.length) out.push({ label: 'Custom', options: mine })
    for (const g of filterPrinterGroups(groups, query)) out.push({ label: g.brand, options: g.printers })
    return out
  }, [custom, groups, query])
  const flat = useMemo(() => sections.flatMap((s) => s.options), [sections])
  const optionId = (i: number) => `${listId}-${i}`

  const openList = () => {
    if (open) return
    setQuery('')
    setOpen(true)
  }

  // On opening, start at the picked printer so the list shows where it is.
  useEffect(() => {
    if (!open) return
    const i = flat.findIndex((o) => o.id === value)
    setActive(query.trim() || i < 0 ? 0 : i)
    // Only when the list opens or the search changes, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, query])

  useEffect(() => {
    if (!open) return
    list.current
      ?.querySelector<HTMLElement>(`[id="${optionId(active)}"]`)
      ?.scrollIntoView({ block: 'nearest' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active])

  const choose = (id: string) => {
    setOpen(false)
    setQuery('')
    if (id !== value) onChange(id)
  }

  const shownLabel = selected?.label ?? KEEP_LABEL
  let index = 0

  return (
    <div className="printer-picker">
      <input
        ref={input}
        id={id}
        type="text"
        role="combobox"
        className="select-input printer-picker-input"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && flat.length ? optionId(active) : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={open ? 'Type a maker or model' : undefined}
        value={open ? query : shownLabel}
        // Opening on focus would pop the list back up whenever a dialog hands
        // focus back; selecting the label instead lets typing replace it.
        onFocus={(e) => e.target.select()}
        onClick={openList}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setOpen(true)
          setQuery(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (!open) return openList()
            const step = e.key === 'ArrowDown' ? 1 : -1
            setActive((a) => Math.min(Math.max(a + step, 0), Math.max(flat.length - 1, 0)))
          } else if (e.key === 'Enter') {
            if (!open) return
            e.preventDefault()
            if (flat[active]) choose(flat[active].id)
          } else if (e.key === 'Escape' && open) {
            e.preventDefault()
            e.stopPropagation()
            setOpen(false)
            setQuery('')
          }
        }}
      />
      <span className="printer-picker-arrow" aria-hidden>
        ▾
      </span>
      {open && (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label="Printers"
          className="printer-picker-list"
          // Keep focus in the field, so a click picks rather than blurs first.
          onMouseDown={(e) => e.preventDefault()}
        >
          {flat.length === 0 ? (
            <li className="printer-picker-empty">No printer matches “{query.trim()}”.</li>
          ) : (
            sections.map((s) => (
              <li key={s.label ?? 'keep'} role="presentation">
                {s.label && (
                  <div className="printer-picker-group" aria-hidden>
                    {s.label}
                  </div>
                )}
                <ul role="group" aria-label={s.label ?? undefined}>
                  {s.options.map((o) => {
                    const i = index++
                    return (
                      <li
                        key={o.id}
                        id={optionId(i)}
                        role="option"
                        aria-selected={o.id === value}
                        className={`printer-picker-option${i === active ? ' active' : ''}`}
                        onMouseEnter={() => setActive(i)}
                        onClick={() => {
                          choose(o.id)
                          input.current?.blur()
                        }}
                      >
                        {o.label}
                      </li>
                    )
                  })}
                </ul>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  )
}
