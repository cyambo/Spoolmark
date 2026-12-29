import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { markTourSeen } from '../lib/tourSeen'

interface Step {
  /** CSS selector of the element to point at; none centers the card. */
  target?: string
  title: string
  body: ReactNode
}

const STEPS: Step[] = [
  {
    title: 'Welcome to Spoolmark',
    body: (
      <p>
        Spoolmark puts image and text stickers on 3D models and turns them into a multi-color 3MF
        for your slicer. This short tour shows where everything is.
      </p>
    ),
  },
  {
    target: '[data-panel="model"]',
    title: 'Open a model',
    body: (
      <p>
        Choose <strong>Open model…</strong> in the <strong>File</strong> menu, or drop the file onto
        the 3D view. This panel then shows its name, and <strong>Size (mm)</strong> resizes it: the
        nozzle doesn't shrink, so size changes how stickers print; type a <strong>W</strong>,{' '}
        <strong>D</strong> or <strong>H</strong>, step it with ▲ ▼, or click the number for a
        slider. Your work is kept in this browser as you go; <strong>Save project</strong> and{' '}
        <strong>Open project…</strong> in File give you a file to keep or share.{' '}
        <strong>Examples…</strong> in <strong>Help</strong> opens real prints to compare with their 3D preview.
      </p>
    ),
  },
  {
    target: '.viewer',
    title: 'The 3D view',
    body: (
      <p>
        Drag to turn the model, scroll to zoom and right-drag to pan. The{' '}
        <strong>Controls</strong> box (bottom right, click to open) lists every mouse, scroll and numpad control,
        the view cube (bottom left) jumps to a view, the axes (top right) show X, Y and Z. At the top left are the <strong>File</strong>,{' '}
        <strong>Edit</strong>, <strong>View</strong> and <strong>Help</strong> menus: Undo and Redo
        are in Edit, <strong>Full color</strong> in View switches the stickers between the
        filament preview and their own colors, and <strong>Preferences…</strong> in File sets the
        slicers you use, whether you have a TD-1S scanner or an NFC tag reader and whether Google Fonts may load. Click a sticker on the model to select it, then drag it to move it.
      </p>
    ),
  },
  {
    target: '[data-panel="printer"]',
    title: 'Your printer',
    body: (
      <p>
        This shows your printer, slicer, nozzle and <strong>Layer height</strong>. Click any of
        them to pick your printer (it picks its maker's slicer, or Orca; hide slicers you don't
        use in Preferences), how it's fed under <strong>Filament setup</strong> (an AMS, MMU3 and
        so on), or <strong>Add custom printer</strong> if yours isn't listed. The 3D view draws its
        bed and build volume under the model. The <strong>Printer</strong> menu switches between
        saved printers. Click any panel's heading to collapse it.
      </p>
    ),
  },
  {
    target: '[data-panel="filaments"]',
    title: 'Your filaments',
    body: (
      <p>
        Do this before adding stickers: set these to the spools you have and choose the{' '}
        <strong>object filament</strong> the model prints in. Sticker colors are mixed from these
        filaments, so the preview only looks like your print once they match (until then a note
        here and in the Stickers panel reminds you). The panel shows how many your
        printer's <strong>Filament setup</strong> holds. Click <strong>☆</strong> to keep a spool
        in <strong>My filaments</strong> and add it to any project later; its{' '}
        <strong>Export…</strong> and <strong>Import…</strong> move your spools to another browser
        or share them as a file, and <strong>Manage My filaments…</strong> opens them as a table to
        sort and edit; <strong>Suggest filaments…</strong> picks the spools that suit your
        stickers. <strong>Scan tag (USB)</strong> adds a spool from its NFC tag
        (turn on the reader in Preferences). A filament that nothing prints with is tagged{' '}
        <strong>Not used</strong>, so you can free its slot.
      </p>
    ),
  },
  {
    target: '[data-panel="stickers"]',
    title: 'Add stickers',
    body: (
      <p>
        Once a model is open, <strong>Add sticker image</strong> or <strong>Add text sticker</strong>
        . An image opens <strong>Choose colors</strong> first: pick how it prints side by side
        (<strong>Add filament…</strong> there adds one from My filaments, FilamentColors, a TD-1
        or tag scan, or by hand),
        then <strong>Place sticker</strong>. Click the model to stamp it; keep clicking for more
        copies and press <kbd>Esc</kbd> when done. Select a sticker in the list to change its
        size (<strong>W</strong> and <strong>H</strong>, with a padlock to lock the aspect),
        surface, height and colors. <strong>Edit image…</strong> in its Image section crops,
        turns and flips the picture, starts from a preset look, drops a background color and
        sets Exposure, Contrast, Saturation and more, with the result shown before you
        press <strong>Done</strong>.
      </p>
    ),
  },
  {
    target: '[data-panel="export"]',
    title: 'Export',
    body: (
      <p>
        <strong>Download 3MF</strong> for the slicer picked in the Printer panel, or a full-color
        GLB. <strong>Auto orient for stickers</strong> turns the print so the stickers print best; check
        strength and supports in the slicer. <strong>Color changes</strong> estimates the time
        spent swapping filament.{' '}
        <strong>Export…</strong> in <strong>File</strong> downloads from a window too.
      </p>
    ),
  },
  {
    target: '.help-button',
    title: 'Help is here',
    body: (
      <p>
        <strong>Help</strong> (or <kbd>?</kbd>) explains every panel, and the small <kbd>?</kbd>{' '}
        next to each heading opens help on just that part. Status messages are in{' '}
        <strong>System</strong>, folded at the bottom of the right column; the theme is also in
        the <strong>View</strong> menu and <strong>Reset Spoolmark…</strong> in{' '}
        <strong>File</strong>. To see this tour again,
        press <strong>Take the tour</strong> in Help or the <strong>Help</strong> menu;{' '}
        <strong>Set up</strong> there goes through the printer, filaments and fonts.{' '}
        <strong>Back up all settings</strong> in File saves everything Spoolmark keeps in this
        browser to one file, and <strong>Restore settings…</strong> puts it back on another.
      </p>
    ),
  },
]

