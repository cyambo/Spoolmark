import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { onDialogClosed } from './onDialogClosed'
import { IS_MAC, MENU_LETTERS, menuKeyLabel, shortcut } from '../lib/shortcuts'

export type HelpTopicId =
  | 'start'
  | 'view'
  | 'stickers'
  | 'place'
  | 'surface'
  | 'height'
  | 'color'
  | 'image'
  | 'filament'
  | 'myfilaments'
  | 'printer'
  | 'export'
  | 'keys'
  | 'privacy'
  | 'logs'

/** Topics in the help screen; `sub` ones are the selected sticker's sections. */
const TOPICS: { id: HelpTopicId; label: string; sub?: boolean }[] = [
  { id: 'start', label: 'Getting started' },
  { id: 'view', label: '3D view' },
  { id: 'stickers', label: 'Stickers' },
  { id: 'place', label: 'Move and size', sub: true },
  { id: 'surface', label: 'Surface', sub: true },
  { id: 'height', label: 'Height', sub: true },
  { id: 'color', label: 'Color', sub: true },
  { id: 'image', label: 'Image / Text', sub: true },
  { id: 'filament', label: 'Filaments' },
  { id: 'myfilaments', label: 'My filaments' },
  { id: 'printer', label: 'Printer' },
  { id: 'export', label: 'Export' },
  { id: 'keys', label: 'Shortcuts' },
  { id: 'privacy', label: 'Privacy & files' },
  { id: 'logs', label: 'Logs' },
]

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const MOD = isMac ? '⌘' : 'Ctrl'

