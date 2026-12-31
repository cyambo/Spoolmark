import { useContext, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { HelpTopicId } from '../HelpDialog'
import { CompactNotes, SLIDER_KEYS, useNumericDraft, useRememberedOpen, type OpenHelp } from './uiState'
import { onDialogClosed } from '../onDialogClosed'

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
 * One that isn't `collapsible` has a plain heading and is always open.
 */
export function Panel({
  title,
  help,
  onHelp,
  className,
  defaultOpen = true,
  collapsible = true,
  children,
}: {
  title: string
  help: HelpTopicId
  onHelp: OpenHelp
  className?: string
  /** Open or shut before the user has folded it themselves. */
  defaultOpen?: boolean
  collapsible?: boolean
  children: ReactNode
}) {
  const id = title.toLowerCase()
  const [remembered, setOpen] = useRememberedOpen(`panel.${id}`, defaultOpen)
  const open = !collapsible || remembered
  return (
    <section
      className={`panel${open ? '' : ' collapsed'}${className ? ` ${className}` : ''}`}
      data-panel={id}
    >
      <div className="panel-head">
        <h2>
          {collapsible ? (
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
          ) : (
            title
          )}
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
  onKeyDown,
  className,
}: {
  value: number
  min: number
  max: number
  step: number
  label: string
  onFocus?: () => void
  onChange: (v: number) => void
  /** Runs before the field's own key handling; call preventDefault to replace it. */
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void
  className?: string
}) {
  const draft = useNumericDraft(value)
  const parse = (text: string) => {
    const v = Number(text.trim().replace(',', '.'))
    return text.trim() !== '' && Number.isFinite(v) ? v : null
  }
  return (
    <input
      className={className ? `num-input ${className}` : 'num-input'}
      type="number"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={draft.text(String(Math.round(value * 100) / 100))}
      onFocus={onFocus}
      onKeyDown={(e) => {
        onKeyDown?.(e)
        // A stepped value replaces whatever was being typed.
        if (e.defaultPrevented) draft.clear()
      }}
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

/**
 * Field that applies only on Enter or leaving it, so typing "150" doesn't
 * resize the model to 1 and then 15 on the way (each resize rebuilds every
 * sticker).
 */
export function CommitNumber({
  id,
  value,
  label,
  onCommit,
  onFocus,
  onKeyDown,
  className,
  signed = false,
}: {
  id?: string
  value: number
  label: string
  /** Zero and below are values too (a position); otherwise only above zero. */
  signed?: boolean
  onCommit: (v: number) => void
  onFocus?: () => void
  /** Runs before the field's own key handling; call preventDefault to replace it. */
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void
  className?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft == null) return
    const v = Number(draft.trim().replace(',', '.'))
    setDraft(null)
    if (draft.trim() !== '' && Number.isFinite(v) && (signed || v > 0) && v !== value) onCommit(v)
  }
  return (
    <input
      id={id}
      className={className ? `num-input ${className}` : 'num-input'}
      type="number"
      inputMode="decimal"
      aria-label={label}
      title={label}
      min={signed ? undefined : 0}
      step="any"
      value={draft ?? String(value)}
      onFocus={onFocus}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        onKeyDown?.(e)
        if (e.defaultPrevented) {
          // A stepped value replaces whatever was being typed.
          setDraft(null)
        } else if (e.key === 'Enter') {
          e.preventDefault()
          commit()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          setDraft(null)
        }
      }}
    />
  )
}

/**
 * Number field with ▲ ▼ buttons that step it by one, as in drawing apps.
 * Holding a button keeps stepping; the arrow keys step by one too, and with
 * Shift by ten. A press or key saves one undo step through `onStart`. With
 * `applyOnCommit`, typed values apply on Enter or leaving the field, for
 * fields where each change is slow (the model's size rebuilds every sticker).
 *
 * Focusing the typed part pops a slider out below it (the ▲ ▼ buttons don't
 * take focus, so they don't open it). It applies as it moves, or on release
 * with `applyOnCommit`. Without a `slider` range there is none, and a `min`
 * below zero lets the field take zero and negative values.
 */
