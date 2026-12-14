import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

type TopicId = 'start' | 'view' | 'stickers' | 'filament' | 'export' | 'keys' | 'privacy'

const TOPICS: { id: TopicId; label: string }[] = [
  { id: 'start', label: 'Getting started' },
  { id: 'view', label: '3D view' },
  { id: 'stickers', label: 'Stickers' },
  { id: 'filament', label: 'Filaments' },
  { id: 'export', label: 'Export' },
  { id: 'keys', label: 'Shortcuts' },
  { id: 'privacy', label: 'Privacy & files' },
]

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const MOD = isMac ? '⌘' : 'Ctrl'

const SHORTCUTS: { keys: string[]; what: string }[] = [
  { keys: [`${MOD}+Z`], what: 'Undo' },
  { keys: [`${MOD}+Y`, `${MOD}+Shift+Z`], what: 'Redo' },
  { keys: [`${MOD}+D`], what: 'Duplicate the selected sticker' },
  { keys: ['Delete', 'Backspace'], what: 'Delete the selected sticker' },
  { keys: ['R'], what: 'Move the selected sticker' },
  { keys: ['H'], what: 'Hide / show the selected sticker' },
  { keys: ['L'], what: 'Lock / unlock the selected sticker' },
  { keys: ['[', ']'], what: 'Sticker mode: shrink / grow the brush' },
  { keys: [',', '.'], what: 'Sticker mode: turn the brush 15°' },
  { keys: [`${MOD}/Alt+scroll`], what: 'Resize the brush, or a sticker while moving it' },
  { keys: ['Esc'], what: 'Stop placing / moving; close this help' },
  { keys: ['?'], what: 'Open this help' },
]

function Keys({ keys }: { keys: string[] }) {
  return (
    <>
      {keys.map((k, i) => (
        <span key={k}>
          {i > 0 ? <span className="help-or"> or </span> : null}
          <kbd>{k}</kbd>
        </span>
      ))}
    </>
  )
}