const PAD = 6
const GAP = 12
const CARD_W = 320

interface Rect {
  top: number
  left: number
  width: number
  height: number
}

function sameRect(a: Rect | null, b: Rect | null): boolean {
  if (!a || !b) return a === b
  return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height
}

/** Where the card goes: beside the target if it fits, else below or above it. */
function cardPosition(r: Rect | null, cardH: number): CSSProperties {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const w = Math.min(CARD_W, vw - 2 * GAP)
  if (!r) return { width: w, left: (vw - w) / 2, top: Math.max(GAP, (vh - cardH) / 2) }
  const clampTop = (t: number) => Math.min(Math.max(GAP, t), Math.max(GAP, vh - cardH - GAP))
  const clampLeft = (l: number) => Math.min(Math.max(GAP, l), vw - w - GAP)
  // A tall or wide target (a sidebar panel, the 3D view): beside it if there is room.
  if (r.left + r.width + GAP + w + GAP <= vw) {
    return { width: w, left: r.left + r.width + GAP, top: clampTop(r.top) }
  }
  if (r.left - GAP - w >= GAP) {
    return { width: w, left: r.left - GAP - w, top: clampTop(r.top) }
  }
  if (r.top + r.height + GAP + cardH + GAP <= vh) {
    return { width: w, left: clampLeft(r.left), top: r.top + r.height + GAP }
  }
  if (r.top - GAP - cardH >= GAP) {
    return { width: w, left: clampLeft(r.left), top: r.top - GAP - cardH }
  }
  // Large target (the 3D view on a small screen): inside it, at its top.
  return { width: w, left: clampLeft(r.left + (r.width - w) / 2), top: clampTop(r.top + GAP) }
}

/**
 * A step-by-step tour of the main panels: a highlight round each one with a
 * card that says what it is for. Shown once on a first visit (after the
 * welcome notice); "Take the tour" in Help shows it again.
 */