const SHORTCUTS: { keys: string[]; what: string }[] = [
  { keys: [`${MOD}+Z`], what: 'Undo (stickers, filaments and printer)' },
  // Each platform's usual Redo first: ⌘Y opens History in Chrome on a Mac.
  { keys: isMac ? [`${MOD}+Shift+Z`, `${MOD}+Y`] : [`${MOD}+Y`, `${MOD}+Shift+Z`], what: 'Redo' },
  { keys: [`${MOD}+D`], what: 'Duplicate the selected sticker' },
  { keys: ['Delete', 'Backspace'], what: 'Delete the selected sticker' },
  { keys: ['R'], what: 'Move the selected sticker' },
  { keys: ['←', '↑', '↓', '→'], what: 'Nudge the selected sticker 0.1 mm (Shift: 0.5 mm)' },
  { keys: ['Drag the selected sticker'], what: 'Move it to where you let go' },
  { keys: ['Double-click a sticker'], what: 'Move it: click where it should go' },
  { keys: ['Drag a corner handle'], what: 'Resize the selected sticker' },
  { keys: ['Drag the round knob'], what: 'Rotate the selected sticker (Shift: 15° steps)' },
  { keys: [`${MOD}+←`, `${MOD}+→`], what: 'Turn the selected sticker 1° (with Shift: 5°)' },
  { keys: ['H'], what: 'Hide / show the selected sticker' },
  { keys: ['L'], what: 'Lock / unlock the selected sticker' },
  { keys: ['[', ']'], what: 'Shrink / grow the brush in Sticker mode, or the selected sticker' },
  { keys: [',', '.'], what: 'Turn the brush in Sticker mode, or the selected sticker, 15°' },
  { keys: ['Scroll', 'Ctrl+Middle-drag'], what: 'Zoom the 3D view' },
  { keys: ['Drag', 'Middle-drag'], what: 'Turn the model' },
  { keys: ['Right-drag', 'Shift+Middle-drag'], what: 'Pan (move the model across the view)' },
  { keys: [`${MOD}+scroll`], what: 'Pan left / right' },
  { keys: ['Shift+scroll'], what: 'Pan up / down' },
  { keys: [`${MOD}+Alt+scroll`], what: 'Turn the model left / right' },
  { keys: ['Shift+Alt+scroll'], what: 'Tilt the model up / down' },
  { keys: ['Alt+scroll'], what: 'Resize the brush, or a sticker while moving it; the fill’s edge angle when filling' },
  { keys: ['Numpad 1', 'Numpad 3', 'Numpad 7'], what: 'Front / right / top view' },
  { keys: [`${MOD}+Numpad 1`, `${MOD}+Numpad 3`, `${MOD}+Numpad 7`], what: 'Back / left / bottom view' },
  { keys: ['Numpad 9'], what: 'Look from the opposite side' },
  { keys: ['Numpad 4', 'Numpad 6'], what: 'Orbit the view left / right 15°' },
  { keys: ['Numpad 8', 'Numpad 2'], what: 'Orbit the view up / down 15°' },
  { keys: ['Shift+Numpad 4', 'Shift+Numpad 6'], what: 'Roll the view 15°' },
  { keys: [`${MOD}+Numpad 2 / 4 / 6 / 8`], what: 'Pan the view down / left / right / up' },
  { keys: ['Numpad +', 'Numpad −'], what: 'Zoom in / out' },
  { keys: ['Numpad .'], what: 'Frame the model (center it at its normal size, same angle)' },
  { keys: ['Double-click an edge'], what: 'Fill: pick that edge’s loop, then click the side to fill (Esc drops it)' },
  { keys: ['Enter'], what: 'After stamping: merge the stamps into one group' },
  { keys: [`Shift+click`, `${MOD}+click`], what: 'Add a sticker or group to the selection, or take it out' },
  { keys: [`${MOD}+A`], what: 'Select all stickers' },
  { keys: ['Esc'], what: 'Stop painting an area; stop placing / moving; keep stamps separate; close this help or the tour; deselect the sticker' },
  { keys: ['←', '→'], what: 'In the tour: previous / next step' },
  { keys: ['1', '2'], what: 'Hide / show the left or right sidebar' },
  { keys: ['?'], what: 'Open this help' },
  ...Object.keys(MENU_LETTERS).map((id) => ({
    keys: [menuKeyLabel(id, IS_MAC)],
    what: `Open the ${id[0].toUpperCase()}${id.slice(1)} menu`,
  })),
  ...(
    [
      ['newProject', 'New project…'],
      ['openProject', 'Open project…'],
      ['openRecent', 'Open recent: the newest project'],
      ['saveProject', 'Save project'],
      ['saveProjectAs', 'Save project as…'],
      ['openModel', 'Open model…'],
      ['export', 'Export…'],
      ['preferences', 'Preferences…'],
      ['addImage', 'Add image…'],
      ['addIcon', 'Add icon…'],
      ['addText', 'Add text…'],
      ['addQr', 'Add QR code…'],
      ['addPattern', 'Add pattern…'],
      ['paintArea', 'Paint area…'],
      ['paintModel', 'Paint model…'],
      ['stickerColor', 'Color…'],
      ['stickerSettings', 'Sticker settings…'],
      ['moveUp', 'Raise (in the print stack)'],
      ['moveDown', 'Lower'],
      ['selectCopies', 'Select copies'],
      ['alignLeft', 'Align left'],
      ['alignCenter', 'Align center'],
      ['alignRight', 'Align right'],
      ['alignTop', 'Align top'],
      ['alignMiddle', 'Align middle'],
      ['alignBottom', 'Align bottom'],
      ['spreadAcross', 'Space across'],
      ['spreadDown', 'Space down'],
      ['group', 'Group'],
      ['ungroup', 'Ungroup'],
      ['printerSettings', 'Printer settings…'],
      ['addFilament', 'Add filament…'],
      ['myFilaments', 'My filaments…'],
      ['resetView', 'Reset view'],
      ['filamentColors', 'Standard view'],
      ['fullColor', 'Full color on / off'],
      ['printPreview', 'Print preview on / off'],
      ['wireframe', 'Wireframe view on / off'],
      ['layerPreview', 'Layer preview on / off'],
      ['measure', 'Measure on / off'],
      ['reportBug', 'Report a bug…'],
    ] as const
  ).map(([id, what]) => ({ keys: [shortcut(id)], what })),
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

function Topic({ id }: { id: HelpTopicId }): ReactNode {
  switch (id) {
    case 'start':
      return (
        <>
          <p>
            Spoolmark puts image and text stickers on 3D models for printing. Sticker colors are
            matched to the filaments your printer has, and the export is a 3MF for Orca, Bambu
            Studio, Snapmaker Orca or PrusaSlicer.
          </p>
          <ol>
            <li>
              Set up your filaments in the <strong>Filaments</strong> panel before adding
              stickers: how a sticker looks depends on the filaments its colors are mixed from.
              The first time, it has White (the object filament), Black and Red; change them to the
              spools you have.
            </li>
            <li>
              Pick your printer, slicer and nozzle in the <strong>Printer</strong> panel (picking
              the printer picks its maker's slicer).
            </li>
            <li>
              <strong>Open model…</strong> in the File menu, or drop the file onto the
              3D view. Images can be dropped or pasted too, once a model is open. Opening another model removes the stickers on this one, so if there are any
              Spoolmark asks first (<strong>Replace model?</strong>), except while an example or the demo
              is open. A file that can't be read leaves the model and stickers as they were. Opening a
              project over stickers asks too (<strong>Replace project?</strong>).
            </li>
            <li>
              Add an image (PNG, JPEG, WebP, SVG) or type text in the Stickers panel, then click the
              model to stamp it. An image opens <strong>Choose colors</strong> first, to pick how
              it prints.
            </li>
            <li>
              Select a sticker to move, size and turn it in the bar under the menus. On its row,{' '}
              <strong>Color</strong> opens its colors and <strong>Settings</strong> its name, surface,
              height and image.
            </li>
            <li>
              Export with <strong>Export…</strong> in the File menu.
            </li>
          </ol>
          <p className="hint">
            Click a panel's heading (<strong>Model</strong>, <strong>Printer</strong>,{' '}
            <strong>Filaments</strong>) to
            collapse it and make room; click it again to expand it. Spoolmark remembers which are
            open on this browser.
          </p>
          <p className="hint">
            <strong>Set up</strong> (at the top of this screen) asks for your printer and slicer,
            your filaments and whether Google Fonts may be used, one step at a time, with the same
            controls as the Printer and Filaments panels. It doesn't open by itself: the first-visit
            welcome leads to a demo or your own model first, so open it here before you rely on the
            preview matching your print. <strong>Next</strong> going on from the filaments step counts them as
            yours, as <strong>These are my filaments</strong> does. <strong>Skip setup</strong> or{' '}
            <kbd>Esc</kbd> goes straight to the tour. The last step offers{' '}
            <strong>Take the tour</strong>, <strong>Open a model</strong> or{' '}
            <strong>Try an example</strong>.
          </p>
          <p className="hint">
            <strong>Take the tour</strong> (at the top of this screen) walks through the panels one
            at a time. The demo offers it too; <strong>Skip tour</strong> or{' '}
            <kbd>Esc</kbd> ends it at any step, and <kbd>←</kbd> <kbd>→</kbd> step back and forward.
          </p>
          <p className="hint">
            <strong>Size (mm)</strong> in the Model panel shows the model's width × depth × height
            (<strong>W</strong>, <strong>D</strong>, <strong>H</strong>) as it prints (in its print
            orientation). Type a new width, depth or height, or a <strong>Scale (%)</strong>, and
            press <kbd>Enter</kbd> to resize the whole model evenly, or step one by 1 with its ▲ ▼
            buttons or the arrow keys (<kbd>Shift</kbd> for 10). Clicking a number also opens a
            slider from 10 % to 1000 % of the file's size, applied when you let go; <strong>Reset</strong> puts it back to 100 %, the size in the file. Size matters: the
            nozzle, sticker Detail and heights are real millimeters, so a smaller model gets fewer
            color cells per sticker and finer features become harder to print. Stickers move and
            resize with the model, so each stays where it was; thicknesses and Detail stay as they
            are. Resizing can't be undone with <strong>Undo</strong> (type the old size back), and
            ends a sticker move or stamp run in progress. The scale is saved with the project and
            used by every export. When a printer is picked and the model is bigger than its build
            volume, the panel says by how much.
          </p>
          <p className="hint">
            The <kbd>?</kbd> next to each panel and section heading opens help on just that part.{' '}
            <strong>Save project</strong> writes a <code>.spoolmark</code> file with the model,
            stickers and filaments, and your view of the model, so it opens turned and zoomed as you
            left it. The first save asks for a name, and later ones use it again;{' '}
            <strong>Save project as…</strong> saves under another. A project opened from a file
            keeps that file's name. Your browser may number a second download of the same name.
            Open it again with <strong>Open project…</strong> in the File menu or by dropping it on
            the view. An unchanged project saves as exactly the same file, so its hash (such as
            SHA-256) tells you whether a copy is the right one. A file that would unpack to more
            than 1 GiB, or that holds two files of the same name, is refused.
          </p>
          <p className="hint">
            <strong>Open recent</strong> in the File menu lists the last 10 projects you opened or
            saved, newest first. Spoolmark keeps a copy of each in this browser, as it was at that
            moment, so later changes to the file, or ones you haven't saved, aren't in it. A file
            with the same name replaces its entry. <strong>Clear recent projects</strong> deletes the
            copies.
          </p>
          <p className="hint">
            <strong>Autosave:</strong> the open project (model, stickers and filaments) is kept in
            this browser's storage as you work, and opens again next time. Closing the tab only warns
            if the latest changes aren't saved yet. While an example is open nothing is saved, so
            your own last session stays. Autosave stays on this computer and browser: use{' '}
            <strong>Save project</strong> for a file you can move or share. Only one tab autosaves:
            a second tab shows an <strong>Autosave is off in this tab</strong> banner with{' '}
            <strong>Save project</strong> and <strong>Got it</strong>, its Model panel says{' '}
            <strong>Open in another tab</strong>, and changes made there are not autosaved. Spoolmark asks the browser to keep its storage when space
            runs short; Firefox may ask you to allow it. When a session is
            reopened, a banner at the top of the view says what came back: <strong>Got it</strong>{' '}
            hides it, <strong>Start fresh</strong> starts a new project.
          </p>
          <p className="hint">
            <strong>New project</strong> starts over with no model and no stickers. Your filaments
            and printer setup stay. When there is a model or stickers to lose it asks first.
          </p>
          <p className="hint">
            On your first visit the welcome offers <strong>See a demo</strong>: one large Spoolmark logo and the word
            SPOOLMARK on a mug, mixed from cyan, magenta, yellow and white filaments. Both are{' '}
            <strong>Flush</strong>, sunk in level with the mug. The mug lies on its side so the logo
            faces up, as <strong>Auto</strong> orientation would turn a part, and the print check has
            nothing to report. You can see the result before you bring anything of your own.
            The empty 3D view has the same <strong>or see a demo</strong>{' '}
            button. A note over the view offers <strong>Open my model</strong> and{' '}
            <strong>Take the tour</strong>; opening your own model puts your filaments back.</p>
          <p className="hint">
            <strong>Examples…</strong> (Help menu) shows real prints made with Spoolmark.{' '}
            <strong>Open in 3D</strong> loads one with its model, stickers and filaments, and pins
            photos of the print to the top right of the 3D view, so you can turn the preview to
            match and compare. <strong>Larger</strong> / <strong>Smaller</strong> resize the photo,
            clicking it shows it full size, the arrows step through the photos and{' '}
            <strong>Hide</strong> folds it into a small button. <strong>Close example</strong> puts
            your own filaments, object filament, slicer and layer settings back (the example's model
            stays open). They are also what you get if you close the tab with an example open.
            Opening an example replaces the open model, so if it has stickers Spoolmark asks first.
          </p>
          <p className="hint">
            Spoolmark is made for a desktop or laptop browser window of at least 1280 × 600. Phones,
            tablets and low-resolution screens aren't supported: you get a warning, and the layout
            may not fit.
          </p>
        </>
      )
    case 'view':
      return (
        <ul>
          <li>
            The <strong>File</strong>, <strong>Edit</strong>, <strong>View</strong>, <strong>Stickers</strong>,{' '}
            <strong>Printer</strong>, <strong>Filaments</strong> and <strong>Help</strong> menus float at the top left of the view. File opens and saves
            models and projects, and has <strong>Export…</strong>, <strong>Preferences…</strong>,{' '}
            <strong>Back up all settings</strong> and <strong>Restore settings…</strong>;{' '}
            <strong>Edit</strong> has Undo and Redo; View has <strong>Reset view</strong>, <strong>Standard</strong>, <strong>Full color</strong>,{' '}
            <strong>Print preview</strong> and the theme; <strong>Stickers</strong> adds, sets up, moves,
            orders, groups and deletes stickers; <strong>Printer</strong> has the printer settings; Filaments adds, saves, suggests, imports and exports filaments (see the Filaments and My
            filaments topics); Help has this screen, the tour, <strong>Examples…</strong>, <strong>Show logs…</strong>,{' '}
            <strong>Report a bug…</strong>, <strong>Source code</strong>, <strong>Discussions</strong>,{' '}
            <strong>Privacy policy</strong>, <strong>Notices</strong> and{' '}
            <strong>About Spoolmark…</strong> (the version, the license and <strong>Buy me a coffee</strong>, to support Spoolmark). Clicking empty space in the view, or{' '}
            <kbd>Esc</kbd>, deselects the sticker. With the keyboard, press <kbd>{IS_MAC ? '⌥' : 'Alt'}</kbd> and a menu's letter, or Tab to a menu, then use the arrow keys, Enter and Esc. A command's key is shown beside it, and all of them are listed under Shortcuts. In the desktop app they are
            in the operating system's menus instead. The installed desktop app also opens{' '}
            <code>.spoolmark</code> projects when you double-click them, and is offered under{' '}
            <strong>Open with</strong> for <code>.stl</code>, <code>.obj</code> and <code>.3mf</code>{' '}
            models.
          </li>
          <li>
            The view moves like Blender's. <strong>Drag</strong> (or middle-drag) to turn the
            model. <strong>Scroll</strong> (or <kbd>Ctrl</kbd>+middle-drag, or pinch on a trackpad)
            to zoom. <strong>Right-drag</strong> (or <kbd>Shift</kbd>+middle-drag) to pan.
          </li>
          <li>
            With the scroll wheel: <kbd>{MOD}</kbd>+scroll pans left / right,{' '}
            <kbd>Shift</kbd>+scroll pans up / down, <kbd>{MOD}</kbd>+<kbd>Alt</kbd>+scroll turns
            the model left / right and <kbd>Shift</kbd>+<kbd>Alt</kbd>+scroll tilts it up / down.{' '}
            <kbd>Alt</kbd>+scroll resizes the brush in Sticker mode.
          </li>
          <li>
            The numpad moves the view like Blender's too: <kbd>1</kbd> / <kbd>3</kbd> /{' '}
            <kbd>7</kbd> front / right / top view (with <kbd>{MOD}</kbd>: back / left / bottom),{' '}
            <kbd>9</kbd> the opposite side, <kbd>4</kbd> / <kbd>6</kbd> and <kbd>8</kbd> /{' '}
            <kbd>2</kbd> orbit 15°, <kbd>Shift</kbd>+<kbd>4</kbd> / <kbd>6</kbd> roll,{' '}
            <kbd>{MOD}</kbd>+<kbd>2</kbd> / <kbd>4</kbd> / <kbd>6</kbd> / <kbd>8</kbd> pan,{' '}
            <kbd>+</kbd> / <kbd>−</kbd> zoom and <kbd>.</kbd> frames the model (centered, normal
            size, same angle). They work with Num Lock on or off; the number keys above the
            letters are not used.
          </li>
          <li>
            Left of <strong>Controls</strong> are buttons for <strong>Reset view</strong> and for the
            view modes, <strong>Standard</strong>, <strong>Full color</strong>,{' '}
            <strong>Print preview</strong> and <strong>Wireframe</strong>, as in the <strong>View</strong> menu. The filled one is on. Point at them to see what each
            one shows.
          </li>
          <li>
            The <strong>Controls</strong> box at the bottom right of the view sums these up. It
            starts collapsed: click <strong>Controls</strong> to open it, and again to collapse
            it. It remembers which you chose.
          </li>
          <li>
            Click a face, edge or corner of the <strong>view cube</strong> (bottom left) to jump to
            that view, or drag the cube to turn the model. The axes on it show the model's X (red), Y
            (green) and Z (blue) directions. For STL and 3MF files these are the printer's axes,
            with Z pointing up from the bed.
          </li>
          <li>
            <strong>Layer preview</strong> (View menu) cuts the view off at a layer, picked with
            the slider, at the Printer panel's layer height and in the print orientation. It shows
            the model's surface and stickers up to there, with that layer outlined, not the slicer's toolpaths.
          </li>
          <li>
            <strong>Measure</strong> (View menu): click two points on the model for the distance
            between them, in all and along X, Y and Z. Press <kbd>Esc</kbd> to finish.
          </li>
          <li>
            <strong>Reset view</strong> (View menu) turns the model back to how it opened: seen
            from the front, a little to one side and above, sized to fit the view. With no printer
            picked it stands on a plain plate.
          </li>
          <li>Click a sticker on the model to select it.</li>
          <li>
            <strong>Undo</strong> and <strong>Redo</strong> are in the <strong>Edit</strong> menu. They
            cover sticker changes (placing, moving, settings, deleting) and the setup they print
            with: filaments, the object filament, slicer, printer, nozzle, layer height and print
            orientation. A run of edits to one control, such as dragging a filament's color, undoes
            at once. Opening a model or project starts a fresh history.
          </li>
          <li>
            <strong>Standard</strong>, in the <strong>View</strong> menu, is the usual view: stickers
            show the colors your filaments will print. It is checked unless Full color, Print preview or
            Wireframe is on, and choosing it turns them off.
          </li>
          <li>
            <strong>Full color</strong>, in the <strong>View</strong> menu, shows every sticker in its own image
            colors, as the full-color GLB prints it. Choose it again, or <strong>Standard</strong>,
            to go back. It only changes the view,
            not the stickers or the exports.
          </li>
          <li>
            <strong>Print preview</strong>, in the <strong>View</strong> menu, shows the stickers as
            your printer is likely to print them, with the <strong>Nozzle</strong> and{' '}
            <strong>Layer height</strong> from Printer: detail, gaps, color areas and specks narrower
            than one nozzle line are lost, closed or take the color beside them (the places{' '}
            <strong>Print check</strong> marks), and a sticker's Thickness or Flush depth rounds to
            the nearest whole layer, so one under half a layer disappears. It is an estimate, with no
            toolpaths, seams, infill or the stripes of a mix on a wall. It only changes the view, not
            the stickers or the exports, and it turns off Full color (and the other way round).
          </li>
          <li>
            <strong>Wireframe</strong>, in the <strong>View</strong> menu, shows the model as its
            edges, seen through, with no lines across flat faces; stickers are still drawn. It only
            changes the view.
          </li>
          <li>
            Drag the edge of either sidebar to resize it; double-click the edge to reset its width.
            The arrow tab on that edge hides the sidebar and brings it back, as do{' '}
            <strong>Left sidebar</strong> and <strong>Right sidebar</strong> in the{' '}
            <strong>View</strong> menu. While you paint or place stickers, the right sidebar shows
            even if you hid it.
          </li>
          <li>
            <strong>Theme</strong>, in the <strong>View</strong> menu, switches between light and dark.{' '}
            <strong>Auto</strong> follows your browser or system setting.
          </li>
        </ul>
      )
    case 'stickers':
      return (
        <ul>
          <li>
            <strong>Choose colors:</strong> <strong>Add image…</strong> in the{' '}
            <strong>Stickers</strong> menu (or dropping or
            pasting an image once a model is open) first shows the image as it prints in your filaments, side by side
            at a few <strong>Mix colors</strong> settings, each marked with what the print check
            finds. <strong>Smoothing</strong> and <strong>Remove specks</strong> change all of them
            at once. The one marked <strong>Suggested</strong> keeps the picture with the fewest mixes,
            and prints clean where it can. Click one and press <strong>Place sticker</strong> (or double-click it);{' '}
            <strong>Cancel</strong> places nothing. The preview is at the size the sticker is
            stamped at, as it prints on a face that points up (see Layer height under Printer);
            all three settings stay under the sticker's <strong>Color</strong> button.{' '}
            <strong>Add filament…</strong> in the dialog adds a filament without leaving it: type a
            name, color and TD and press <strong>Add</strong>, <strong>Scan with TD-1 (USB)</strong>{' '}
            <strong>Scan tag (USB)</strong>, pick one from <strong>My filaments</strong>, or <strong>Browse FilamentColors…</strong>.
            It goes into the Filaments panel and the
            previews redo with it. A card marked{' '}
            <strong>Nothing prints</strong> matched the whole image to the object filament, so the
            sticker would not show: add a filament nearer the image's colors (a dark one for
            black), or change the <strong>Object filament</strong>. <strong>Shapes lost</strong> means
            different colors of the image come out as one (two colors your filaments can't make can
            both match the same gray), so the picture disappears: such a setting isn't picked for you
            where another keeps it. A note naming colors your
            filaments can't mix anything close to (and <strong>colors off</strong> on the cards)
            means the sticker will print but won't look like the picture: add a filament nearer to
            them. The sticker's <strong>Color</strong> window shows the same note. Once My filaments has a spool, the
            note has a <strong>Suggest filaments…</strong> button (see My filaments); from Choose
            colors it counts the image you are adding.
          </li>
          <li>
            <strong>What's loaded in your printer?</strong> Until you have set up your filaments,
            your first image asks this before showing any colors. <strong>Pick my spools</strong>{' '}
            adds yours and removes the ones you don't have, then <strong>Show my colors</strong>.{' '}
            <strong>White, cyan, magenta, yellow, black</strong> loads that set,{' '}
            <strong>White, black, red</strong> says the starter filaments are yours, and{' '}
            <strong>Just show me</strong> previews with the starter filaments, marked as example
            colors. It asks once.
          </li>
          <li>
            <strong>Suggested filaments:</strong> under the note about colors out of reach, each
            color gets a filament that would help: one of yours from <strong>My filaments</strong>{' '}
            if it would do, else one from FilamentColors, of the object filament's material. It is
            judged as it mixes with your loaded filaments, and marked{' '}
            <strong>nearer, not a match</strong> when it only gets closer. <strong>Add</strong> loads
            it and the previews redo. The sticker's <strong>Color</strong> window has the same.
          </li>
          <li>
            <strong>Sticker mode:</strong> after you add an image or text, the sticker follows the
            cursor and every click stamps another copy. Drag between stamps to turn the model. Press{' '}
            <kbd>Esc</kbd> or <strong>Done placing</strong> to finish.
          </li>
          <li>
            The brush panel sets <strong>Size</strong> and <strong>Rotate</strong> for the next
            stamps. <strong>Don't wrap to back</strong> trims a stamp where the surface turns away and at the rim of a hollow.
          </li>
          <li>
            After two or more stamps, the view asks whether to <strong>Merge into one</strong> group
            or <strong>Keep separate</strong>. Tick <strong>Do this every time</strong> to stop
            asking; <strong>Ask each time</strong> in the brush panel turns the question back on.
          </li>
          <li>
            <strong>Select several stickers</strong> with <kbd>Shift</kbd> or <kbd>{MOD}</kbd> click,
            on the model or in the list, or all of them with <kbd>{MOD}+A</kbd>. Each one is
            outlined with its own handles. A change to size, rotation or a setting applies to all
            of them: size and rotation change each by the same amount. Image, text, name and color
            pins only change on stickers showing the same image as the one you clicked last, which
            is the one the sidebar shows. Moving, hiding, locking, duplicating and deleting act on
            the whole selection, and stickers keep their layout when moved together.
          </li>
          <li>
            <strong>Group</strong>, under the list, keeps the selected stickers together, whatever
            their images: clicking one selects them all, and the group is one row in the list. Its
            members are listed under the row; click one to change it on its own.{' '}
            <strong>Ungroup</strong> splits it. <strong>Select copies</strong> picks every sticker
            using the same image, ready to group.
          </li>
          <li>
            <strong>Align</strong> buttons under the list (<strong>Left</strong>,{' '}
            <strong>Center</strong>, <strong>Right</strong>, <strong>Top</strong>,{' '}
            <strong>Middle</strong>, <strong>Bottom</strong>) line the selection up with the sticker
            you clicked last, along its own left-right and up-down. <strong>Space across</strong>{' '}
            and <strong>Space down</strong> make the gaps between three or more equal. A group moves
            as one block; select just one group to align its members. Stickers on another side of
            the model stay where they are. On curved surfaces the result is approximate.
          </li>
          <li>
            The <strong>Stickers</strong> menu has <strong>Add image…</strong>,{' '}
            <strong>Add icon…</strong>, <strong>Add text…</strong>, <strong>Add QR code…</strong>, <strong>Add pattern…</strong>,
            the selected sticker's <strong>Color…</strong>, <strong>Paint area…</strong>,{' '}
            <strong>Sticker settings…</strong>, <strong>Move sticker</strong>,{' '}
            <strong>Duplicate sticker</strong>, <strong>Hide sticker</strong>,{' '}
            <strong>Lock sticker</strong>, <strong>Deselect sticker</strong>, <strong>Raise</strong>,{' '}
            <strong>Lower</strong>, <strong>Select all stickers</strong>,{' '}
            <strong>Select copies</strong>, <strong>Group</strong>, <strong>Ungroup</strong>,{' '}
            <strong>Align</strong> and <strong>Delete sticker</strong>, and{' '}
            <strong>Clear all</strong>, which removes every sticker that
            isn't locked; Undo puts them back.
          </li>
          <li>
            <strong>Add image…</strong>, <strong>Add icon…</strong>, <strong>Add text…</strong>,{' '}
            <strong>Add QR code…</strong> and{' '}
            <strong>Add pattern…</strong> are also buttons at the bottom of the right column, under the
            sticker list. They work once a model is open.
          </li>
          <li>
            <strong>Add icon…</strong> opens the built-in Phosphor icons (filled). Search by name or
            subject, click an icon to see it large on the right (the arrow keys move between icons),
            then press <strong>Place</strong>, press <kbd>Enter</kbd> or double-click it. It then goes through <strong>Choose colors</strong> and is placed
            like an image, in your first filament that differs from the object's. Change it with the
            sticker's <strong>Color</strong> button, under <strong>Change color…</strong>.
            The icons come with Spoolmark; nothing is downloaded from another site.
          </li>
          <li>
            <strong>QR codes:</strong> type a link or text, choose <strong>Error correction</strong>{' '}
            (higher survives more damage but needs more squares) and the colors. Scanners need dark
            squares on a much lighter background. The code starts big enough that each square is two
            nozzle lines wide; the print check warns when it is smaller. Change it later in the
            sticker's <strong>QR code</strong> section (<strong>Update QR code</strong>). Scan the
            printed part before you rely on it.
          </li>
          <li>
            <strong>Patterns:</strong> stripes, checks, dots, hexagons, carbon weave, knurl, wood grain
            or <strong>My image</strong>, repeated at the <strong>Repeat size</strong> you set.
            Resizing the sticker shows more repeats instead of bigger ones. With{' '}
            <strong>Background</strong> off, the model shows between the marks. For a texture you can
            feel, make it <strong>On top</strong> with <strong>Relief</strong>. Editing the image
            (flip, crop, dropping a color) keeps your edit and stops the redrawing.
          </li>
          <li>
            <strong>Paint area</strong> (in <strong>Settings</strong>, or the <strong>Stickers</strong>{' '}
            menu) limits a sticker to where you paint on the model, with <strong>Brush</strong> or{' '}
            <strong>Fill</strong> (see <strong>Paint model</strong> under Filaments for both); switch to{' '}
            <strong>Erase</strong> to take some back. Only the painted part of the sticker prints;{' '}
            <strong>Clear area</strong> brings the whole sticker back. A duplicate or a new stamp
            starts without a painted area.
          </li>
          <li>
            The top of the list prints on top; the ▲ ▼ buttons at the right of a row raise and lower it. Where a
            sticker lies over one below it, that part stands higher by the lower sticker's
            thickness.
          </li>
          <li>Point at a row's preview to see the sticker's own image or text, bigger.</li>
          <li>
            <strong>Hide</strong> (<kbd>H</kbd>) hides a sticker in the view only; it is still
            exported. <strong>Lock</strong> (<kbd>L</kbd>) lets clicks pass through it and protects
            it from edits.
          </li>
          <li>
            Each row has <strong>▲</strong> over <strong>▼</strong> at its right for the stack order, and icons:
            an eye (<strong>Hide</strong>), a padlock (<strong>Lock</strong>), a palette
            (<strong>Color</strong>), sliders (<strong>Settings</strong>) and <strong>×</strong>{' '}
            (<strong>Delete</strong>). Point at an icon to see its name.{' '}
            <strong>Color</strong> and <strong>Settings</strong> open a panel under the 3D view,
            which shrinks so you see changes on the model as you make them.{' '}
            <strong>Color</strong> has the sticker's colors; <strong>Settings</strong> has its image
            and tools, name, Surface and Height. Point at a slider to read what it does.{' '}
            <strong>Done</strong> or <kbd>Esc</kbd> closes the panel, and{' '}
            <strong>Cancel</strong> closes it with the sticker as it was when you opened it. <strong>Delete</strong>{' '}
            removes the row. Rarer settings
            are under <strong>More</strong>, which names what it holds.
          </li>
          <li>
            A setting that does nothing for this sticker is grayed out, with the reason below it.
          </li>
        </ul>
      )
    case 'place':
      return (
        <ul>
          <li>
            Drag the selected sticker across the model to move it: a see-through copy shows where it
            will land, and the sticker is hidden from its old spot while it does. Let go off the model, or press <kbd>Esc</kbd>, to leave it where it was. Drag
            anywhere else still turns the view.
          </li>
          <li>
            The selected sticker is outlined on the model. Drag a corner handle to resize it,
            keeping its shape, or the round knob above it to rotate it (hold <kbd>Shift</kbd> for
            15° steps). <kbd>Esc</kbd> during a drag puts it back. The outline is dashed, and a
            handle faint, where the sticker runs round the back. Hidden and locked stickers have no
            handles, and neither does any sticker while you place or move one.
          </li>
          <li>
            A selected sticker has a bar under the menus with its preview, its name on a tab
            below, <strong>Move</strong>,{' '}
            <strong>Duplicate</strong>, <strong>Auto align</strong>, <strong>W</strong> and <strong>H</strong>, a rotate slider
            and <strong>−15°</strong> / <strong>+15°</strong>, and the position (<strong>X</strong>,{' '}
            <strong>Y</strong>, <strong>Z</strong>). <strong>Delete</strong> is on its row in
            the list; a group's row deletes the whole group. In a window under 800 pixels tall, the bar
            is put away while <strong>Color</strong> or <strong>Settings</strong> is open, so the
            model stays in view.
          </li>
          <li>
            <strong>Auto align</strong> (on at first) sets how a sticker turns when you drag or{' '}
            <strong>Move</strong> it. On walls (faces within 45° of vertical) it stands upright; on
            tops, slopes and undersides it keeps one direction, so it doesn't spin over a rounded
            top. A turn you gave it yourself is kept. With it off, the sticker only turns as the
            surface does, so it can arrive on a wall sideways or upside down. New stamps are
            always aligned.
          </li>
          <li>
            <strong>Move</strong> (<kbd>R</kbd>, or double-click the sticker in the 3D view): click
            the model where the sticker should go. While the see-through copy shows where it will
            land, the sticker is hidden from its old spot.{' '}
            <kbd>Alt</kbd>+scroll resizes it while you move it. The arrow keys nudge it without
            leaving <strong>Move</strong>; <kbd>Esc</kbd> then keeps it where you nudged it.
          </li>
          <li>
            <strong>Duplicate</strong> (<kbd>{MOD}+D</kbd>) adds a copy beside the sticker. Where
            the face has no room for one, the copy starts in <strong>Move</strong>: click where it
            goes.
          </li>
          <li>
            The arrow keys nudge the sticker 0.1 mm across the surface, 0.5 mm with{' '}
            <kbd>Shift</kbd>, in the directions its image reads. <kbd>{MOD}+←</kbd> and{' '}
            <kbd>{MOD}+→</kbd> turn it 1° counterclockwise or clockwise, 5° with <kbd>Shift</kbd>.
          </li>
          <li>
            <strong>X</strong>, <strong>Y</strong> and <strong>Z</strong> in the bar are where the
            sticker's center sits, in the model's own coordinates (mm). Step one by 1 mm with its ▲ ▼
            buttons or the arrow keys (10 mm with <kbd>Shift</kbd>), or type a number and press{' '}
            <kbd>Enter</kbd>: the sticker stays on the surface, so a point off the model goes to the
            surface nearest it and the other numbers can change too.
          </li>
          <li>
            <strong>W</strong> and <strong>H</strong> (width and height) are in mm, measured
            before the sticker bends round curves. Type a size, step it by 1 mm with the ▲ ▼
            buttons or the arrow keys (<kbd>Shift</kbd> for 10 mm), or click the number for a
            slider below it. The padlock between them locks
            the aspect, so changing one scales the other. <kbd>[</kbd> <kbd>]</kbd> shrink and
            grow the selected sticker.
          </li>
          <li>
            <strong>Rotate</strong>, with <strong>−15°</strong> and{' '}
            <strong>+15°</strong>; <kbd>,</kbd> <kbd>.</kbd> turn the selected sticker 15°. The
            brush in Sticker mode has the same controls.
          </li>
        </ul>
      )
    case 'surface':
      return (
        <ul>
          <li>
            <strong>Wrap</strong> (the default) lays the sticker on the surface like vinyl: it
            follows curves and edges, goes all the way round a cylinder and laps over itself when it
            is wider than the way round. It runs right to the rim of thin parts and stops there,
            and goes down into grooves and between ribs and back up. It spans a sharp-rimmed hole more
            than 3 mm deep, leaving that part of the image off, and carries on beyond it. On a
            bumpy surface the image stretches and bunches to stay in one piece; on a crumpled one,
            like a brain, the surface under the sticker is flattened out to lay it down.
          </li>
          <li>
            Inside a hollow (a tray, a box) a Wrap sticker bigger than the floor climbs the walls,
            and with <strong>Don't wrap to back</strong> stops at the rim. In the inside corners two
            parts of the image would land on the same wall: the part nearer where you placed it
            stays and the other is left out. To keep a sticker on the floor only, make it no bigger
            than the floor or use <strong>Project</strong>.
          </li>
          <li>
            <strong>Don't wrap to back</strong> (Wrap) cuts the sticker where the surface turns more
            than 90° away, and stops it at the rim of a hollow (a tray, a box, a bowl) instead of
            going over and down the outside. Edges lower than 3 mm above where you placed it, such as
            raised text or a ridge, are still wrapped over. It is grayed out on stickers that don't
            run that far round the model.
          </li>
          <li>
            <strong>Project</strong> casts the sticker straight along its direction, best on rough,
            bumpy models. It follows grooves down as long as they can be seen from its direction.
            <strong> Edge cut-off</strong> (Project) sets how far the surface may turn from the
            sticker's direction before it stops.
          </li>
          <li>
            Placed or moved on a bumpy spot, a sticker faces the way the surface around it does,
            not just the small facet you clicked.
          </li>
          <li>Older projects open in Project.</li>
        </ul>
      )
    case 'height':
      return (
        <ul>
          <li>
            <strong>On top</strong> stands the sticker on the surface. <strong>Thickness</strong> is
            how far it stands off the model; it sinks a hair in so it fuses. Thicker means less of
            the object filament shows through.
          </li>
          <li>
            Parts of the image that match the object filament print nothing where they reach the
            sticker's edge or a clear part of the image, so a white background drops away and the
            sticker stands up from the model. Enclosed ones, like a white highlight inside the
            picture, print in the object filament at full height, so the top stays flat.
          </li>
          <li>
            <strong>Flush</strong> (the default for new stickers) sinks the sticker into the model
            so its top is level with the surface (3MF only; the full-color GLB is not cut). <strong>Flush depth</strong> sets how
            deep.
          </li>
          <li>
            Flush stickers that overlap stack down: the one highest in the stack stays level with
            the surface, and each one under it sinks below the ones above, so every top you see is
            flush. Where they overlap, the pocket is as deep as all of them together, and a Flush
            sticker's colors are matched over the Flush sticker under it. Use{' '}
            <strong>Stack down</strong> and <strong>Stack up</strong> to choose which one is on top.
          </li>
          <li>
            <strong>Relief</strong> (On top only) makes the top follow the image's brightness
            instead of one flat height: white stands at the full <strong>Thickness</strong> and
            black at <strong>Base (mm)</strong>. <strong>Invert</strong> makes dark stand high.{' '}
            <strong>Brightness</strong> reads the heights from the sticker's own image, shaped by
            the Edit image sliders and <strong>Smoothing</strong>. <strong>Grayscale image</strong>{' '}
            (<strong>Choose map…</strong>) reads them from a separate image instead, stretched over
            the sticker: white is high, black and clear are low. The map turns, flips and crops with
            the sticker's image. The colors always come from the sticker's image. Heights change smoothly from cell to
            cell, so fine detail narrower than one nozzle line won't print as drawn, and colors are
            still matched for the full Thickness.
          </li>
          <li>
            <strong>Chamfer</strong> (under More) bevels the outline: an On top sticker's top
            slopes down to the model, a Flush sticker's pocket narrows toward its floor.
          </li>
          <li>
            <strong>Level top</strong> (under More, On top only) keeps a sticker's top level where
            it lies over lower stickers: the parts not over one are built up on a riser in the
            object filament, so the whole sticker sits at the height of its highest part. It is
            grayed out when nothing is under the sticker.
          </li>
          <li>
            Where a sticker is thicker than a groove under it is wide, its top is smoothed straight
            across the groove instead of folding through itself. The same goes for a Flush
            sticker's floor under a sharp ridge. It is thinner (or shallower) than set there, and{' '}
            <strong>Print check</strong> marks it.
          </li>
          <li>
            Projects from before On top had separate Color and Raise modes; both open as On top.
          </li>
        </ul>
      )
    case 'color':
      return (
        <ul>
          <li>
            The preview shows the sticker's own image next to how it prints over the object
            filament and the stickers below it.
          </li>
          <li>
            <strong>Mix colors</strong> goes from pure filaments up to blended mixes.
          </li>
          <li>
            <strong>Smoothing</strong> works on the image before it is matched: it flattens grain,
            noise and JPEG blocks into even areas and snaps soft edges to one side, so they don't
            print as a thin line of an in-between color. Higher for photos; off for clean artwork.
            It only changes colors, never which parts of the sticker print.
          </li>
          <li>
            <strong>Remove specks</strong> works after the match: islands of one color smaller
            than the area set join the color they share the longest edge with. The note under it
            gives the area the print check calls a speck for your nozzle; new stickers start there.
            Separate bits of the sticker (the dot of an i) are its shape and are kept. It also
            removes halos: a seam one or two cells wide in a color between the two either side of
            it (pink where red meets white) takes the nearer of the two. A thin line in a color of
            its own (white text on red, a dark outline) stays.
          </li>
          <li>
            How the mixes are chosen: Spoolmark picks the mixes that bring the whole sticker
            closest to the image, then tries swapping each one for an unused mix and keeps any swap
            that matches better. A small color that stands out (a thin outline, a dot of color
            in a logo) is kept a mix of its own even when, by area, finer shades of a big area
            would win the slot.
          </li>
          <li>
            Colors your filaments can't reach keep their hue: a dark navy with only a light cyan
            loaded prints as a lighter blue, not a dark purple. Colors within reach match as
            closely as they can. Add a darker filament (Black, a navy) to print dark colors dark.
          </li>
          <li>
            <strong>Colors</strong> lists the colors the match chose, with their share of the
            sticker. Set any of them to print as another color it uses (merge near-duplicates) or
            as any single filament. Each also has a <strong>Height (mm)</strong> and{' '}
            <strong>Skip</strong>: a lower height makes that color stand lower than the rest, a
            higher one raises the Thickness and holds the other colors where they were, and Skip
            leaves the color out so the model shows there. Flush stickers and stickers with Relief
            only have Skip. Colors stay matched at the thickness the sticker had when you set the
            first height.
          </li>
          <li>
            A sticker that prints in one color shows <strong>Sticker color</strong> with a{' '}
            <strong>Change color…</strong> button. Pick one of your filaments, use{' '}
            <strong>Scan with TD-1 (USB)</strong> to scan a spool, <strong>Scan tag (USB)</strong> to read its NFC tag, or <strong>Use</strong> one from
            My filaments or the FilamentColors library; scanned and library filaments are added to
            your list. The
            whole sticker then prints in that filament, and the Colors list is hidden.{' '}
            <strong>Back to auto</strong> returns it to the automatic match.
          </li>
          <li>
            <strong>Detail</strong> (under More) is the size of one printed color cell, from 0.1
            to 2 mm. New stickers start at half a line of the nozzle set under Printer (0.2 mm for
            a 0.4 mm nozzle): the slicer places color edges much more finely than the line it
            draws. They follow the nozzle when you change it unless you've set Detail yourself.
            Smaller cells give finer edges; larger ones are faster. Where colors, or a color and
            the sticker's edge, meet on a slant, the cells on the edge are cut along their
            diagonal and each half prints in the color on its side, so the edge prints as a
            smooth line instead of square steps. Square corners stay square.
          </li>
          <li>
            <strong>Print check</strong> (under the sticker list, and in the Color and Settings views)
            says how many issues the selected sticker has; open it for one line each, and click a line for the full explanation, or <strong>How to fix</strong>. It
            warns about detail,
            gaps and color specks narrower than a nozzle line, flush stickers sunk so deep that
            too little model is left behind them (counting the Flush stickers stacked over them),
            tops or floors smoothed over a groove or ridge, mixed colors on steep faces, and a Thickness
            or Flush depth under one layer (set Layer height under Printer as in your slicer). The
            very tip of a sharp corner isn't warned about: the print just rounds it off.
          </li>
          <li>
            Tops and walls print color differently. For Orca, Bambu Studio and Snapmaker Orca, a mixed color is
            printed by switching filaments layer by layer. On a top face you look down through
            those layers and they blend. On a wall, or any face tilted more than 60° from flat,
            you see the edge of each layer, so a mix shows as fine horizontal stripes and won't
            look like the preview. Pure filaments print evenly everywhere. For stickers on walls,
            use a low <strong>Mix colors</strong>, set mixes in <strong>Colors</strong> to print as
            a single filament, or place the sticker on a top face. If the part can print lying on
            its side, the best fix is often to turn it so the sticker faces up{' '}
            (<strong>Auto</strong> beside <strong>Orientation</strong> in the Model panel, or in the slicer): the mixes then
            blend as they do in the preview. Print check marks the cells it affects (not for
            PrusaSlicer, which prints every mix as a solid filament).
          </li>
        </ul>
      )
    case 'image':
      return (
        <ul>
          <li>
            <strong>Flip H</strong> and <strong>Flip V</strong> mirror the image.{' '}
            <strong>Replace image</strong> swaps in another image and keeps the sticker's place and
            settings.
          </li>
          <li>
            <strong>Edit image…</strong> opens the image large, with tabs under it.{' '}
            <strong>Crop</strong>: drag the box's corners or edges, or the box itself (arrow keys
            move it too), or pick a shape (<strong>Original</strong>, <strong>Square</strong>,{' '}
            <strong>4:3</strong> and others). Cropping cuts the image itself and shrinks W and H to
            match, so what is left keeps its size on the model; Undo brings the rest back.{' '}
            <strong>Rotate left</strong> and <strong>Rotate right</strong> turn a sideways photo
            upright (W and H swap, so it keeps its size), and <strong>Flip H</strong> and{' '}
            <strong>Flip V</strong> mirror it; the crop box turns with it.{' '}
            <strong>Presets</strong> (Mono, Noir, Vivid, Warm, Cool, Faded) set the sliders in one
            tap, so you can start from a look and fine-tune it; <strong>Save preset</strong> keeps
            the sliders as they are under a name of yours, to use on other stickers (× deletes it).{' '}
            <strong>Light</strong> (Exposure, Brightness, Contrast), <strong>Tone</strong>{' '}
            (Highlights, Shadows, Black point, Fade) and <strong>Color</strong> (Saturation,
            Vibrance, Warmth, Tint) change how the image's colors read before they are matched to
            your filaments, in the preview and every export. Each is a number with ▲ ▼ steppers,
            and clicking it pops out a slider, as for W and H; a dot marks a tab with changes. Press
            and hold <strong>Hold to compare</strong> to see the image without them.{' '}
            <strong>Drop color</strong>: click a color in the image to make it transparent, like{' '}
            <strong>Drop bg</strong> for a background that isn't white. <strong>Tolerance</strong>{' '}
            takes in the shades near it; <strong>Around the click</strong> drops only the area you
            clicked, <strong>Everywhere</strong> every pixel of that color. Nothing changes until{' '}
            <strong>Done</strong>, which is one undo step; <strong>Cancel</strong> or Esc leaves the
            sticker as it was.
          </li>
          <li>
            The sliders keep the image itself, so <strong>Reset adjustments</strong> under Image in the
            sticker's <strong>Settings</strong> view always goes back. Raise Contrast or Vibrance when a faded photo matches to too
            few colors; lower Saturation for a grayscale print; Warmth and Tint fix a photo taken
            in yellow or green light.
          </li>
          <li>
            <strong>Drop bg</strong> makes the light background around the image
            transparent; white inside the artwork, like eyes or highlights, stays.{' '}
            <strong>Drop all white</strong> clears every near-white pixel, including enclosed ones
            such as the inside of an O in white-background text.{' '}
            <strong>Flatten</strong> makes solid colors with hard edges, so soft edges don't print
            as an extra color or a see-through fringe. Best for logos and flat art.
          </li>
          <li>
            A blank image (transparent all over) isn't added, and <strong>Drop bg</strong>, Drop
            color or a crop that would leave nothing to print changes nothing.
          </li>
          <li>
            Text stickers have <strong>Text</strong> instead of Image: change the words, font,
            color or Bold and press <strong>Update text</strong> to redraw it. The letters keep their
            size, so a longer or taller text makes a bigger sticker. Redrawing undoes
            flips, crop, Drop bg, Drop all white and Flatten. A font file is only saved with the project if you add it (below); otherwise, after opening a
            project, choose the file again to redraw. <strong>Replace with image</strong> turns it
            into an image sticker.
          </li>
          <li>
            <strong>Align</strong> lines up text with more than one line.{' '}
            <strong>Letter spacing</strong> spreads or tightens the letters, and{' '}
            <strong>Outline</strong> draws a line round them. With an outline, choosing a filament
            colors the letters like it, and both colors are matched to your filaments.
          </li>
          <li>
            A text sticker's color: pick one of your filaments to print the text in exactly that,
            or choose any <strong>Color</strong> with <strong>Match color</strong> on, and it is
            mixed from your filaments as closely as they allow (<strong>Prints as</strong> shows
            the result).
          </li>
          <li>
            Fonts for new text stickers: built-in, any font installed on your computer, a font file
            you pick, or a Google Font loaded on request (unless Google Fonts are turned off in the
            setup or in <strong>Preferences</strong>). Click the font name box to see every
            choice, and type to search: all Google Fonts families are listed. For installed fonts,
            press <strong>List fonts</strong> first where the browser offers it; otherwise common
            names are suggested, and you can type any other.
          </li>
          <li>
            <strong>Project fonts</strong> are font files saved in the project: press{' '}
            <strong>Save to project</strong> after choosing a <strong>Font file…</strong>, or{' '}
            <strong>Add fonts…</strong> under <strong>Project fonts</strong>. They are listed in the
            font picker whenever the project is open, and <strong>Remove</strong> takes one out
            (stickers keep their picture). The font files travel with the project file, so share
            only fonts you may pass on.
          </li>
        </ul>
      )
    case 'filament':
      return (
        <ul>
          <li>
            Set these up first. While they are still the starter White, Black and Red, a note at
            the top of this panel says so. Changing a filament or adding one clears it, and
            if the starter set really is what you have, press{' '}
            <strong>These are my filaments</strong>. Your first image also asks{' '}
            <strong>What's loaded in your printer?</strong> (see Stickers).
          </li>
          <li>
            New projects start with three filaments: White, Black and Red. Add the spools you have
            and remove the rest with <strong>×</strong> (2–16 filaments). When you pick a printer
            and <strong>Filament setup</strong> in the Printer panel, the panel shows how many that
            setup holds; you can still load more and swap them by hand. The list shows four at a
            time; scroll it for the rest.
          </li>
          <li>
            <strong>Add filament…</strong>, in this panel or the <strong>Filaments</strong> menu, opens a
            window to add one by color: type a name, color and TD and press <strong>Add</strong>, or use a{' '}
            <strong>TD-1S</strong> over USB (Chrome or Edge on
            desktop), from a spool's NFC
            tag with <strong>Scan tag (USB)</strong> (see <strong>Scan tag</strong> under My filaments). The window's{' '}
            <strong>My filaments</strong> and <strong>Browse FilamentColors…</strong> buttons add a saved
            spool or a measured color instead. TD values marked{' '}
            <code>~</code> are approximate. A filament with no TD gets a rough estimate from its
            color and <strong>Material</strong> (PETG reads more translucent than PLA, ABS more
            opaque; often off by 2× or more, and it can't tell silk, metallic or translucent
            filaments), so scan it or type its TD for an accurate preview.{' '}
            <strong>Trouble connecting?</strong> under the TD-1
            buttons has tips for the scanner, and <strong>Trouble reading tags?</strong> for the
            tag reader.
          </li>
          <li>
            In the <strong>Add filament</strong> and <strong>Browse FilamentColors</strong> windows,{' '}
            <strong>Cancel</strong> undoes what you added there; <strong>Done</strong> keeps it.
          </li>
          <li>
            Click <strong>☆</strong> on a filament to keep it in <strong>My filaments</strong>,
            your own library of spools, and add it to other projects later.{' '}
            <strong>Suggest filaments…</strong> in the Filaments menu picks the saved spools that suit
            your stickers. See{' '}
            <strong>My filaments</strong> in the help topics.
          </li>
          <li>
            Each filament has a <strong>Material</strong> and a <strong>Brand</strong> under its
            name. FilamentColors fills them in; for a TD-1S scan, type them in the{' '}
            <strong>Imported filament</strong> box or in the list later. They go into the Orca,
            Bambu Studio and Snapmaker Orca 3MF as the slot's filament type and vendor, so the slicer opens with the
            matching generic preset (Generic PETG, Generic ABS…). Empty means PLA and Generic.
          </li>
          <li>
            Choose the <strong>object filament</strong>: the color the model itself prints in.
            Sticker colors are matched as they look over it.
          </li>
          <li>
            Change a filament's color (the square), name or TD in its row, or remove it with{' '}
            <strong>×</strong>. <strong>TD ~</strong> marks an approximate TD, and{' '}
            <strong>est.</strong> one estimated from the color. The object filament's square has a
            ring. Spoolmark needs at least two filaments, so with two loaded the{' '}
            <strong>×</strong> is off: add the replacement first, then remove the old one.
          </li>
          <li>
            <strong>Paint model…</strong> (in the <strong>Filaments</strong> panel and menu) colors the
            model itself, with no sticker. Pick a filament. With <strong>Brush</strong>, drag on the
            model and set the <strong>Brush radius</strong>; drag off the model to turn it. With{' '}
            <strong>Fill</strong>, the area a click would take is highlighted as you point: it spreads
            until it meets an edge sharper than the <strong>Edge angle</strong>, like smart fill in a
            slicer. <kbd>Alt</kbd>+scroll changes the angle (or the brush size) and the highlight
            follows. <strong>Wireframe</strong> draws the model's edges over it while you fill, with
            no lines across flat faces. To fill exactly what a run of edges closes off, double-click
            one of the edges: the loop it belongs to is outlined, the highlight follows your pointer
            from one side of the loop to the other, and a click fills the side you are on.{' '}
            <kbd>Esc</kbd> drops the loop. An edge that closes nothing off says so. <strong>Erase</strong> takes paint away. To pattern
            the whole model, pick a filament, a <strong>Pattern</strong> (Stripes, Checks, Dots or
            Camo) and a <strong>Repeat (mm)</strong>, then <strong>Cover model</strong>: the marks
            take that filament, and you can paint or erase over them. Covering again replaces the
            pattern. A pattern can cost many color changes, so check the count under the sticker
            list.{' '}
            <strong>Clear paint</strong> removes all of it, and each stroke or fill is one undo step. The
            3MF carries it as the slicer's own color painting, each in one filament (not a mix), so you
            can touch it up there. Opening a different model clears it.
          </li>
          <li>
            <strong>Not used</strong> on a filament means neither the model nor any sticker prints
            with it, with the stickers' images and <strong>Mix colors</strong> as they are now. It
            still takes a slot in the 3MF, so you can remove it to free a slot in your AMS or MMU,
            or add more mix colors to a sticker so the match can use it. It shows once a sticker
            is placed, and updates a moment after each change.
          </li>
        </ul>
      )
    case 'myfilaments':
      return (
        <dl className="help-defs">
          <dt>What it is</dt>
          <dd>
            Your own library of spools, kept in this browser and shared by every project. Pick a
            saved spool into a project instead of typing or scanning it again. Clearing the
            browser's site data clears it, so use <strong>Export filaments</strong> to keep a copy, or use{' '}
            <strong>Back up all settings</strong> in the File menu, which keeps it with every other
            setting.
          </dd>
          <dt>Saving</dt>
          <dd>
            Click <strong>☆</strong> on a filament in the Filaments list to save it; it turns to{' '}
            <strong>★</strong>. Click <strong>★</strong> to take it out of My filaments (the
            filament stays in the project). A colored <strong>☆</strong> means a spool is saved
            under that name with other values: click it to update the saved one. After a TD-1 scan,
            tick <strong>Save to My filaments</strong> in the <strong>Imported filament</strong>{' '}
            box. <strong>Save all from project</strong>, under <strong>Add filaments</strong> in the My filaments table, saves every filament in
            the project. Spools are matched
            by name, so saving an edited filament updates the saved one. Two filaments loaded
            together under one name are two spools, saved as “PLA Red” and “PLA Red (2)”.
          </dd>
          <dt>The My filaments table</dt>
          <dd>
            <strong>My filaments…</strong> (in the Filaments menu) opens
            your spools as a table over the 3D view. <strong>Back to model</strong> or Esc closes
            it. Click a heading to sort; search, or filter by brand, material, <strong>No TD</strong>,{' '}
            <strong>Possible duplicates</strong> (names that differ only by a number, or the same
            color, brand and material) or <strong>In this project</strong>. Edit a color, name,
            brand, material or TD in the table: Enter or leaving the field saves it, Esc undoes the
            typing.
          </dd>
          <dt>Several at once</dt>
          <dd>
            Tick rows, then <strong>Add to project</strong>, <strong>Set brand</strong>,{' '}
            <strong>Set material</strong> (empty clears it), <strong>Export selected…</strong> or{' '}
            <strong>Remove</strong>. <strong>Export all…</strong> saves the whole list, and <strong>Export for HueForge…</strong>{' '}
            writes the ticked rows, or all of them, as a HueForge library. Changes to
            My filaments are not part of Undo.
          </dd>
          <dt>Adding there</dt>
          <dd>
            Under <strong>Add filaments</strong>, type one and <strong>Save</strong> it, save one
            from <strong>Browse FilamentColors…</strong>, <strong>Import…</strong> a file,{' '}
            <strong>Save all from project</strong>, or scan.{' '}
            <strong>Scan with TD-1 (USB)</strong> fills the fields for you to check and{' '}
            <strong>Save</strong>; <strong>Scan tag (USB)</strong> saves the spool without adding it
            to the project. The scan buttons need Chrome or Edge on a computer.
          </dd>
          <dt>Spools your project uses</dt>
          <dd>
            When a change in My filaments reaches a spool that is in the open project, Spoolmark
            asks: <strong>Update project</strong> copies the changed values to it (one Undo step),{' '}
            <strong>Keep the project as it is</strong> leaves it.
          </dd>
          <dt>Before filaments are replaced</dt>
          <dd>
            Opening a project replaces your filaments with its own, and{' '}
            <strong>Remove</strong> in the too-many-filaments box drops some. If any of the
            filaments going away aren't in My filaments yet, Spoolmark asks first:{' '}
            <strong>Save to My filaments</strong> saves them and goes on,{' '}
            <strong>Don't save</strong> goes on without them, and <strong>Cancel</strong> stops.
            The starter White, Black and Red don't count.
          </dd>
          <dt>Adding to a project</dt>
          <dd>
            In the My filaments table click <strong>Add</strong>, or open <strong>My filaments</strong>{' '}
            inside <strong>Add filament…</strong>; spools already in the project show as added. The{' '}
            <strong>Object filament</strong> menu lists your saved spools that aren't in the
            project under a line: choosing one adds it and makes it the object filament. A
            sticker's <strong>Change color…</strong> has My filaments too (<strong>Use</strong>{' '}
            adds the spool and prints the sticker in it), and so does{' '}
            <strong>Add filament…</strong> in Choose colors. In that list, a search box appears once you have more than eight.
          </dd>
          <dt>Suggest filaments</dt>
          <dd>
            <strong>Suggest filaments…</strong> in the Filaments menu finds the spools, loaded or saved, that print your stickers closest to their images (the starter White, Black and Red only count once you have set up your filaments). Choose
            how many <strong>Filaments to load, counting those kept</strong>: the object filament
            any a sticker is set to print in and any the model is painted with always stay. By default only spools of the object
            filament's material are tried. It shows the set, the average color difference now and
            with it, and up to four stickers before and after. <strong>Use these filaments</strong>{' '}
            replaces the loaded ones (Undo brings them back). Fewer than you asked for means more
            would hardly help. Color pins that used a removed filament stop applying.
          </dd>
          <dt>Removing</dt>
          <dd>
            <strong>×</strong> next to a spool in the My filaments table deletes it from the library.
          </dd>
          <dt>Export and import</dt>
          <dd>
            <strong>Export filaments</strong> and <strong>Import filaments…</strong> in the Filaments menu;
            the My filaments table has <strong>Export all…</strong> and <strong>Import…</strong>.{' '}
            Exporting downloads <code>my-filaments.json</code>, a filament library
            file with every saved spool and its TD, material and brand, to back it up or move it to
            another browser or computer. Importing adds the spools in such a file.
            If a name is already saved with another color, TD, material or brand, the{' '}
            <strong>Same name, different filament</strong> box asks: <strong>Replace</strong>,{' '}
            <strong>Keep both</strong> (the new one is numbered, like “PLA Red (2)”) or{' '}
            <strong>Skip</strong>. Two such spools in one file are both kept. Files exported by
            earlier versions of Spoolmark import too.
          </dd>
          <dt>Other apps</dt>
          <dd>
            <strong>Import…</strong> also reads a HueForge filament library (<code>.json</code> or{' '}
            <code>.csv</code>), such as the one 3D Filament Profiles exports, and a Spoolman export
            of spools or filaments (<code>.json</code> or <code>.csv</code>). From a HueForge
            library only the spools marked owned are added, or all of them when none is. Spoolman's
            archived spools are left out, as is any filament without a single color. Spoolman has no
            TD of its own: an extra field named <code>td</code> is read.{' '}
            <strong>Export for HueForge</strong> downloads your saved spools as a HueForge library;
            a spool without a TD gets Spoolmark's estimate. My filaments holds 300 spools, so only the first 300 of a longer file are read.
          </dd>
          <dt>OpenPrintTag</dt>
          <dd>
            <strong>⤓</strong> next to a spool downloads it as an OpenPrintTag file (
            <code>.bin</code>): the data for an NFC tag on the spool, in the open standard Prusa
            started, to write onto a tag or open in another tool that reads
            OpenPrintTag. It holds the name, brand, material, color and TD, plus
            Spoolmark's own details in the tag's vendor fields. <strong>Import…</strong> also
            takes an OpenPrintTag file, such as one read from a spool's tag, or an NFC file a
            Flipper Zero saved (<code>.nfc</code>), and adds that spool.
          </dd>
          <dt>Scan tag</dt>
          <dd>
            <strong>Scan tag (USB)</strong> sits beside the TD-1 buttons: in <strong>Add filament…</strong> (the Filaments panel, menu
            and Choose colors) and in a sticker's{' '}
            <strong>Change color…</strong>. It reads the NFC tag on a spool with a PN532 reader or a
            Flipper Zero plugged in over USB, in Chrome or Edge on a computer. Both read OpenSpool,
            TigerTag and Bambu Lab spool tags; a Flipper also reads Prusa's OpenPrintTag tags. The
            first scan asks for the reader's USB port; then hold the tag flat on the reader, or on
            the back of the Flipper. The <strong>Scanned filament</strong> box shows what the tag
            says: check the name, material, brand, color and TD (most tags have no TD), then{' '}
            <strong>Add filament</strong>. <strong>Save to My filaments</strong> is ticked, so the
            spool is saved here too; from Change color… the sticker prints in it. A PN532 must be
            in its serial (HSU) mode. A Flipper needs recent firmware and an SD card, with its NFC
            app and qFlipper closed. To unlock a Bambu Lab tag, Spoolmark puts that tag's keys on
            the Flipper's SD card for the read, then removes them (a canceled scan can leave them
            there). Readers that aren't serial devices, such as the ACR122U, don't work. In Safari,
            Firefox and on phones, read the tag with a phone app or a Flipper and use{' '}
            <strong>Import…</strong>.
          </dd>
        </dl>
      )
    case 'printer':
      return (
        <dl className="help-defs">
          <dt>Slicer</dt>
          <dd>
            Orca, Bambu, Snapmaker Orca or Prusa: the slicer the 3MF is made for. Picking a printer
            switches to its maker's slicer: Bambu for Bambu Lab printers, Prusa for Prusa, Snapmaker
            Orca for Snapmaker, and Orca for every other maker. Pick another slicer afterwards if
            you use one (an X1 Carbon in Orca, say): the printer stays when that slicer has a
            preset for it. The 3MF needs Orca Slicer 2.5.0, Bambu Studio 2.5.3, Snapmaker Orca
            2.4.0 or PrusaSlicer 2.7, or newer: older releases have no mixed filaments or can't
            read the file. Slicers you don't use can be hidden in <strong>Preferences…</strong>{' '}
            (File menu); picking a printer whose maker's slicer is hidden asks whether to turn it on
            or use one of yours. Orca and Bambu
            Studio get physical filaments plus mixed-filament slots. Snapmaker Orca (for the
            Snapmaker U1) keeps its own list of mixed filaments, so it gets your filaments plus
            each mix as one of its mixed filaments, numbered after them. PrusaSlicer gets a solid
            extruder slot per color.
          </dd>
          <dt>Printer panel and menu</dt>
          <dd>
            The <strong>Printer</strong> panel shows the current <strong>Printer</strong>,{' '}
            <strong>Filament setup</strong> (once a printer is picked), <strong>Slicer</strong>,{' '}
            <strong>Nozzle</strong> and <strong>Layer height</strong>. Click one to change just that.
            The <strong>Printer</strong> menu has <strong>Saved printers</strong> (a check marks the
            one that matches your setup), <strong>Save current…</strong>,{' '}
            <strong>Select printer model…</strong>, <strong>Create custom printer…</strong>,{' '}
            <strong>Filament setup…</strong>, <strong>Nozzle size</strong>, <strong>Slicer</strong>,{' '}
            <strong>Layer height…</strong> (with <strong>Sub-layers</strong>) and{' '}
            <strong>Printer settings…</strong>, which has everything in one window.{' '}
            <strong>Cancel</strong> in a printer window puts back the settings it opened with;{' '}
            <strong>Done</strong> keeps the changes.
          </dd>
          <dt>Printer</dt>
          <dd>
            Lists every printer Orca or Bambu Studio ships a preset for (several hundred, grouped by
            maker), whichever slicer is picked. Click the menu and type to narrow it: every word must
            appear in the maker or model, in any order, and spaces don't matter
            (<code>kobra2</code> finds Kobra 2). ↑ and ↓ move through the list, Enter picks and Esc
            closes it. Snapmaker Orca uses Orca's printers. Orca,
            Bambu Studio and Snapmaker Orca open the 3MF with that
            printer's preset selected, for the nozzle chosen below (or 0.4 mm if the printer has no
            preset for it), with that preset's default process (speeds, prime tower) at your{' '}
            <strong>Layer height</strong>, and the model is centered on its bed. Snapmaker Orca's
            first layer is set to the same height. If its <strong>Color Mixing</strong> list is
            missing mixes, start a new project there with all your filaments loaded, then use{' '}
            <strong>File › Open Project</strong>. PrusaSlicer only gets the model
            centered on the bed; pick the printer there.{' '}
            <strong>Keep the slicer's printer</strong> leaves the printer as it is. Printers you add
            under <strong>Custom printers</strong> are listed first, under Custom, for every
            slicer. If the model is bigger than the printer you pick, a warning says by how much;
            press OK and export as usual, or resize it under <strong>Size (mm)</strong> in the
            Model panel.
          </dd>
          <dt>Bed in the 3D view</dt>
          <dd>
            With a printer picked, the 3D view draws its build plate to scale under the model,
            with a 10 mm grid, and its build volume (bed width × depth × max height) as a thin
            wireframe box. A tab on the plate's front edge, towards the right, like the one you lift a
            real plate by, shows the printer maker, model and the size chosen under <strong>Nozzle</strong>. The
            model sits on the plate as the slicer will place it: centered, in its print orientation.
            The box turns orange when the model doesn't fit. Zoom out to see
            the whole bed under a small model. Turn the view to look from below (<strong>Bottom</strong>{' '}
            on the view cube) and the bed has a hole exactly the model's shape, so you can see its
            bottom and place stickers there.
          </dd>
          <dt>Custom printers</dt>
          <dd>
            For a printer the list doesn't have, or one you've changed. Press{' '}
            <strong>Add custom printer</strong>, give it a name, its <strong>Bed width</strong>,{' '}
            <strong>Bed depth</strong> and <strong>Max height</strong> in mm, and how many{' '}
            <strong>Filaments</strong> it holds at once, then press <strong>Save</strong>. The new
            printer is selected. The model is centered on its bed, the too-big
            warning uses its size, and its Filament setup holds the filaments you gave it. The 3MF
            doesn't name a printer preset for it: the slicer keeps the printer it has selected, so
            pick your own preset there. <strong>Edit</strong> changes a custom printer and{' '}
            <strong>×</strong> deletes it. Custom printers are kept in this browser.
          </dd>
          <dt>Filament setup</dt>
          <dd>
            After picking a printer, choose how it is fed under <strong>Filament setup</strong>:
            the printer alone, or with its multi-material units, such as one to four AMS on a Bambu
            X1, P1, P2, H2 or X2, an AMS lite on an A1, or CFS units on a Creality K2. Printers whose
            unit has its own preset (Prusa MK4S MMU3, Prusa XL 5T, Creality K1C CFS-C and so on) are
            listed with it. The setup sets how many filaments it holds at once. A newly picked
            printer starts on the smallest setup that holds your filaments, and keeps the setup you
            last chose for it. When you have more filaments than the setup holds,{' '}
            <strong>More filaments than the printer holds</strong> pops up: tick the ones to keep
            and press <strong>Remove</strong>, press <strong>Keep all</strong> to keep them and swap
            spools by hand during the print (it won't ask again for that setup, even after a reload,
            until you pick another printer or setup), or, when a slicer,
            printer or setup change caused it, <strong>Cancel</strong> to go back to the one you
            had. <strong>Custom</strong> is for setups not listed (an AMS HT, for example).
            Spoolmark needs at least two filaments, so a printer on its own still gets two: you
            swap the second by hand.
          </dd>
          <dt>Nozzle</dt>
          <dd>
            0.2 to 0.8 mm. Print check measures against it, and it sets the Detail of new stickers
            (two color cells per nozzle line). Stickers whose Detail you haven't changed follow it.
          </dd>
          <dt>Layer height and Sub-layers</dt>
          <dd>
            Set them as in your slicer (Sub-layers is for Orca Slicer and Bambu Studio). A mix gives each filament
            a share of the layers, so a sticker only a few layers deep can't show fine mixes. At
            0.2 mm layers a 0.4 mm sticker on a flat top spans 2 layers: pure filaments and 50/50
            only. On a wall it spans many layers and every mix prints. Each spot of a sticker is
            matched only to mixes its layers can print, by how steep it is in the print
            orientation. For finer mixes on a top, make the sticker thicker, use a lower layer
            height, or tick <strong>Sub-layers</strong> if your slicer prints mixes in two passes
            per layer (Orca's Mixed color sublayer). Snapmaker Orca has no Sub-layers setting: it
            gives each filament whole layers. PrusaSlicer prints each mix as its own solid slot, so
            this doesn't apply there; there Layer height is only used for the color change
            estimate in <strong>Export…</strong>.
          </dd>
          <dt>Mixed colors on flat tops</dt>
          <dd>
            On a face within 10° of level you mostly see a sticker's top layer. The preview and the
            3MF work out which filament your slicer puts in each layer of a mix, and how much shows
            through by each filament's TD, so the slicer and layer height set here change the
            predicted colors. On walls and slopes, and in <strong>Choose colors</strong> and{' '}
            <strong>Suggest filaments</strong>, a mix is shown as the average of its colors.
          </dd>
          <dt>Saved printers</dt>
          <dd>
            Keeps your printers for next time, at the top of Printer settings. Type a name and
            press <strong>Save current</strong> (or pick <strong>Save current…</strong> in the
            Printer menu) to save the slicer, Printer, Filament setup, Nozzle, Layer height and
            Sub-layers as they are now. <strong>Load</strong> puts them back and leaves your filaments
            as they are: spools are kept in My filaments, not with a printer. <strong>×</strong>{' '}
            deletes a saved printer. Saving under a name already in
            the list shows <strong>Update</strong> and replaces it. Saved printers are kept in this
            browser.
          </dd>
        </dl>
      )
    case 'export':
      return (
        <dl className="help-defs">
          <dt>Export… in the File menu</dt>
          <dd>
            Opens <strong>Color changes</strong>, <strong>Download 3MF</strong> and{' '}
            <strong>Download full-color GLB</strong> in a window. The window closes once the file
            downloads, and a note over the 3D view says what was exported and any warnings.
          </dd>
          <dt>File name</dt>
          <dd>
            What the downloaded 3MF or GLB is called. It starts as the model's name followed by{' '}
            <code>-stickers</code>, and the extension is added for you. Leave it empty to use that
            name. What you type is kept until you load another model or reload the page.
          </dd>
          <dt>Orientation</dt>
          <dd>
            Which way up the model goes on the bed in the 3MF, set in the Model panel under the
            scale. <strong>Default</strong> is the way up the file is (its +Z up).{' '}
            <strong>Auto</strong> turns it so the stickers print best: mixed colors facing up,
            where the layers blend, and as little as possible facing down onto supports or the
            bed. Pure-filament stickers print fine on walls, so on their own they don't move the
            model. Among equally good ways up it keeps the current one, or else picks the one with
            the most model flat on the bed. It only looks at the stickers: check strength,
            supports and bed adhesion in the slicer, which may be better another way up. To choose
            yourself, press <strong>Lay Face On Bed</strong> and click a face (<kbd>Esc</kbd>{' '}
            cancels). The view turns to show the model as it will sit on the bed. Print check
            measures steep faces against this orientation. It is saved with the project, and only
            changes the 3MF: the full-color GLB keeps the file's orientation.
          </dd>
          <dt>Rotation (°)</dt>
          <dd>
            Turns the model on the bed, under <strong>Orientation</strong> in the Model panel.
            Positive is counterclockwise seen from above. Use it to line a long part up with the
            bed, or to choose which side faces the front. The size shown and the too-big warning
            follow it. It doesn't change which way is up, so <strong>Default</strong>,{' '}
            <strong>Auto</strong> and <strong>Lay Face On Bed</strong> keep it;{' '}
            <strong>Reset</strong> goes back to 0°. It is saved with the project, and only changes
            the 3MF.
          </dd>
          <dt>Color changes</dt>
          <dd>
            An estimate of how often the printer has to swap filament, and how long that takes.
            Every layer that prints more than one filament needs a change for each extra one, and
            on an AMS or MMU each change (unload, load, purge) can take longer than printing the
            layer. It counts layers at the <strong>Layer height</strong> set in the Printer panel,
            in the print orientation, from the same colors the 3MF gets, paint on the model included. In Orca and Bambu Studio
            a mix takes turns layer by layer (both in every layer with Sub-layers); in PrusaSlicer
            each mix is its own slot. <strong>Seconds per change</strong> starts at a typical time
            for the Filament setup (about 90 s for an AMS, 20 s for toolheads, 10 s for the Snapmaker
            U1); set your own if you
            know it, and <strong>Reset</strong> goes back. It is only the swapping: your slicer
            shows the full print time, and it may order filaments differently.
          </dd>
          <dt>Download 3MF</dt>
          <dd>
            For the slicer picked in the Printer panel. To export for another one, pick it under{' '}
            <strong>Slicer for this export</strong>: the project keeps its own slicer, and the
            window starts on it again next time. The file, <strong>Color changes</strong> and the
            status message follow your pick, using your printer if that slicer has a preset for
            it (else the printer last picked for that slicer). The preview still follows the
            project's slicer, so mixes can differ between slicers. For PrusaSlicer, open it as a project; if
            asked about multiple parts, load them as separate objects. In Snapmaker Orca the mixes
            are listed under its mixed filaments; when you send the print, map only your physical
            filaments to toolheads. The status message in{' '}
            <strong>Show logs…</strong> (Help menu) names any sticker Print check flags.
          </dd>
          <dt>What the 3MF says about each filament</dt>
          <dd>
            For Orca, Bambu Studio and Snapmaker Orca, each slot gets its color, its filament type and vendor from{' '}
            <strong>Material</strong> and <strong>Brand</strong> (a mix takes the material of its
            biggest part), and a matching generic preset. Check temperatures in the slicer before
            printing. Each slot's TD is also written as <code>filament_transmission_distance</code>,
            a setting proposed for OrcaSlicer that slicers don't read yet; it's estimated from the
            color where you haven't set one. PrusaSlicer gets colors only.
          </dd>
          <dt>Download full-color GLB</dt>
          <dd>
            A textured model whose stickers keep the image's own colors instead of filament mixes,
            for full-color printers, print services and renders. The model is in the object
            filament's color. Flush stickers are not cut into the model.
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
    case 'logs':
      return (
        <ul>
          <li>
            <strong>Show logs…</strong>, in the <strong>Help</strong> menu, opens the Logs window.
          </li>
          <li>
            It lists every status message since you opened Spoolmark, oldest first, with its time:
            what a load, export, scan or placement just did, or why it failed. A message repeated in
            a row shows once with a count. The log isn't saved, so reloading the page empties it.
          </li>
        </ul>
      )
    case 'privacy':
      return (
        <ul>
          <li>
            Everything runs in your browser. Models and images are never uploaded, and there is no
            account.
          </li>
          <li>
            Besides the app itself and the examples you open (both from Spoolmark's own site), the
            one network request is a Google Font you choose to load for a text sticker. Google sees
            that request (your IP address and browser) and can log it. To rule it out, open{' '}
            <strong>Preferences…</strong> in the <strong>File</strong> menu and untick{' '}
            <strong>Allow Google Fonts</strong>; the other fonts still work.
          </li>
          <li>
            spoolmark.com is hosted on GitHub Pages, and GitHub logs visitors' IP addresses for
            security. <strong>Privacy policy</strong> in the <strong>Help</strong> menu says what
            leaves your computer and who sees it.
          </li>
          <li>
            Your browser keeps a copy of Spoolmark after the first visit, so it opens and works
            without a connection (except loading a Google Font). A new version is used once every
            Spoolmark tab has been closed and it is opened again.
          </li>
          <li>
            Spoolmark is free and open source under the AGPL-3.0-or-later: there is no paid tier,
            and anything you make with it is yours to use, commercially or not, without
            attribution. It was built with AI: Claude, Anthropic's coding agent, wrote most of the
            code, under human direction and testing. <strong>Source code</strong> in the{' '}
            <strong>Help</strong> menu links to it.
          </li>
          <li>
            Models: STL, OBJ, 3MF (mesh only; 3MF colors and slicer settings are not imported), and
            GLB or PLY, which open as STL without their colors. <strong>Download STL parts</strong>{' '}
            and <strong>Download OBJ parts</strong> in the Export window give a zip with one solid per
            color, to load together as parts of one object.
            Small mesh problems are repaired on load. A model that still isn't watertight is
            exported as-is with a note (slicers repair it on import). If an export stops because a
            sticker part isn't watertight, that's a Spoolmark bug: please report it with the project
            file.
          </li>
          <li>
            TD-1S scanning needs Chrome or Edge on desktop and a data USB cable. Close HueForge if it
            has the port open. <strong>Scan with TD-1 (USB)</strong> reuses a paired port only if it
            is a TD-1 (or the port you picked this session); otherwise it asks you to pick one, so
            other USB devices are never opened. If the remembered port won't open, it asks you to
            pick the port; if it sends nothing, the next <strong>Scan with TD-1 (USB)</strong>{' '}
            asks. In Safari,
            Firefox and other browsers without USB access, the TD-1 buttons are grayed out and a
            note says scanning needs Chrome or Edge; type the TD or use{' '}
            <strong>Browse FilamentColors…</strong> instead.
          </li>
          <li>
            <strong>Scan tag (USB)</strong> reads a spool's NFC tag in the browser; the tag data is
            never sent anywhere. Like the TD-1 scan, it reuses a paired USB port only when
            it is clearly the tag reader's (the one you picked); otherwise it asks you to pick one.
          </li>
          <li>
            Spoolmark is alpha software, as the welcome message on your first visit says. Found a
            problem? Press the <strong>Report a bug</strong> button at the top right of the 3D view, or
            choose <strong>Report a bug…</strong> in the <strong>Help</strong> menu (
            <kbd>{shortcut('reportBug')}</kbd>). It opens a GitHub issue with your version and setup
            filled in. <strong>Include screenshot</strong> (of the 3D view) and{' '}
            <strong>Include project</strong> put those files in a zip that downloads: drag it into the
            issue's <strong>Files</strong> box to attach it. Nothing is uploaded for you, and what
            you attach is public, so the project, which holds your model and images, is left out
            unless you tick it.
          </li>
          <li>
            <strong>Back up all settings</strong> (File menu) downloads every setting Spoolmark keeps
            in this browser as one file (<code>spoolmark-settings-</code> and the date,{' '}
            <code>.json</code>): Preferences and the theme, your saved Edit image presets, the printer, slicer, nozzle and layer
            settings with your saved and custom printers, the loaded filaments, My filaments, and
            the panel layout and which first-visit notices you've seen. Your model and stickers
            aren't in it: <strong>Save project</strong> keeps those.
          </li>
          <li>
            <strong>Restore settings…</strong> opens a backup, on this browser or another one, and
            lists what each part would change. Untick a part to keep what you have; ticked parts
            replace it when you press <strong>Restore</strong> (My filaments is replaced, not
            merged: use <strong>Import filaments…</strong> to add spools to yours). The open
            model and stickers stay, and Undo takes back the loaded filaments and the printer, slicer,
            nozzle and layer settings. The layout takes effect the next time you open Spoolmark.
          </li>
          <li>
            <strong>Reset Spoolmark…</strong> (File menu) forgets everything Spoolmark has saved in
            this browser (your filaments, My filaments, printers, theme, panel layout, Preferences,
            and the welcome, setup and tour flags), the autosaved project and the recent projects, then
            reloads the page,
            closing the current model. It asks first and cannot be undone.
          </li>
        </ul>
      )
  }
}

