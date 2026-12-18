import { useEffect, useId, useRef, type ReactNode } from 'react'
import type { HelpTopicId } from '../HelpDialog'
import { SLIDER_KEYS, useNumericDraft, useRememberedOpen, type OpenHelp } from './uiState'

export type { OpenHelp }

/** Small "?" that opens the help screen at a topic. */
export function HelpLink({
  topic,
  onHelp,
  label,
}: {
  topic: HelpTopicId
  onHelp: OpenHelp
  label: string
}) {
  return (
    <button
      type="button"
      className="help-link"
      aria-label={`Help: ${label}`}
      title={`Help: ${label}`}
      onClick={() => onHelp(topic)}
    >
      ?
    </button>
  )
}

/**
 * A sidebar panel with its heading and a help link. Click the heading to fold
 * it shut; open or shut is remembered. Its dialogs stay mounted while folded,
 * since some open from outside the panel (a file dropped on the 3D view).
 */
export function Panel({
  title,
  help,
  onHelp,
  className,
  defaultOpen = true,
  children,
}: {
  title: string
  help: HelpTopicId
  onHelp: OpenHelp
  className?: string
  /** Open or shut before the user has folded it themselves. */
  defaultOpen?: boolean
  children: ReactNode
}) {
  const id = title.toLowerCase()
  const [open, setOpen] = useRememberedOpen(`panel.${id}`, defaultOpen)
  return (
    <section
      className={`panel${open ? '' : ' collapsed'}${className ? ` ${className}` : ''}`}
      data-panel={id}
    >
      <div className="panel-head">
        <h2>
          <button
            type="button"
            className="panel-toggle"
            aria-expanded={open}
            title={open ? `Collapse ${title}` : `Expand ${title}`}
            onClick={() => setOpen(!open)}
          >
            <Chevron open={open} />
            {title}
          </button>
        </h2>
        <HelpLink topic={help} onHelp={onHelp} label={title} />
      </div>
      {children}
    </section>
  )
}

/**
 * The disclosure triangle: drawn, not a text glyph, so its size does not
 * depend on the font. Points right when shut and down when open; with `up`,
 * it points up when shut instead.
 */
export function Chevron({ open, up = false }: { open: boolean; up?: boolean }) {
  const turn = open ? 90 : up ? -90 : 0
  return (
    <svg
      className="chevron"
      viewBox="0 0 10 10"
      aria-hidden="true"
      style={{ transform: `rotate(${turn}deg)` }}
    >
      <path d="M2.5 1 L8.5 5 L2.5 9 Z" fill="currentColor" />
    </svg>
  )
}

/** A foldable section of the sticker editor; open or shut is remembered. */
export function Section({
  id,
  title,
  help,
  onHelp,
  children,
}: {
  id: string
  title: string
  help: HelpTopicId
  onHelp: OpenHelp
  children: ReactNode
}) {
  const [open, setOpen] = useRememberedOpen(`section.${id}`, true)
  return (
    <div className={`editor-section${open ? ' open' : ''}`}>
      <div className="editor-section-head">
        <button
          type="button"
          className="editor-section-toggle"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Chevron open={open} />
          {title}
        </button>
        <HelpLink topic={help} onHelp={onHelp} label={title} />
      </div>
      {open && <div className="editor-section-body">{children}</div>}
    </div>
  )
}

/**
 * The rarer settings of a section, behind a toggle that names them so they
 * can be found without opening it. Open or shut is remembered.
 */
export function More({ id, names, children }: { id: string; names: string; children: ReactNode }) {
  const [open, setOpen] = useRememberedOpen(`more.${id}`, false)
  return (
    <div className="more">
      <button
        type="button"
        className="more-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Chevron open={open} />
        More: {names}
      </button>
      {open && <div className="more-body">{children}</div>}
    </div>
  )
}

function clampTo(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v))
}

/**
 * Number field that edits a text draft: partial input ("1" on the way to
 * "15", or an empty field) isn't clamped mid-typing. In-range values apply as
 * you type; anything else is clamped when the field loses focus.
 */
