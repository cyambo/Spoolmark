# Spoolmark

I've been seeing creators releasing their 3d printing utilities that serve a real purpose.  I didn't want to pay to put stickers on my prints, or be hobbled by licensing. So, after a bunch of tokens spent, Spoolmark is here.

**Spoolmark was built with AI.** I directed it, tested it and made the design calls; Claude (Anthropic's coding agent) wrote most of the code. `CLAUDE.md` holds the instructions it works from, and commits it wrote carry a `Co-Authored-By: Claude` line.

**Spoolmark is free and open source.** The code is licensed under the [AGPL-3.0](LICENSE), with no paid tier, no account and no tracking. Plus anything created with Spoolmark is free to use commercially and non-commercially without attribution.

Everything runs in your browser: your models and images are never uploaded anywhere, the app makes no calls to third-party services (fonts and filament data are bundled; the one exception is a Google Font you choose to load for a text sticker, which **Preferences** can turn off), and there's no account or sign-up.

After the first visit Spoolmark also works offline: the browser keeps a copy of the site (`public/sw.js`), and a new version takes over once every Spoolmark tab has been closed.

Production URL: [https://spoolmark.com](https://spoolmark.com) (GitHub Pages + custom domain).

## Why Spoolmark

- **Color matching that knows your filaments** — stickers are posterized to mixes of the filaments you actually have loaded, matched using each one's TD (transmission distance) as it looks over the object filament underneath. TD comes from a TD-1S scan, a typed value, or the bundled FilamentColors library, so no TD-1 is needed. **Mix colors** goes from pure filaments up to 32 blends, and the **Colors** panel lets you pin or merge what the match chose.
- **Built for what prints** — **Print check** flags detail, gaps and color specks narrower than one nozzle line, flush stickers sunk too deep for a thin part, a Thickness or Flush depth under one layer, and mixed colors on walls (where layer-by-layer blends print as stripes). Color **Detail** follows the nozzle. Stickers are real solid geometry (manifold-safe), not just paint.
- **Surface-aware placement** — **Wrap** lays stickers on like vinyl, all the way round a cylinder and right to the rim of thin parts; **Project** casts them straight on. **On top** or **Flush**, with chamfer and **Level top** options.
- **Stamp like a brush** — every click stamps another copy that inherits the last one's settings; merge them into one group or keep them separate.
- **One project, several slicers** — 3MF for **Orca**, **Bambu Studio**, **Snapmaker Orca** and **PrusaSlicer**, each in the format it expects, plus a full-color **GLB** for full-color printers, print services and renders.
- **Private, free and open source** — runs entirely in your browser with no account and no uploads. The code is AGPL-3.0, and anything you make with it is yours to use commercially or not, with no attribution.

## How Spoolmark is different

Spoolmark is a new way to put stickers on 3D prints. It builds on ideas other people got working first: decals on a 3D model's surface, colors matched using TD (made popular by HueForge for flat layered pictures), and slicers that mix colors by alternating filaments from layer to layer (started by the OrcaSlicer Full Spectrum fork, and now in Orca, Bambu Studio and PrusaSlicer's ColorMix). HueForge turns a picture into a flat layered print; Spoolmark puts color on a 3D model you already have. What Spoolmark adds is one workflow that puts them together for stickers on 3D models:

- **Matched to what's under it.** A sticker on a curved 3D surface is matched to blends of the filaments you have loaded, using each one's TD as it looks over the object filament underneath, not to an ideal palette.
- **Solid geometry, not paint.** Stickers stand **On top** of the surface or sit **Flush** in it, wrap round cylinders and stop at the rim of thin parts.
- **Checked against how mixes print.** Layer-by-layer blends only look right on faces that point up; on a wall they show as stripes. **Print check** flags that along with detail too fine for the nozzle, and **Auto orient** turns the print so the stickers face up.
- **One project, each slicer's format.** Mix slots for Orca and Bambu Studio, mixed filaments for Snapmaker Orca, solid slots for PrusaSlicer, and a full-color GLB.

## How it works

**First visit** — a short welcome card with two ways in: **See a demo** loads a mug lying on its side with one large Spoolmark logo and the word SPOOLMARK, both **Flush**, in the built-in Sora font, all mixed from cyan, magenta, yellow and white filaments, with nothing for the print check to flag (the empty 3D view has the same **or see a demo** button), or **Open my model** goes to the file picker. The demo shows a short note over the view with **Open my model** and **Take the tour**; opening your own model puts your own filaments back. Nothing else is asked up front: **Set up** (in the Help screen or **Set up…** in the Help menu) asks for your printer and slicer, the filament setup, nozzle and layer height, your filaments and object filament, whether you have a TD-1S scanner or NFC tag reader (the same switches as in **Preferences**) and whether Google Fonts may be used for text stickers, and the Filaments panel says so until you have set your filaments. The alpha, AI and license details are a fold on the welcome card.

1. Upload an **STL**, **OBJ** or **3MF**
2. Load filaments (2–16). New projects start with three: **White** (the object filament), **Black** and **Red**; add or remove spools in the **Filaments** panel. Until you change them, a note in the Filaments and Stickers panels asks you to set them up first (**These are my filaments** if the starter set is what you have). Load them as manual colors, **TD-1S** via Web Serial (tick **Use a TD-1S scanner** in **Preferences** to show **Scan with TD-1 (USB)**), or **Browse FilamentColors…** — no TD-1 needed. Browse by brand or material (or search), optionally only swatches with a TD value. **My filaments** keeps your own spools in the browser across projects: ☆ on a filament saves it, and the **My filaments** list adds a saved spool to any project, with **Export…** / **Import…** to move the list as a filament library file (JSON, with TD, material and brand: [docs/filament-library.md](docs/filament-library.md)). Importing a name you have saved with another color or TD asks **Replace**, **Keep both** or **Skip**. Saving an edited filament (☆ or **Save all**) updates the saved one. **Suggest filaments…** picks, from the loaded and saved spools, the ones that print your stickers closest to their images: choose how many to load (the object filament and any a sticker is set to stay; by default only its material is tried), compare the stickers before and after, then **Use these filaments**. **⤓** next to a saved spool exports it as an [OpenPrintTag](https://specs.openprinttag.org) file (`.bin`), the data for an NFC tag on the spool, and **Import…** reads one back. **Import…** also reads HueForge filament libraries (such as 3D Filament Profiles' export) and Spoolman's spool or filament exports, as JSON or CSV, and **Export for HueForge…** writes your spools as a HueForge library. **Scan tag (USB)**, beside the TD-1 buttons (tick **Use an NFC tag reader** in **Preferences** to show it), reads the NFC tag on a spool (OpenSpool, TigerTag or Bambu Lab) with a PN532 reader over USB, in Chrome or Edge on a computer, and adds it as a filament after you check it, saving it to My filaments too unless you untick that; elsewhere, read the tag with a phone app and use **Import…**. Opening a project (which brings its own filaments) or removing filaments first offers to save any that aren't in My filaments yet. Measured brand colors are under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (see [public/data/README.md](public/data/README.md)). Where FilamentColors lists a TD (mm, HueForge scale) it is imported as an approximate TD, shown as `~` — a TD-1 scan or a typed TD replaces it; swatches without one fall back to an estimate from the color and material.
3. Choose the **object filament** (what the model itself prints in) — sticker matching uses TD + color as they appear over that base
4. Place any image (PNG / JPEG / WebP / SVG; pick it, drop it on the view or paste it) or typed **text** — the preview **posterizes** to mixes of those filaments
5. Use the **mix colors** slider (N … 32) to go from pure filaments up to blended mix colors
6. In the **Printer** panel, choose your printer (type in the Printer menu to narrow it to a maker or model) and the nozzle. Picking a printer switches the 3MF target to its maker's slicer (**Bambu** for Bambu Lab, **Prusa** for Prusa, **Snapmaker Orca** for Snapmaker) and to **Orca** for every other maker; pick another target afterwards if you slice somewhere else, and the printer stays when that slicer has a preset for it. Slicers you don't use can be unticked under **Slicers** in **Preferences…** (File menu) to hide them; picking a printer whose maker's slicer is hidden asks whether to turn it on or use one you show instead. The 3D view draws that printer's bed under the model, with a tab on its front edge, towards the right, showing the maker, model and nozzle size (e.g. "Bambu Lab X1 Carbon 0.4mm"). Seen from below, the bed never hides the model, so you can see its bottom and place stickers there
7. Export a **3MF** — Orca/Bambu get mixed-filament slots (shared bbs format); Snapmaker Orca gets your filaments plus each mix as one of its own mixed filaments; Prusa gets solid extruder slots (recipe RGB) plus project metadata

**Test prints** — [`test-prints/`](test-prints/README.md) has ready-to-open projects for checking your printer and filaments: color swatches, a detail ladder, a thickness ladder, Flush and chamfer depths, a wrapped cylinder, walls against tops, overlapping translucent stickers, a Benchy, a text legibility ladder, Project against Wrap on a dome, Level top, Smoothing and Remove specks, a part printed on its side, and two artworks (a painting and a woodblock print) on a plaque, a cylinder and a dome. Its README says what each one tests and what to look for. `npm run test-prints` rebuilds them from `scripts/make-test-prints.ts`.

Each filament has a **Material** and **Brand** (filled in from FilamentColors, typed for TD-1S scans and manual colors). The Orca, Bambu and Snapmaker Orca 3MF writes them as each slot's `filament_type` and `filament_vendor`, names the matching generic preset (`Generic PETG`, `Generic ABS`…; anything else starts from `Generic PLA`), and writes each slot's TD as `filament_transmission_distance` (strings in mm, one per slot; estimated from the color where unset). That key was proposed for OrcaSlicer in PR #16759 and isn't read by any slicer yet: slicers skip keys they don't know without reading the value. A mix slot takes the material of its largest component and the TD of the blend. PrusaSlicer exports carry colors only.

**Print orientation** (under Export) — the 3MF prints the file's +Z up unless you change it. **Auto orient** turns the print so the stickers print best: mixed colors facing up (where layer-by-layer blends work) and as little as possible facing down onto supports or the bed. It never turns the model just for bed contact, and among equally good options keeps the current one or picks the most bed contact. It only considers the stickers, so check strength, supports and adhesion in the slicer. **Place face on bed…** lets you click the face that goes down, and **Sticker up** turns the selected sticker to face up. **Show on bed** turns the view to the print's orientation; **Use file orientation** goes back. Print check uses this orientation, and it is saved with the project.

**Color changes** (under Export) — an estimate of how many filament changes the print needs and how long they take. Every layer that prints more than one filament needs a change (unload, load, purge) for each extra filament, and on an AMS or MMU that can take longer than printing the layer. It counts layers at the Printer panel's **Layer height**, in the print orientation, from the same colors the 3MF gets: in Orca and Bambu Studio a mix takes turns layer by layer (or prints both filaments in every layer with Sub-layers), in PrusaSlicer each mix is its own slot. **Seconds per change** starts at a typical time for the Filament setup (90 s for an AMS, CFS or Custom, 80 s for an MMU3, 75 s for an AMS lite, 30 s for two nozzles, 20 s for toolheads); set your own, or **Reset**. It is only the swapping time: the slicer shows the full print time, and may order filaments differently (`src/lib/printTime.ts`).

**Download full-color GLB** (under Export) writes a textured GLB whose stickers keep the image's own colors instead of filament mixes — for full-color printers, print services and renders. The model is in the object filament's color; flush stickers are not cut into it.

Spoolmark used to have a separate Standard mode for full-color GLB stickers. It was folded into the GLB export above; projects saved in Standard mode still open, with their stickers matched to filaments.

**Choose colors** — adding an image first shows it as it prints, side by side at a few **Mix colors** settings with the print check's verdict on each, plus **Smoothing** and **Remove specks** sliders. When part of the picture is a color no mix of your filaments gets close to, a note names it (the sticker's **Color** section says the same). **Place sticker** places the one picked. Colors are matched in OKLab, and colors your filaments can't reach keep their hue (see Notes). Mixes are chosen greedily, then refined by swaps, and a small color that stands out (a thin outline) keeps a slot of its own.

**Not used** — a filament in the Filaments panel that neither the model nor any sticker prints with is tagged **Not used**, with a count above the list. It still takes a slot in the 3MF: remove it to free an AMS or MMU slot, or raise a sticker's **Mix colors** so the match can use it. It reads the same colors the 3MF gets, counting hidden stickers, and appears once a sticker is placed.

**Colors panel** (selected sticker): lists the colors the match chose, with their share of the sticker. Set any of them to print as another color it uses (merge near-duplicates) or as any single filament (force one the match didn't pick). Pins are saved with the sticker and apply to the preview and the 3MF.

## Sticker editing

The selected sticker's settings are in five foldable sections, in the order you work: **Place**, **Surface**, **Height**, **Color** and **Image** (or **Text** for a text sticker). Rarer settings sit under **More**, which names what it holds, and Spoolmark remembers which sections you leave open. A setting that does nothing for this sticker is grayed out with the reason. Every panel and section heading has a **?** that opens the help on just that part.

- **Menus** — **File**, **Edit**, **View** and **Help** float as pills at the top left of the 3D view. File opens and saves models and projects and has **Preferences…**, **Back up all settings**, **Restore settings…** and **Reset Spoolmark…**, Edit has Undo, Redo and the selected sticker's Duplicate, Move, Hide, Lock and Delete, View has **Reset view**, **Full color**, **Print preview** and the theme, and Help opens the help, the shortcuts and the tour. Each item shows the shortcut it already has, written the way your platform writes it; the menus add no new ones. They work from the keyboard too: Tab to a menu, then the arrow keys, Enter and Esc.
- **Undo / redo** — in the **Edit** menu, or ⌘/Ctrl+Z and ⌘/Ctrl+Y (or Shift+Z). They cover sticker changes and the setup the stickers print with: filaments, the object filament, slicer, printer and filament setup, nozzle, layer height and sub-layers, and print orientation. A filament change and the sticker changes it causes (Mix colors clamped, Detail following the nozzle) undo together, and a run of edits to one control (dragging a filament's color, typing its name) is one step. The status line says what an undo put back. Opening a model or project starts a fresh history; model size isn't undone.
- **Sticker mode** — adding an image or text sticker stays in placement: the sticker follows the cursor and every click stamps another copy, no duplicating needed. Drag turns the model between stamps. The brush panel sets **Size** and **Rotate** for the preview and the next stamps (also ⌘/Ctrl/Alt+scroll or `[` `]` to resize, `,` `.` to turn 15°). Stamps start with **Don't wrap to back** on, like paint: a brush bigger than the part is trimmed where the surface turns away instead of wrapping round and lapping over itself (each lap sits a shell higher, so it floats). On thin parts (nails, plates) it still runs right to the rim, wherever on the part you stamp. Turn it off in the brush panel to wrap stamps all the way round. Each stamp is its own sticker and copies the last one's other settings (mode, mapping, colors, flips), so edits to the newest stamp carry on to the next. Esc or **Done placing** ends it. After two or more stamps the view asks whether to **Merge into one** group or **Keep separate**; tick **Do this every time** to stop asking, and **Ask each time** in the brush panel to start again. Stamps kept separate (or duplicates) can be grouped later: select one and **Group with copies…** lists the other stickers that use the same image; ticked ones join its group, take its settings and keep their own places. **Ungroup** splits a group again.
- **Place** — drag the selected sticker in the 3D view to move it (a see-through copy shows where it lands; let go off the model or press Esc to cancel; dragging anywhere else still turns the view) · **Move** a placed sticker (R; ⌘/Ctrl/Alt+scroll resizes it as you move) · **Duplicate** (⌘/Ctrl+D; the copy goes beside the original) · nudge with **←** **↑** **↓** **→** or the arrow keys (1 mm, Shift for 10 mm) · **Center** · under More, the position in **X** / **Y** / **Z** mm and **Mirror copy across** X, Y or Z (the picture mirrored, text left readable) · **Delete** (Del / Backspace) · **W** / **H** in mm on one line, with ▲ ▼ steppers (1 mm; arrow keys, Shift for 10 mm), a slider that pops out when you click the number, and a padlock between them that locks the aspect · **Rotate** with −15°, Snap 15° and +15°, the same controls as the brush. `[` `]` resize and `,` `.` turn the selected sticker too.
- **Surface: Wrap or Project** — Wrap (the default for new stickers) lays the sticker on the surface like vinyl: it follows curves and edges, goes all the way round a cylinder and laps over itself when it is wider than the way round. It runs right to the rim of thin parts (nails, plates, fins) and stops there instead of crumpling round onto the back, and goes down into grooves and between ribs and back up. Inside a hollow (a tray, a box) it climbs the walls (with **Don't wrap to back**, only up to the rim), and in the inside corners, where two parts of the image would land on the same wall, the part nearer the placement point stays and the other is left out. **Don't wrap to back** cuts the sticker where the surface turns more than 90° away, and stops it at the rim of a hollow instead of going down the outside; edges under 3 mm above the placement point (raised text, ridges) are still wrapped over (grayed out when no side runs that far round). Project casts it straight along its normal; **Edge cut-off** sets how far the surface may turn away before it stops. Older projects open in Project mode.
- **Height: On top or Flush** — On top stands the sticker on the surface, **Thickness** high. Flush sinks it in so its top is level with the surface (3MF only), **Flush depth** deep. Overlapping Flush stickers stack down: the highest in the stack stays flush and each one under it sinks below the ones above, so every visible top is level with the surface. Under More: **Chamfer** bevels the outline, and **Level top** (On top) builds the parts not over a lower sticker up on a riser so the top is level. Projects from before On top had separate Color and Raise modes; both open as On top (a Color sticker was a Raise without a chamfer, 0.1 mm off the surface).
- **Relief** — On top only. Makes a sticker's top follow the image's brightness instead of one flat height: white stands at the full **Thickness**, black at **Base (mm)**, **Invert** swaps them. **Brightness** reads the heights from the sticker's own image (the Edit image sliders and **Smoothing** shape them), and **Grayscale image** (**Choose map…**) reads them from a separate image stretched over the sticker, which turns, flips and crops with the sticker's image. The colors always come from the sticker's image. The top slopes smoothly between cells, and the 3MF and the viewer read the same heights. Colors are still matched for the full Thickness, so the thin parts look a little paler in the print than in the preview. Not for **Flush** stickers.
- **Color** — the posterized preview, **Mix colors**, **Smoothing** (before the match: a per-cell median, then edge-preserving bilateral passes in OKLab — flattens grain, keeps thin strokes), **Remove specks** (color islands under the set area join their neighbor, and 1–2 cell seams of an in-between color along edges (halos) take the nearer side; new stickers start at the print check's speck size), **Sticker color** for a one-color sticker (**Change color…** prints the whole sticker in a filament from your list, a TD-1 scan or the FilamentColors library; **Back to auto** undoes it), the **Colors** panel, and under More **Detail** (the printed color cell size). New stickers start at one line of the nozzle chosen under Printer, and stickers still at that size follow the nozzle when it changes.
- **Image** — **Edit image…**, **Flip H/V**, **Replace image**, and under More **Drop bg** (the light background around the image → transparent), **Drop all white** (every near-white pixel) and **Flatten**
- **Edit image** — the image large, with six tabs under it. **Crop** has a box to drag (corners, edges, or the whole box; arrow keys move it) and shapes (**Free**, **Original**, **Square**, **4:3**, **3:4**, **16:9**, **9:16**); cropping cuts the image itself and shrinks W and H by the same amount, so what is left keeps its size on the model. **Rotate left** / **Rotate right** turn the picture itself a quarter turn (W and H swap) and **Flip H** / **Flip V** mirror it; the crop box turns with it. **Presets** sets the sliders in one tap (**Mono**, **Noir**, **Vivid**, **Warm**, **Cool**, **Faded**) to fine-tune from there, and **Save preset** keeps the sliders as they are under your own name, in this browser and in settings backups. **Light** (Exposure, Brightness, Contrast), **Tone** (Highlights, Shadows, Black point, Fade) and **Color** (Saturation, Vibrance, Warmth, Tint), each a number with ▲ ▼ steppers and a slider that pops out when you click it, like **W** and **H**, are applied before Smoothing and the match, in the preview, the 3MF and the full-color GLB; they keep the image itself, so **Reset adjustments** in the Image section goes back. **Drop color** makes a color you click in the preview transparent, like **Drop bg** for a background that isn't white, with a **Tolerance** for the shades near it and **Around the click** or **Everywhere**. **Hold to compare** shows the image without the sliders, and **Done** applies everything as one undo step. A group's copies share one image, so a crop, turn, dropped color or slider applies to all of them.
- **Back up and restore settings** — **Back up all settings** (File menu) downloads every setting Spoolmark keeps in your browser as one file (`spoolmark-settings-<date>.json`): Preferences and the theme, your saved **Edit image** presets, the printer, slicer, filament setup, nozzle and layer settings, saved and custom printers, the loaded filaments and object filament, **My filaments**, and the panel layout and which first-visit notices you've seen. **Restore settings…** opens a backup on this browser or another one and lists what each part would change; untick the parts you want to keep as they are, then **Restore**. Your open model and stickers stay, Undo takes back the filament and printer changes, and a restored layout shows the next time Spoolmark opens. Projects aren't in a backup: **Save project** keeps those. The file format is documented in [docs/settings-backup.md](docs/settings-backup.md), with a JSON Schema.
- **Text stickers** — type words, pick color / bold and a font (built-in, any font installed on your computer, a font file you pick, or a Google Font loaded on request, unless **Allow Google Fonts** is off in **Preferences**), place like an image. The text and font are kept with the sticker: its **Text** section edits them and **Update text** redraws it (undoing flips, crop, Drop bg, Drop all white and Flatten). Font files aren't saved in the project; choose the file again to redraw after reopening.
- **Save / Open project** — a `.spoolmark` file (a zip: `project.json` plus the original model and sticker images) keeps stickers, filaments, slicer target and the model. Saving an unchanged project gives the same bytes every time (with the same version of Spoolmark), so you can publish a file's hash (SHA-256, say) for others to check their copy against. A project or 3MF model that would unpack to more than 1 GiB, or that holds two files of the same name, is refused. Older `.spoolmark.json` saves no longer open
- **Autosave** — the open project (model, stickers, filaments) is kept in the browser's IndexedDB as you work and reopens on the next visit; the Model panel shows **Saved in this browser**. Closing the tab only warns if the latest changes aren't saved yet. Nothing is saved while an example is open, so your own last session stays. Only one tab autosaves, so two tabs can't overwrite each other; a second tab says it is **Open in another tab**. Spoolmark asks the browser to keep the storage when space runs short (Firefox may ask you to allow it). It never leaves the browser; use **Save project** for a file you can move or share.
- **New project** — starts over with no model and no stickers, keeping filaments and printer setup; it asks first when there is work to lose. When autosave reopens the last session, a banner at the top of the view says what came back, with **Got it** and **Start fresh**.
- **Replace model** — opening another model removes the stickers on the current one (they can't be undone), so when there are any Spoolmark asks first. Cancel keeps the model and its stickers, and so does a new file that can't be read.
- **Hide** (H) — hide a sticker in the 3D view to see what's under it. Hidden stickers are still exported and still count in the stack.
- **Lock** (L) — clicks in the view pass through a locked sticker to whatever is below; it can't be moved, edited or deleted (Clear all keeps it) until unlocked.
- **Print check** — warns when a sticker has detail or gaps narrower than one nozzle line, color areas narrower than a line, color specks too small to print, and flush stickers sunk so deep that less than a line of the model is left behind them (they could cut through a thin part), and mixed colors on faces tilted more than 60° from flat: Orca and Bambu blend a mix by switching filaments layer by layer, which blends on a top face but shows as horizontal stripes on a wall; turning the part so the sticker faces up (**Auto orient** under Export, or in the slicer) fixes it (not checked for PrusaSlicer, which prints each mix as a solid slot). The panel marks the cells on a small map; the sticker list shows ⚠ and the export status names flagged stickers. Pick the nozzle (0.2 / 0.4 / 0.6 / 0.8 mm) under Printer.
- **Reset view** — identity rotation and scale
- Esc cancels placement
- **Theme** — Auto, Light or Dark, in the System panel at the bottom of the right column
- **Help** — the Help button at the top of the left column (or `?`) opens a help screen: getting started, the 3D view, stickers and each of their sections, filaments, printer, export, keyboard shortcuts and privacy. The **?** on a panel or section opens it at that topic.
- **Phones and tablets** — Spoolmark is made for desktop browsers. On a small screen or a touch-only device it warns once that it isn't optimized for phones and tablets and that some features may not work.

## Run

```bash
npm install
npm run dev
```

Spoolmark is a fully client-side single-page app with no backend or API server: model parsing, stickers, TD-1S reads and exports all run in the browser, so the built `dist/` folder can be hosted on any static host.

Production static build:

```bash
npm run build
npm run preview   # or serve the dist/ folder anywhere
```

TD-1 scanning is off until **Use a TD-1S scanner** is ticked in **Preferences…** (File menu) or **I have a TD-1S scanner** in the setup; until then the scan buttons are hidden. It requires **Chrome or Edge on desktop** (Web Serial over **USB**, not Bluetooth). Use a data-capable USB cable and close HueForge if it has the port open. Once a TD-1 is paired, **Scan with TD-1 (USB)** reuses it via `getPorts()` without the chooser; don't fight the chooser when it shows Paired with Connect disabled. Only ports that report the TD-1's USB ids, or the port you picked this session, are reused; other serial devices are never opened. A scan listens for the TD-1's CSV readings and sends the HueForge-style `connect` / `P` commands (as TigerTag Studio and filacalc do) only if the device stays silent for 3 s.
### Desktop app (prototype)

`desktop/` wraps the built app in Electron, with File, Edit, View and Help as the operating system's menus.

```bash
npm ci
cd desktop
npm ci
npm start      # build and open the app
npm run dist   # build an installer for this system, in desktop/release/
```

Installed, it opens `.spoolmark` projects on double-click and is offered under **Open with** for `.stl`, `.obj` and `.3mf` models, which leaves your slicer as their default. A file opened this way behaves like one dropped on the window.

The Linux build is an AppImage: make it executable and run it. Its file types are offered once the AppImage is added to the system's applications, for example by AppImageLauncher.

The installers are unsigned and don't update themselves. The **Desktop installers** workflow (`.github/workflows/desktop.yml`) builds the Mac, Windows and Linux ones and keeps them as downloads on the run for 14 days. Pushing a `v<version>` tag also adds them to that version's GitHub release.

### Run in a container (Docker or Apple's `container`)

Spoolmark has no backend, so the image only serves the built site. Nothing you open is uploaded, whether you use spoolmark.com or your own copy.

Paste this image address into Docker Desktop's search and pull box, or run it:

```bash
docker run --rm -p 8080:8080 ghcr.io/cyambo/spoolmark:latest
container run --rm -p 8080:8080 ghcr.io/cyambo/spoolmark:latest   # Apple's container tool, on a Mac
```

Then open <http://localhost:8080>. From a clone of the repo, `docker compose up --build` does the same. Images are published for `linux/amd64` and `linux/arm64` with each release tag (`.github/workflows/docker.yml`), and `:latest` is the newest release.

Open it at `localhost` or over HTTPS. Browsers only allow Web Serial (TD-1 and tag scanning) on a secure page, so those buttons won't work at `http://<some-ip>:8080`; put a TLS proxy in front to use them from another machine.

### Tests

```bash
npm test                 # license check + every src/**/*.test.ts, in parallel
npm test -- wrap stack   # only test files whose path contains "wrap" or "stack"
npm run test:e2e         # Playwright smoke tests in e2e/ against the dev server
npm run test:slicer      # slice exported 3MFs with PrusaSlicer (needs prusa-slicer on PATH)
npm run fixtures:models  # rewrite the procedural test models in testdata/fixtures/models
```

A unit test is any `*.test.ts` under `src/`: a plain script run with `tsx` that throws or exits non-zero on failure, picked up without being listed anywhere. The end-to-end tests drive the real app in Chromium (load Benchy, place a sticker, edit and undo, export 3MF and GLB, save and reopen the project); run `npx playwright install chromium` once first.

The slicer tests (`e2e/slicer.spec.ts`) export PrusaSlicer 3MFs for several cases (Wrap, Project, Flush, Chamfer, fine cells, merged stamps, and each test model), slice them with the PrusaSlicer command line, and check that every sticker color prints at least half of its part's volume, so a sticker the slicer would drop shows up as a failure. They are skipped when `prusa-slicer` is not installed (`sudo apt-get install prusa-slicer` on Ubuntu; set `PRUSA_SLICER` to use another binary).

The test models in `testdata/fixtures/models` (thin plate with holes, nail, gear, noisy scan-like sphere, open bowl, tiny cube, huge block, ribbed block) are generated by `src/lib/testModels.ts`, so there is nothing to license; `src/lib/testModels.test.ts` stickers each one from six sides with both mappings. CI runs the unit, end-to-end and slicer tests.

### Deploy (spoolmark.com)

Pushes to `main` build and publish via GitHub Actions (`.github/workflows/pages.yml`). `public/CNAME` pins the custom domain.

**One-time GitHub setup**

1. Repo → **Settings → Pages**.
2. Source: **GitHub Actions**.
3. Under **Custom domain**, confirm `spoolmark.com` (the CNAME file should already show it).
4. Enable **Enforce HTTPS** after DNS validates (can take a few minutes).

Private repos need GitHub Pro (or make the repo public) for Pages.

**Spaceship DNS** (replace the parking/launch records; keep Spaceship nameservers):

| Type | Host | Value |
| --- | --- | --- |
| A | `@` | `185.199.108.153` |
| A | `@` | `185.199.109.153` |
| A | `@` | `185.199.110.153` |
| A | `@` | `185.199.111.153` |
| AAAA | `@` | `2606:50c0:8000::153` |
| AAAA | `@` | `2606:50c0:8001::153` |
| AAAA | `@` | `2606:50c0:8002::153` |
| AAAA | `@` | `2606:50c0:8003::153` |
| CNAME | `www` | `cyambo.github.io` |

Remove any Spaceship parking / “launch” A or CNAME records that conflict. Propagation can take a few minutes to a few hours.

You do **not** need Spaceship Shared Hosting — this app is a static `dist/` site.

### Versions and releases

Spoolmark uses [Semantic Versioning](https://semver.org/). The version in `package.json` is the one source of truth; it is shown in the System panel at the bottom of the right column and included in bug reports.

While Spoolmark is an alpha it stays on `0.x`:

- **Minor** (`0.2.0`): new features, or anything that changes how existing projects or exports behave.
- **Patch** (`0.2.1`): fixes only.
- **`1.0.0`**: when the alpha label goes, and saved projects are no longer broken without a migration.

Every push to `main` still deploys. A build from the commit tagged `v<version>` shows the plain version (`0.2.0`); any other build adds its commit (`0.2.0+a1b2c3d`), so it can't be mistaken for the release.

The project file format has its own version, `FORMAT_VERSION` in `src/lib/projectFile.ts` (`"<major>.<minor>"`), never changed just because the app version changed. [docs/project-format.md](docs/project-format.md) is the format's specification and says when each part goes up.

**Cutting a release**

1. In `CHANGELOG.md`, rename `## [Unreleased]` to `## [0.2.0] — YYYY-MM-DD` and start a new empty `## [Unreleased]` above it.
2. `npm version minor` (or `patch`). This bumps `package.json` and `package-lock.json`, commits, and tags `v0.2.0`.
3. `git push --follow-tags`. The deploy then shows `0.2.0`.
4. Check that the **Publish container image** workflow succeeded for the tag. It publishes `ghcr.io/cyambo/spoolmark` (`:latest` and `:<version>`). After the first release, open the package under the repo's **Packages** and set its visibility to **Public**, or nobody can pull it. Then try `docker run --rm -p 8080:8080 ghcr.io/cyambo/spoolmark:latest`.
5. Optionally, make a GitHub Release from the tag with that changelog section as its notes.

## Notes

- Filament mixes are 2- and 3-component blends. Posterization matches **apparent** colors over the object filament using TD (`e^(-thickness/TD)` over the base), with thickness = the sticker's Thickness (On top) or flush depth (Flush); a flush sticker is matched over the object filament, since it sits in a pocket of the model, or over the Flush sticker sunk beneath it where they stack. Matching uses OKLab distance. A color the filaments can't reach (even its best match is more than about ΔE 6 away, fully from 10) keeps its hue: the match weighs hue error up and lightness error down, so a dark navy with only a light cyan loaded prints a lighter blue rather than the dark purple plain distance would pick. Near-gray colors, which have no hue to keep, and colors within reach match by plain distance, and a near-gray mix is never counted as the wrong hue. The mix choice, the cell match, the Choose colors preview and the thumbnails all use this one matcher (`matchDistancesLab` in `src/lib/color.ts`). Unscanned filaments get a TD estimated from their color, fitted to the FilamentColors TD readings (near-black ≈ 0.2 mm, mid gray ≈ 0.9 mm, vivid colors several mm; about half of estimates are within 2× of a real reading). Prefer a TD-1 reading when you have one.
- **Orca / Bambu 3MF:** shared bbs mix-slot keys (`filament_is_mixed`, ratios) and `Application` tagged `OrcaSlicer-*` / `BambuStudio-*`. Base mesh uses the object filament extruder.
- **Snapmaker Orca 3MF:** the same bbs package, but Snapmaker Orca (the slicer for the Snapmaker U1) ignores `filament_is_mixed` and would read every mix slot as one more physical filament. So its filament lists hold only the physical filaments, and the mixes go into `mixed_filament_definitions`, Snapmaker Orca's own list, which numbers them after the physical filaments (with 4 filaments the first mix is filament 5). Rows are written as Snapmaker Orca's color match writes them: two-filament mixes as a percentage, three-filament mixes as weights that alternate layer by layer. Snapmaker Orca's own automatic 50/50 pairs are written deleted, so only the export's mixes are listed. A two-filament mix prints its minority filament one layer at a time, so 62.5/37.5 prints as 2:1. `Application` is tagged `Snapmaker_Orca-*`: Snapmaker Orca doesn't read an `OrcaSlicer-*` file as a project. Printer presets are Orca's, and there is no Sub-layers setting.
- **PrusaSlicer 3MF (v1):** each pure/mix becomes a **solid** extruder slot (recipe RGB — no bbs sublayer blends). Writes `Application: PrusaSlicer-*`, `Metadata/Slic3r_PE_model.config` (per-object extruders), and `Metadata/Prusa_Slicer_full_spectrum.json` (slot colors). Open as a project; if prompted about multiple parts, load as separate objects for MMU/XL.
- Orca and Bambu Studio take about 16 slots in all (physical + mixes); Snapmaker Orca takes 64. Larger palettes still export, with a note.
- **Layer height limits mix ratios (Orca, Bambu, Snapmaker Orca).** A mix gives each filament a share of layers, so a shell only a few layers deep can't show fine ratios: a 0.4 mm shell on a flat top at 0.2 mm layers spans 2 layers (pure filaments and 50/50 only), while walls span many. Each cell's layer count comes from its slope against the print orientation's up direction, and it only matches mixes it can print; a sticker's mixes are chosen from its own cells with those counts. Set **Layer height** (and **Sub-layers**, for Orca's *Mixed color sublayer*) in the Printer panel to match the slicer (`src/lib/mixLayers.ts`). PrusaSlicer exports print mixes as solid slots, so no limit applies; there Layer height only feeds the color change estimate. Auto orient scores orientations on the unlimited match, since the limit depends on the orientation it is choosing.
- **Object-color areas:** cells matched to the object filament (straight on the model) add no color, only a step in the model's own color. Where they connect to the sticker's edge or a clear part of the image they are left out, so a white background drops away; where the picture encloses them (white foam, a highlight) they print in the object filament at full height, so the sticker's top has no pits.
- Default color-shell thickness is **0.4 mm** so thin stickers are less washed by the object filament in both matching and print.
- **Wrap mapping** (`src/lib/surfacePatch.ts`) lays the sticker on like vinyl. From the triangle you click it unfolds the surface outward ring by ring, relaxing each ring before the next goes on, so distances along the surface match the image's millimeters. On developable shapes (cylinders, cones, folded boxes) that is distortion-free. On others the sheet hardly stretches: where there is too much of it, it creases, and two sides that meet round a fold are joined and share out the difference. Only where they are too far apart for that, or the folds have more surface than the image, is it trimmed, with a seam. Each place on the sticker lies on one spot of the model. A wrap stops at open mesh edges and at the rim of a plate (no more than 3 mm through, for more than 3 mm every way; `partSides.ts`), also round a hole in it, but drapes over low ribs, lettering and moldings. Large flat triangles are split first (`localSurface.ts`), so how a model is triangulated doesn't matter. A model far finer than any sticker (CAD exports with slivers a few hundredths of a millimeter wide) is simplified by up to 0.01 mm for laying it out (`outerSurface.ts`), and every point is then put back on the model itself. Where the sticker goes all the way round a part to its own start, the far end is laid on top: those cells print one sticker thickness (plus the stack gap) higher, so the lap is a real layer in the export.
- **Project mapping** casts the image straight along the placement normal onto the surface joined to the spot you click, never onto another part behind it or below an overhang. It reaches as far up and down as the sticker's corners are from its center. **Edge cut-off** (`wrapDeg`) is the steepest face that gets color; a steeper one still joins what lies beyond it.
- **Models made of several bodies** that run into each other (a common way to build a model) are joined with Manifold when they load (`outerSurface.ts`), and stickers are laid on the joined surface, so one runs across from body to body without following either inside the other. The model you see and export isn't changed.
- **Preview and export share one projection field.** Both mappings give one point on the surface per grid corner of the sticker (cells of `cellMm`). The viewer shows the top of the printed shell; GLB / 3MF exports extrude shells from the same points. Transparent pixels are omitted; openings are not capped.
- **Placement** stands new stickers upright on the model's up axis (Z for STL, Y for OBJ) and keeps the image's aspect ratio. Moving a sticker keeps its spin relative to upright.
- **On top** (`raise` in the code and project files) embosses along those projected normals (no boolean cut), sinking 0.08 mm into whatever it sits on so the parts fuse, and exports one shell per mix region. Where a wrap laps over itself, each lap clears the one below by that overlap too, so a part never cuts into itself. Old `color` stickers open as `raise`.
- **Flush** sinks the sticker into the model, its top level with the surface, so the print keeps the model's shape and the color reads as painted on (in the code and project files this mode is still `inset`). Spoolmark does not cut the model: the 3MF lists the model first and the sunk sticker parts after it as ordinary parts, and PrusaSlicer, OrcaSlicer and Bambu Studio all let the later part carve where two parts overlap (Bambu's order-independent carving option lets the smaller part win, which is also the sticker). A negative volume is deliberately not used: slicers that re-sort volumes by type would put it after the sticker and cut the sticker away too. Flush stickers never lift over other stickers; where two overlap, the one later in the list wins. The full-color GLB export is not cut, so flush is for the 3MF.
- **Stacked stickers:** list order is bottom→top. Overlapping regions composite with TD + image alpha over whatever is underneath (lower sticker or object filament). Export uses an **offset stack** — upper shells are lifted by the thickness of covering lower layers so they print as real layers, not intersecting solids.
- **Scan a spool's tag** (`src/lib/tagScanner.ts`, `tagReader.ts`, `spoolTags.ts`): **Scan tag (USB)** talks to a PN532 NFC chip over Web Serial at 115200 baud, as the chip's serial (HSU) mode and the PN532 User Manual define it, so it works with "PN532 USB" boards and PN532 modules on a USB-serial adapter (CH340, CP2102). It reuses a paired port only when it is the one picked this session or the only one with the USB ids of the port picked last time, and never a TD-1; a port that doesn't answer as a PN532 is forgotten and the next scan asks. It reads NTAG21x tags and MIFARE Classic 1K tags. **OpenSpool** (an NDEF `application/json` record) gives the material (subtype first: "Silk PLA"), brand and color. **TigerTag / TigerTag+** (a binary record on pages 4–39) gives the material, finish, brand, color, TD and the maker's message, named from a snapshot of the TigerTag registry (`public/data/tigertag-ids.json`, CC0, `npm run data:tigertag`). **Bambu Lab** tags are MIFARE Classic, each sector locked with a key derived from the tag's UID (HKDF-SHA256, as the [Bambu Research Group](https://github.com/Bambu-Research-Group/RFID-Tag-Guide) documents); Spoolmark reads sectors 0–4 for the detailed type ("PLA Basic") and color. An **OpenPrintTag** record on an NTAG reads too, but Prusa's OpenPrintTag spools use ISO 15693 (NFC-V) tags, which a PN532 can't read: those come in through **Import…**. Only a tag's first color is kept (the dialog says when there are more), and the name is made from brand, material and the color or message, for you to change. Readers that aren't serial devices (ACR122U), PN5180 boards and the Proxmark3 aren't supported. Nothing is written to a tag.
- **3MF import** reads the mesh only (colors, materials and slicer settings are ignored). It follows the root model in `_rels/.rels`, components in other model files (Bambu Studio / OrcaSlicer projects), build and component transforms and the model unit. Every printable build item is merged into one model in build (plate) coordinates. Modifier, negative and support volumes are left out: Bambu / Orca mark them in `Metadata/model_settings.config`, PrusaSlicer in `Metadata/Slic3r_PE_model.config`. When the file had color painting (Bambu / Orca `paint_color`, PrusaSlicer `mmu_segmentation`), more than one 3MF color or material, a texture, or parts set to different filaments, the import message says it was not imported: the model loads, and exports, in one color. Like STL, 3MF is Z-up.
- **Print check** works on the projection cells the preview and export use. "Narrower than a line" means no nozzle-width square fits over that cell inside its region (morphological opening). With the default 0.4 mm cells and a 0.4 mm nozzle one cell is one line, so thin-detail warnings appear at finer detail settings or larger nozzles. At finer cells that test also marks the tips of sharp corners, so a marked patch that hangs off a part wide enough to print, covers less than a line width squared and is no longer than two lines isn't warned about (**Print preview** still rounds it off); specks (single-color islands under 2 × nozzle² in area) show at any cell size. The flush wall check casts a ray straight in from each cell's center to the model's far side and flags cells where that thickness minus the flush depth is under one line.
- **Model repair on load:** the uploaded mesh gets a light repair before anything else sees it: near-touching vertices are welded, collapsed and duplicate triangles dropped, faces that point the wrong way flipped (an inside-out model is turned right way out; intentional hollows are kept), and small simple holes closed. The status bar says what was fixed. Self-intersections and edges shared by three or more faces are left alone.
- Exports run each solid through [Manifold](https://github.com/elalish/manifold) (`manifold-3d`) so parts are oriented 2-manifold / watertight before download. Sticker parts must pass. In a 3MF, a model that still isn't watertight after the load-time repair is exported as-is with a warning, since Orca, Bambu Studio and PrusaSlicer repair meshes on import; GLB export does the same. A sticker part that fails is a Spoolmark bug, and the error says so instead of suggesting a model repair.

## License

Copyright (C) 2026 Cristiana Yambo

Files you export with Spoolmark (GLB, 3MF, project files) are yours: use them commercially or non-commercially, with no attribution required. The AGPL applies to Spoolmark's own source code, not to what you make with it. (Rights in the images and models you bring in stay with whoever owns them.)

Spoolmark is free software: you can redistribute it and/or modify it under the terms of the [GNU Affero General Public License](LICENSE) as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

Spoolmark is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU Affero General Public License for more details.

If you run a modified version of Spoolmark where other people use it over a network (for example on a public website), the AGPL requires you to offer those users the source code of your version. The app's sidebar links to the source; keep that link pointing at your modified code.

Pre-release builds made between 3 November and 11 December 2026 were MIT-licensed; copies from then keep their MIT terms. Every release from 0.1.0 on is AGPL-3.0-or-later.

Third-party libraries shipped in the browser build are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) (also published as `/THIRD_PARTY_NOTICES.md` with the static build). Regenerate and verify with:

```bash
npm run licenses
```

Filament library swatches come from [FilamentColors.xyz](https://filamentcolors.xyz) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) — attribution and snapshot notes live in [`public/data/README.md`](public/data/README.md) (separate from the generated npm notices file). Refresh the bundled snapshot with `npm run data:filamentcolors` (add `-- --dry-run` to preview).

The Printer list (`src/lib/printerCatalog.generated.ts`) is generated from the printer system presets that ship with [Orca Slicer](https://github.com/SoftFever/OrcaSlicer) and [Bambu Studio](https://github.com/bambulab/BambuStudio) (both AGPL-3.0): preset names, bed outlines and heights. Regenerate it with `npm run data:printers` (add `-- --dry-run` to preview); it needs git and access to github.com.