export function StepperNumber({
  id,
  label,
  value,
  min,
  max,
  slider,
  applyOnCommit = false,
  onStart,
  onChange,
}: {
  id?: string
  label: string
  value: number
  min: number
  max: number
  slider?: SliderRange
  applyOnCommit?: boolean
  onStart?: () => void
  onChange: (v: number) => void
}) {
  const [open, setOpen] = useState(false)
  /** Where the slider is while it is dragged, with applyOnCommit. */
  const [sliding, setSliding] = useState<number | null>(null)
  // The repeat timer reads the latest value, which arrives after each step re-renders.
  const latest = useRef({ value, onChange })
  useEffect(() => {
    latest.current = { value, onChange }
  })
  const timer = useRef<number | null>(null)
  const stop = () => {
    if (timer.current != null) window.clearTimeout(timer.current)
    timer.current = null
  }
  useEffect(() => stop, [])
  const stepBy = (d: number) => {
    const { value: v, onChange: set } = latest.current
    const next = clampTo(Math.round((v + d) * 100) / 100, min, max)
    if (next !== v) set(next)
  }
  const press = (d: number) => {
    onStart?.()
    stepBy(d)
    stop()
    const repeat = (delay: number) => {
      timer.current = window.setTimeout(() => {
        stepBy(d)
        repeat(60)
      }, delay)
    }
    repeat(400)
  }
  const button = (d: 1 | -1) => (
    <button
      type="button"
      className="stepper-btn"
      tabIndex={-1}
      aria-label={`${d > 0 ? 'Increase' : 'Decrease'} ${label} by 1`}
      title={d > 0 ? '+1' : '−1'}
      disabled={d > 0 ? value >= max : value <= min}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        press(d)
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
    >
      <svg viewBox="0 0 10 6" aria-hidden="true">
        <path d={d > 0 ? 'M1 5 L5 1 L9 5' : 'M1 1 L5 5 L9 1'} fill="none" stroke="currentColor" strokeWidth="1.4" />
      </svg>
    </button>
  )
  // Esc closes the slider and nothing else: left alone it would also cancel a
  // dialog around the field (Edit image) and throw its edits away.
  const closeOnEscape = (e: KeyboardEvent<HTMLInputElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setOpen(false)
  }
  const arrowKeys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && open && slider) closeOnEscape(e)
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    onStart?.()
    stepBy((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1))
  }
  const commitSlide = () => {
    if (sliding != null && sliding !== value) onChange(sliding)
    setSliding(null)
  }
  const shown = sliding ?? value
  const wrap = useRef<HTMLDivElement>(null)
  // Shut on a press outside. Not on blur alone: Safari doesn't focus a slider
  // when it is clicked, so the field's blur would shut it as it is grabbed.
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  return (
    <div
      ref={wrap}
      className="stepper-wrap"
      onBlur={(e) => {
        // Tabbing on to another control shuts it.
        const to = e.relatedTarget as Node | null
        if (to && !e.currentTarget.contains(to)) {
          commitSlide()
          setOpen(false)
        }
      }}
    >
      <div
        className="stepper-number"
        onClick={(e) => {
          // A click on a field that kept focus after its slider shut opens it again.
          if ((e.target as HTMLElement).tagName === 'INPUT') setOpen(true)
        }}
      >
        {applyOnCommit ? (
          <CommitNumber
            id={id}
            className="no-spin"
            value={shown}
            label={label}
            onFocus={() => setOpen(true)}
            signed={min < 0}
            onCommit={(v) => {
              onStart?.()
              onChange(clampTo(v, min, max))
            }}
            onKeyDown={arrowKeys}
          />
        ) : (
          <NumInput
            className="no-spin"
            value={value}
            min={min}
            max={max}
            step={1}
            label={label}
            onFocus={() => {
              onStart?.()
              setOpen(true)
            }}
            onChange={onChange}
            onKeyDown={arrowKeys}
          />
        )}
        <div className="stepper-btns">
          {button(1)}
          {button(-1)}
        </div>
      </div>
      {open && slider && (
        <div className="stepper-pop">
          <input
            type="range"
            aria-label={`${label} slider`}
            min={0}
            max={SLIDER_TICKS}
            step={1}
            value={toTick(slider, shown)}
            onPointerDown={applyOnCommit ? undefined : onStart}
            onKeyDown={(e) => {
              if (e.key === 'Escape') closeOnEscape(e)
              else if (SLIDER_KEYS.has(e.key) && !applyOnCommit) onStart?.()
            }}
            onChange={(e) => {
              const v = clampTo(fromTick(slider, Number(e.target.value)), min, max)
              if (applyOnCommit) setSliding(v)
              else if (v !== value) onChange(v)
            }}
            onPointerUp={applyOnCommit ? commitSlide : undefined}
            onKeyUp={applyOnCommit ? commitSlide : undefined}
          />
        </div>
      )}
    </div>
  )
}