export function Tour({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState<Rect | null>(null)
  const [cardH, setCardH] = useState(180)
  const ref = useRef<HTMLDialogElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const [shownFor, setShownFor] = useState(open)
  // Each time it opens, start at the first step.
  if (shownFor !== open) {
    setShownFor(open)
    if (open) setIndex(0)
  }
  const step = STEPS[index]
  const last = index === STEPS.length - 1

  const finish = useCallback(() => {
    markTourSeen()
    onClose()
  }, [onClose])

  // A non-modal <dialog open>: the app's shortcuts stand down while it is open,
  // but the highlighted panel stays visible underneath.
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.show()
    else if (!open && d.open) d.close()
  }, [open])

  // Bring the target into view, then follow it (sidebars scroll, windows resize).
  useEffect(() => {
    if (!open) return
    const el = step.target ? document.querySelector(step.target) : null
    // A collapsed sidebar panel opens, so the step shows what it describes.
    const fold = el?.querySelector<HTMLButtonElement>(
      ':scope > .panel-head .panel-toggle[aria-expanded="false"]',
    )
    fold?.click()
    // Scroll once the opened panel has its full height.
    const scroll = () => el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    let scrollFrame = 0
    if (fold) scrollFrame = requestAnimationFrame(scroll)
    else scroll()
    let frame = 0
    let prev: Rect | null = null
    const tick = () => {
      const target = step.target ? document.querySelector(step.target) : null
      const b = target?.getBoundingClientRect()
      const next = b && b.width > 0 ? { top: b.top, left: b.left, width: b.width, height: b.height } : null
      if (!sameRect(prev, next)) {
        prev = next
        setRect(next)
      }
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(scrollFrame)
    }
  }, [open, step.target])

  useLayoutEffect(() => {
    if (!open) return
    const h = cardRef.current?.offsetHeight
    if (h && h !== cardH) setCardH(h)
  }, [open, index, rect, cardH])

  useEffect(() => {
    if (open) nextRef.current?.focus()
  }, [open, index])

  const go = (i: number) => setIndex(Math.min(Math.max(0, i), STEPS.length - 1))

  const vw = typeof window === 'undefined' ? 0 : window.innerWidth
  const vh = typeof window === 'undefined' ? 0 : window.innerHeight
  // The highlight, kept on screen (a panel taller than the window is cut).
  const hole = rect
    ? (() => {
        const top = Math.max(PAD, rect.top - PAD)
        const left = Math.max(PAD, rect.left - PAD)
        const bottom = Math.min(vh - PAD, rect.top + rect.height + PAD)
        const right = Math.min(vw - PAD, rect.left + rect.width + PAD)
        return { top, left, width: right - left, height: bottom - top }
      })()
    : null
  const visible = hole && hole.height > 0 ? hole : null

  return (
    <dialog
      ref={ref}
      className="tour"
      aria-labelledby="tour-title"
      aria-describedby="tour-body"
      onCancel={(e) => {
        e.preventDefault()
        finish()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          finish()
        } else if (e.key === 'ArrowRight') {
          e.preventDefault()
          if (last) finish()
          else go(index + 1)
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault()
          go(index - 1)
        }
      }}
    >
      {open ? (
        <>
          {/* Blocks clicks on the app while the tour is open. */}
          <div className="tour-shield" />
          <div
            className={`tour-spotlight${visible ? '' : ' none'}`}
            style={visible ?? { top: vh / 2, left: vw / 2, width: 0, height: 0 }}
            aria-hidden="true"
          />
          <div ref={cardRef} className="tour-card" style={cardPosition(visible, cardH)}>
            <div className="tour-count">
              {index + 1} of {STEPS.length}
            </div>
            <h2 id="tour-title">{step.title}</h2>
            <div id="tour-body" className="tour-body">
              {step.body}
            </div>
            <div className="tour-dots" aria-hidden="true">
              {STEPS.map((_, i) => (
                <span key={i} className={i === index ? 'on' : undefined} />
              ))}
            </div>
            <div className="tour-actions">
              {!last && (
                <button type="button" className="btn ghost tour-skip" onClick={finish}>
                  Skip tour
                </button>
              )}
              {index > 0 && (
                <button type="button" className="btn" onClick={() => go(index - 1)}>
                  Back
                </button>
              )}
              <button
                type="button"
                ref={nextRef}
                className="btn primary"
                onClick={() => (last ? finish() : go(index + 1))}
              >
                {last ? 'Finish' : index === 0 ? 'Start tour' : 'Next'}
              </button>
            </div>
          </div>
        </>
      ) : null}
    </dialog>
  )
}
