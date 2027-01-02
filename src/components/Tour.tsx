import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { IS_DESKTOP, IS_MAC, shortcut } from '../lib/shortcuts'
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
    target: '.menubar',
    title: 'The menus',
    body: (
      <>
        <p>
          <strong>File</strong>, <strong>Edit</strong>, <strong>View</strong>,{' '}
          <strong>Stickers</strong>, <strong>Printer</strong>, <strong>Filaments</strong> and{' '}
          <strong>Help</strong> hold every command. Undo and Redo are in <strong>Edit</strong>, and{' '}
          <strong>Full color</strong> in <strong>View</strong> shows the stickers in their own
          colors instead of <strong>Standard</strong>.
        </p>
        <p>
          {IS_DESKTOP ? (
            'They are in your system’s menu bar. '
          ) : (
            <>
              Press <kbd>{IS_MAC ? '⌥' : 'Alt'}</kbd> and a menu’s letter to open it.{' '}
            </>
          )}
          A command’s key is shown beside it.
        </p>
      </>
    ),
  },
  {
    target: '[data-panel="model"]',
    title: 'Open a model',
    body: (
      <p>
        Choose <strong>Open model…</strong> in <strong>File</strong> (
        <kbd>{shortcut('openModel')}</kbd>), or drop the file onto the 3D view. Here you can resize
        it under <strong>Size (mm)</strong>, set which way up it prints under{' '}
        <strong>Orientation</strong> and turn it on the bed with <strong>Rotation (°)</strong>. <strong>Examples…</strong> in <strong>Help</strong> opens real
        prints to try.
      </p>
    ),
  },
  {
    target: '.viewer',
    title: 'The 3D view',
    body: (
      <p>
        Drag to turn the model, scroll to zoom and right-drag to pan. The view cube (bottom left)
        jumps to a view and its axes show X, Y and Z, and <strong>Controls</strong> (bottom
        right) lists every mouse and key control. Beside it are <strong>Reset view</strong> and the
        view modes.
      </p>
    ),
  },
  {
    target: '[data-panel="printer"]',
    title: 'Your printer',
    body: (
      <p>
        Click the printer, slicer, nozzle or <strong>Layer height</strong> to change them. The 3D
        view draws your printer’s bed and build volume. The <strong>Printer</strong> menu switches
        between saved printers. Click any panel’s heading to collapse it.
      </p>
    ),
  },
  {
    target: '[data-panel="filaments"]',
    title: 'Your filaments',
    body: (
      <p>
        Do this before adding stickers: set these to the spools you have and choose the{' '}
        <strong>Object filament</strong> the model prints in. Sticker colors are mixed from them.{' '}
        <strong>Add filament…</strong> adds a spool by hand or from a TD-1 or tag scan, and{' '}
        <strong>☆</strong> keeps one in <strong>My filaments</strong> for other projects. The{' '}
        <strong>Filaments</strong> menu manages, imports, exports and suggests spools.
      </p>
    ),
  },
  {
    target: '.menubar',
    title: 'Add stickers',
    body: (
      <p>
        With a model open, choose <strong>Add image…</strong>, <strong>Add icon…</strong> or{' '}
        <strong>Add text…</strong> in the <strong>Stickers</strong> menu or at the bottom of the
        right column (there are QR codes and
        patterns there too; <strong>Paint model…</strong> under <strong>Filaments</strong> colors the
        model itself). For an image or icon,{' '}
        <strong>Choose colors</strong> shows how it can print (the first time, it asks what's in
        your printer); then press{' '}
        <strong>Place sticker</strong>. Click the model to stamp it, as many times as you like, and
        press <kbd>Esc</kbd> when done.
      </p>
    ),
  },
  {
    target: '[data-panel="stickers"]',
    title: 'Adjust a sticker',
    body: (
      <>
        <p>
          Select a sticker to get a bar under the menus with <strong>Move</strong>,{' '}
          <strong>Duplicate</strong>, <strong>Auto align</strong>, <strong>W</strong> and <strong>H</strong>, rotation and position. You
          can also drag it on the model, or double-click it there and click its new spot. Drag its corner handles to resize it, and the round knob to rotate it. <kbd>Shift</kbd>-click to select several, then{' '}
          <strong>Group</strong> or align them from under the list. Click empty space, or press <kbd>Esc</kbd>, to deselect.
        </p>
        <p>
          The top of the list prints on top. Its row has <strong>▲ ▼</strong> at the right to raise or lower it, and icons
          to <strong>Hide</strong>, <strong>Lock</strong> or <strong>Delete</strong> it, open its{' '}
          <strong>Color</strong> (the palette) and its <strong>Settings</strong> (the sliders): name,
          surface, height and image. Both open below the 3D view, so you see changes as you make
          them.
        </p>
      </>
    ),
  },
  {
    target: '.menubar',
    title: 'Export and save',
    body: (
      <p>
        <strong>Export…</strong> in <strong>File</strong> (<kbd>{shortcut('export')}</kbd>)
        downloads a 3MF for your slicer or a full-color GLB. Your work is kept in this browser as
        you go; <strong>Save project</strong> (<kbd>{shortcut('saveProject')}</kbd>) gives you a
        file to keep or share, asking for a name the first time (<strong>Save project as…</strong>{' '}
        picks another). <strong>Back up all settings</strong> saves your preferences,
        printers and filaments.
      </p>
    ),
  },
  {
    target: '.help-button',
    title: 'Help is here',
    body: (
      <p>
        <strong>Help</strong> (or <kbd>?</kbd>) explains every panel, and the small <kbd>?</kbd>{' '}
        next to each heading opens help on just that part. To see this tour again, press{' '}
        <strong>Take the tour</strong> in the <strong>Help</strong> menu. Something wrong? The{' '}
        <strong>Report a bug</strong> button is at the top right of the 3D view.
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