function Topic({ id }: { id: TopicId }): ReactNode {
  switch (id) {
    case 'start':
      return (
        <>
          <p>
            Spoolmark puts image and text stickers on 3D models for printing. Sticker colours are
            matched to the filaments your printer has, and the export is a 3MF for Orca, Bambu
            Studio or PrusaSlicer.
          </p>
          <ol>
            <li>
              Set up your filaments in the <strong>Filaments</strong> panel. The first time, it
              has White (the object filament), Black and Red; change them to the spools you have.
            </li>
            <li>
              <strong>Upload STL / OBJ / 3MF</strong> in the Model panel, or drop the file onto the
              3D view.
            </li>
            <li>
              Add an image (PNG, JPEG, WebP, SVG) or type text in the Stickers panel, then click the
              model to stamp it.
            </li>
            <li>Adjust size, rotation, mapping and depth of the selected sticker.</li>
            <li>Export from the Export panel.</li>
          </ol>
          <p className="hint">
            <strong>Save project</strong> writes a <code>.spoolmark.json</code> with the model,
            stickers and filaments. Open it again with <strong>Open…</strong> or by dropping
            it on the view.
          </p>
        </>
      )
    case 'view':
      return (
        <ul>
          <li>
            <strong>Drag</strong> to turn the model. <strong>Scroll</strong> to zoom.
          </li>
          <li>
            Click a face, edge or corner of the <strong>view cube</strong> (bottom left) to jump to
            that view.
          </li>
          <li>
            <strong>Reset view</strong> turns the model back to the top view at its normal size.
          </li>
          <li>Click a sticker on the model to select it.</li>
          <li>
            Drag the edge of either sidebar to resize it; double-click the edge to reset its width.
          </li>
          <li>
            <strong>Theme</strong> (under the Spoolmark title on the left) switches between light
            and dark. <strong>Auto</strong> follows your browser or system setting;{' '}
            <strong>Light</strong> and <strong>Dark</strong> keep that look on this browser.
          </li>
        </ul>
      )
    case 'stickers':
      return (
        <ul>
          <li>
            <strong>Sticker mode:</strong> after you add an image or text, the sticker follows the
            cursor and every click stamps another copy. Drag between stamps to turn the model. Press{' '}
            <kbd>Esc</kbd> or <strong>Done placing</strong> to finish.
          </li>
          <li>
            The brush panel sets <strong>Size</strong> and <strong>Rotate</strong> for the next
            stamps. <strong>Don't wrap to back</strong> trims a stamp where the surface turns away.
          </li>
          <li>
            <strong>Wrap</strong> lays the sticker on the surface like vinyl and follows curves.{' '}
            <strong>Project</strong> casts it straight along its normal, with a wrap-angle limit.
          </li>
          <li>
            <strong>Move</strong> (<kbd>R</kbd>), <strong>Duplicate</strong>,{' '}
            <strong>Replace image</strong>, <strong>Flip H/V</strong> and <strong>Drop bg</strong>{' '}
            (near-white to transparent) work on the selected sticker.
          </li>
          <li>
            <strong>Hide</strong> (<kbd>H</kbd>) hides a sticker in the view only; it is still
            exported. <strong>Lock</strong> (<kbd>L</kbd>) lets clicks pass through it and protects
            it from edits.
          </li>
          <li>
            Stickers stack in list order, bottom to top. Overlapping stickers print as real layers:
            where a sticker lies over one below it, that part stands higher by the lower sticker's
            thickness.
          </li>
          <li>
            <strong>Level top</strong> (colour and raise) keeps a sticker's top level instead: the
            parts not over a lower sticker are built up on a riser in the object filament, so the
            whole sticker sits at the height of its highest part. It has no effect on a sticker with
            nothing under it, or on a <strong>Flush</strong> sticker.
          </li>
          <li>
            <strong>Raise</strong> embosses a sticker. <strong>Flush</strong> sinks it into the model
            so its top is level with the surface (3MF only; the full-color GLB is not cut).
          </li>
          <li>
            Where a raised sticker is thicker than a groove under it is wide, its top is smoothed
            straight across the groove instead of folding through itself. The same goes for a{' '}
            <strong>Flush</strong> sticker's floor under a sharp ridge. It is thinner (or shallower)
            than set there, and <strong>Print check</strong> marks it.
          </li>
        </ul>
      )
    case 'filament':
      return (
        <ul>
          <li>
            Set how many filaments your printer has (2–16) with{' '}
            <strong>Printer filament count</strong>. New projects start with three: White, Black and
            Red. When you pick a printer and <strong>Filament setup</strong> in the Export panel, the
            panel shows how many that setup holds; you can still load more and swap them by hand.
          </li>
          <li>
            Add filaments by colour, with a <strong>TD-1S</strong> over USB (Chrome or Edge on
            desktop), or with <strong>Browse FilamentColors…</strong>. TD values marked{' '}
            <code>~</code> are approximate.
          </li>
          <li>
            Choose the <strong>object filament</strong>: the colour the model itself prints in.
            Sticker colours are matched as they look over it.
          </li>
          <li>
            The <strong>Mix colors</strong> slider goes from pure filaments up to blended mixes.
          </li>
          <li>
            The <strong>Colours</strong> panel lists the colours a sticker uses. Set any of them to
            print as another colour, or as a single filament.
          </li>
          <li>
            A sticker that prints in one colour shows <strong>Sticker colour</strong> with a{' '}
            <strong>Change colour…</strong> button. Pick one of your filaments, use{' '}
            <strong>Scan with TD-1 (USB)</strong> to scan a spool, or <strong>Use</strong> one from
            the FilamentColors library; scanned and library filaments are added to your list. The
            whole sticker then prints in that filament. <strong>Back to auto</strong> returns it to
            the automatic match.
          </li>
          <li>
            <strong>Print check</strong> warns about detail, gaps and colour specks narrower than a
            nozzle line, and marks where a raised top or flush floor was smoothed over a groove or
            ridge. Pick the nozzle size in the Export panel.
          </li>
        </ul>
      )
    case 'export':
      return (
        <dl className="help-defs">
          <dt>3MF for Orca / Bambu Studio</dt>
          <dd>Physical filaments plus mixed-filament slots.</dd>
          <dt>3MF for PrusaSlicer</dt>
          <dd>
            Each colour becomes a solid extruder slot. Open it as a project; if asked about multiple
            parts, load them as separate objects.
          </dd>
          <dt>Download full-color GLB</dt>
          <dd>
            A textured model whose stickers keep the image's own colours instead of filament mixes,
            for full-colour printers, print services and renders. The model is in the object
            filament's colour. Flush stickers are not cut into the model.
          </dd>
          <dt>Printer</dt>
          <dd>
            Pick your printer under <strong>Printer</strong> in the Export panel. Orca and Bambu
            Studio open the 3MF with that printer's preset selected, for the nozzle size chosen under
            Nozzle (or 0.4 mm if the printer has no preset for it), and the model is centred on its
            bed. PrusaSlicer only gets the model centred on the bed; pick the printer there.{' '}
            <strong>Keep the slicer's printer</strong> leaves the printer as it is. If the model is
            bigger than the printer you pick, a warning says by how much; press OK and export as
            usual.
          </dd>
          <dt>Filament setup</dt>
          <dd>
            After picking a printer, choose how it is fed under <strong>Filament setup</strong>:
            the printer alone, or with its multi-material units, such as one to four AMS on a Bambu
            X1, P1, P2, H2 or X2, an AMS lite on an A1, an MMU3 on a Prusa MK4S, MK3S or CORE One,
            1, 2 or 5 toolheads on a Prusa XL, or CFS units on a Creality K2 Plus. The setup sets
            how many filaments it holds at once. A newly picked printer starts on the smallest setup
            that holds your filaments, and keeps the setup you last chose for it. When you have more
            filaments than the setup holds, <strong>More filaments than the printer holds</strong>{' '}
            pops up: tick the ones to keep and press <strong>Remove</strong>, press{' '}
            <strong>Keep all</strong> to keep them and swap spools by hand during the print (it
            won't ask again for that setup), or, when a printer or setup change caused it,{' '}
            <strong>Cancel</strong> to go back to the one you had. <strong>Custom</strong> is for
            setups not listed (an AMS HT, for example). Spoolmark needs at least two filaments, so a printer on
            its own still gets two: you swap the second by hand.
          </dd>
        </dl>
      )
    case 'keys':
      return (
        <table className="help-keys">
          <tbody>
            {SHORTCUTS.map((s) => (
              <tr key={s.what}>
                <td>
                  <Keys keys={s.keys} />
                </td>
                <td>{s.what}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )
    case 'privacy':
      return (
        <ul>
          <li>
            Everything runs in your browser. Models and images are never uploaded, and there is no
            account.
          </li>
          <li>
            The one network request is a Google Font you choose to load for a text sticker.
          </li>
          <li>
            Models: STL, OBJ, 3MF (mesh only; 3MF colours and slicer settings are not imported).
            Small mesh problems are repaired on load.
          </li>
          <li>
            TD-1S scanning needs Chrome or Edge on desktop and a data USB cable. Close HueForge if it
            has the port open.
          </li>
          <li>
            Spoolmark is alpha software, as the welcome message on your first visit says. Found a
            problem? Use <strong>Report a bug</strong> at the bottom of this column.
          </li>
        </ul>
      )
  }
}

export function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [topic, setTopic] = useState<TopicId>('start')

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      className="help-dialog"
      aria-labelledby="help-dialog-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {open ? (
        <div className="help-dialog-body">
          <header className="help-dialog-head">
            <h2 id="help-dialog-title">Help</h2>
            <button type="button" className="btn ghost icon" aria-label="Close help" onClick={onClose}>
              ✕
            </button>
          </header>
          <nav className="help-tabs" role="tablist" aria-label="Help topics">
            {TOPICS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                id={`help-tab-${t.id}`}
                aria-selected={topic === t.id}
                aria-controls="help-panel"
                className={`help-tab${topic === t.id ? ' active' : ''}`}
                onClick={() => setTopic(t.id)}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <section
            id="help-panel"
            className="help-content"
            role="tabpanel"
            aria-labelledby={`help-tab-${topic}`}
          >
            <h3>{TOPICS.find((t) => t.id === topic)!.label}</h3>
            <Topic id={topic} />
          </section>
        </div>
      ) : null}
    </dialog>
  )
}