export function NumInput({
  value,
  min,
  max,
  step,
  label,
  onFocus,
  onChange,
}: {
  value: number
  min: number
  max: number
  step: number
  label: string
  onFocus?: () => void
  onChange: (v: number) => void
}) {
  const draft = useNumericDraft(value)
  const parse = (text: string) => {
    const v = Number(text.trim().replace(',', '.'))
    return text.trim() !== '' && Number.isFinite(v) ? v : null
  }
  return (
    <input
      className="num-input"
      type="number"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={draft.text(String(Math.round(value * 100) / 100))}
      onFocus={onFocus}
      onChange={(e) => {
        const v = parse(e.target.value)
        if (v != null && v >= min && v <= max && v !== value) {
          // The store may adjust it (aspect lock limits); if so the field
          // shows what was applied.
          onChange(v)
          draft.set(e.target.value, v)
        } else {
          draft.set(e.target.value, value)
        }
      }}
      onBlur={() => {
        const v = draft.pending != null ? parse(draft.pending) : null
        if (v != null) {
          const c = clampTo(v, min, max)
          if (c !== value) onChange(c)
        }
        draft.clear()
      }}
    />
  )
}

/** A labelled slider with a number field next to it. */
export function SliderField({
  label,
  value,
  min,
  max,
  step,
  onStart,
  onChange,
  note,
}: {
  label: ReactNode
  /** Plain-text name for the number field. */
  value: number
  min: number
  max: number
  step: number
  /** Before a drag or a key press: save an undo step. */
  onStart?: () => void
  onChange: (v: number) => void
  note?: ReactNode
}) {
  const name = typeof label === 'string' ? label : 'Value'
  return (
    <label>
      {label}
      <div className="slider-with-num">
        <input
          type="range"
          min={min}
          max={Math.max(max, value)}
          step={step}
          value={value}
          onPointerDown={onStart}
          onKeyDown={(e) => {
            if (SLIDER_KEYS.has(e.key)) onStart?.()
          }}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <NumInput
          value={value}
          min={min}
          max={max}
          step={step}
          label={name}
          onFocus={onStart}
          onChange={onChange}
        />
      </div>
      {note && <span className="meta">{note}</span>}
    </label>
  )
}

/**
 * Rotation in degrees, the same in Sticker mode's brush and for a placed
 * sticker: slider, number, and −15° / Snap 15° / +15°.
 */
export function RotationControl({
  label,
  deg,
  onStart,
  onChange,
}: {
  label: string
  deg: number
  onStart?: () => void
  onChange: (deg: number) => void
}) {
  const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180
  const step = (d: number) => {
    onStart?.()
    onChange(wrap(d))
  }
  return (
    <>
      <SliderField
        label={label}
        value={Math.round(deg)}
        min={-180}
        max={180}
        step={1}
        onStart={onStart}
        onChange={(d) => onChange(wrap(d))}
      />
      <div className="mode-row">
        <button type="button" className="btn ghost" title="Turn 15° (,)" onClick={() => step(deg - 15)}>
          −15°
        </button>
        <button
          type="button"
          className="btn ghost"
          title="Snap to the nearest 15°"
          onClick={() => step(Math.round(deg / 15) * 15)}
        >
          Snap 15°
        </button>
        <button type="button" className="btn ghost" title="Turn 15° (.)" onClick={() => step(deg + 15)}>
          +15°
        </button>
      </div>
    </>
  )
}

/** A control that can't be used right now, shown greyed out with the reason. */
export function Reason({ children }: { children: ReactNode }) {
  return <span className="meta reason">{children}</span>
}

/**
 * A modal yes / no question. Cancel (focused first), Esc and a click outside
 * all answer no. `alternative` adds a third answer between the two.
 */
export function ConfirmDialog({
  open,
  title,
  confirmLabel,
  onConfirm,
  onCancel,
  alternative,
  children,
}: {
  open: boolean
  title: string
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
  alternative?: { label: string; onSelect: () => void }
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className="import-dialog"
      aria-labelledby={titleId}
      onClose={() => {
        if (open) onCancel()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel()
      }}
    >
      {open ? (
        <form
          method="dialog"
          className="import-dialog-body"
          onSubmit={(e) => {
            e.preventDefault()
            onConfirm()
          }}
        >
          <h2 id={titleId}>{title}</h2>
          {children}
          <div className="dialog-actions">
            <button type="button" className="btn ghost" autoFocus onClick={onCancel}>
              Cancel
            </button>
            {alternative && (
              <button type="button" className="btn ghost" onClick={alternative.onSelect}>
                {alternative.label}
              </button>
            )}
            <button type="submit" className="btn primary">
              {confirmLabel}
            </button>
          </div>
        </form>
      ) : null}
    </dialog>
  )
}