export function HelpDialog({
  open,
  topic: openAt,
  onClose,
  onStartTour,
  onStartSetup,
}: {
  open: boolean
  /** The topic to show when it opens (Getting started if not given). */
  topic?: HelpTopicId
  onClose: () => void
  /** Closes help and starts the guided tour. */
  onStartTour?: () => void
  /** Closes help and opens the setup (printer, filaments, fonts). */
  onStartSetup?: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [topic, setTopic] = useState<HelpTopicId>(openAt ?? 'start')
  const [shownFor, setShownFor] = useState<{ open: boolean; at?: HelpTopicId }>({ open, at: openAt })
  // Each time it opens, start at the topic asked for.
  if (shownFor.open !== open || shownFor.at !== openAt) {
    setShownFor({ open, at: openAt })
    if (open) setTopic(openAt ?? 'start')
  }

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
      onClose={onDialogClosed(onClose)}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {open ? (
        <div className="help-dialog-body">
          <header className="help-dialog-head">
            <h2 id="help-dialog-title">Help</h2>
            {onStartSetup && (
              <button type="button" className="btn ghost help-tour-button" onClick={onStartSetup}>
                Set up
              </button>
            )}
            {onStartTour && (
              <button type="button" className="btn ghost help-tour-button" onClick={onStartTour}>
                Take the tour
              </button>
            )}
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
                className={`help-tab${t.sub ? ' sub' : ''}${topic === t.id ? ' active' : ''}`}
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
            <h3>
              {TOPICS.find((t) => t.sub && t.id === topic)
                ? `Stickers › ${TOPICS.find((t) => t.id === topic)!.label}`
                : TOPICS.find((t) => t.id === topic)!.label}
            </h3>
            <Topic id={topic} />
          </section>
        </div>
      ) : null}
    </dialog>
  )
}