/**
 * What a StepperNumber's slider covers. `log` spaces it by ratio, for ranges
 * over several powers of ten; values snap to `step`.
 */
export type SliderRange = { min: number; max: number; step: number; log?: boolean }

/** Slider positions: fine enough that every step of a linear range has one. */
const SLIDER_TICKS = 1000

function toTick(r: SliderRange, v: number): number {
  const c = clampTo(v, r.min, r.max)
  const t = r.log
    ? Math.log(c / r.min) / Math.log(r.max / r.min)
    : (c - r.min) / (r.max - r.min)
  return Math.round(t * SLIDER_TICKS)
}

function fromTick(r: SliderRange, tick: number): number {
  const t = tick / SLIDER_TICKS
  const v = r.log ? r.min * Math.pow(r.max / r.min, t) : r.min + t * (r.max - r.min)
  return Math.round(v / r.step) * r.step
}

/** Padlock drawn shut or open. */
export function LockIcon({ locked }: { locked: boolean }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" width="14" height="14">
      <rect x="3" y="7" width="10" height="7.5" rx="1.5" fill="currentColor" />
      <path
        // Open: the shackle's right leg lifts clear of the body.
        d={locked ? 'M5 7 V5 a3 3 0 0 1 6 0 V7' : 'M5 7 V3.5 a3 3 0 0 1 6 0 V4.5'}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  )
}

/**
 * Width and height on one line, with the aspect lock between them, as
 * drawing apps lay them out. Each field steps by one with ▲ ▼, takes a
 * typed value, or pops out a slider when clicked; with the lock shut,
 * changing one scales the other.
 */
export function WidthHeightFields({
  width,
  height,
  min,
  max,
  step,
  unit,
  locked,
  onToggleLock,
  onStart,
  onChange,
  compact = false,
}: {
  /** Just "W" and "H" beside the fields, for a toolbar. */
  compact?: boolean
  width: number
  height: number
  min: number
  max: number
  /** Step of the slider that pops out under a field. */
  step: number
  /** Shown after W and H, e.g. "mm". */
  unit: string
  locked: boolean
  onToggleLock: () => void
  onStart?: () => void
  onChange: (v: number, axis: 'width' | 'height') => void
}) {
  return (
    <div className="width-height" role="group" aria-label="Sticker size">
      <label className="width-height-field">
        <span>{compact ? 'W' : `W (${unit})`}</span>
        <StepperNumber
          label={`Width (${unit})`}
          value={width}
          min={min}
          max={max}
          slider={{ min, max, step }}
          onStart={onStart}
          onChange={(v) => onChange(v, 'width')}
        />
      </label>
      <button
        type="button"
        className={`aspect-lock${locked ? ' on' : ''}`}
        aria-pressed={locked}
        aria-label="Lock aspect ratio"
        title={
          locked
            ? 'Aspect locked: changing width or height scales both. Click to unlock.'
            : 'Lock width and height to the same aspect'
        }
        onClick={onToggleLock}
      >
        <LockIcon locked={locked} />
      </button>
      <label className="width-height-field">
        <span>{compact ? 'H' : `H (${unit})`}</span>
        <StepperNumber
          label={`Height (${unit})`}
          value={height}
          min={min}
          max={max}
          slider={{ min, max, step }}
          onStart={onStart}
          onChange={(v) => onChange(v, 'height')}
        />
      </label>
    </div>
  )
}

/** A labeled slider with a number field next to it. */
export function SliderField({
  label,
  value,
  min,
  max,
  step,
  onStart,
  onChange,
  note,
  ariaName,
}: {
  label: ReactNode
  /** Plain-text name for the controls, where the label is only a symbol. */
  ariaName?: string
  value: number
  min: number
  max: number
  step: number
  /** Before a drag or a key press: save an undo step. */
  onStart?: () => void
  onChange: (v: number) => void
  note?: ReactNode
}) {
  const name = ariaName ?? (typeof label === 'string' ? label : 'Value')
  const compact = useContext(CompactNotes)
  return (
    <label title={compact && typeof note === 'string' ? note : undefined}>
      {label}
      <div className="slider-with-num">
        <input
          type="range"
          aria-label={ariaName}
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
      {note && !compact && <span className="meta">{note}</span>}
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

/** A control that can't be used right now, shown grayed out with the reason. */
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
      onClose={onDialogClosed(() => {
        if (open) onCancel()
      })}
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
