# Changelog

All notable changes to Spoolmark are listed here. Numbers in brackets link to the pull request that made the change.

## [Unreleased]

- **Import…** in **My filaments** counts only the spools it saved. When My filaments is full (300 spools), the message now says so instead of reporting spools that were dropped.
- **Edit image** can turn, flip, start from a preset and drop a color. In **Crop**, **Rotate left**, **Rotate right**, **Flip H** and **Flip V** turn a sideways photo upright or mirror it (a quarter turn swaps W and H, so the picture keeps its size), and the crop box turns with it. **Presets** sets the sliders to a look in one tap (Mono, Noir, Vivid, Warm, Cool, Faded) to fine-tune from, and **Save preset** keeps your own slider settings under a name to use on other stickers; saved presets are part of **Back up all settings** (settings backup format 1.1). **Drop color** makes a color you click in the image transparent, with a **Tolerance**, around the click or everywhere: **Drop bg** for any background color. Turns, flips and dropped colors change the image, as cropping does, so project files are unchanged.
- **Edit image…** in the Image section opens the image large, with tabs for **Crop**, **Light** (Exposure, Brightness, Contrast), **Tone** (Highlights, Shadows, Black point, Fade) and **Color** (Saturation, Vibrance, Warmth, Tint). The Brightness, Contrast and Saturation sliders moved there from the sidebar, which now lists what is set, with **Reset adjustments**. Cropping cuts the image and shrinks the sticker's W and H to match, so what is left keeps its size on the model; **Done** applies the crop and the sliders as one undo step. Projects with the new sliders are format 1.1 ([docs/project-format.md](docs/project-format.md)); an older Spoolmark opens them without those sliders.
- Every label, message and help page uses US spelling: **Full color** in the View menu, **Mix colors**, **Download full-color GLB**, the text sticker's **Color**, "center", "gray" and the rest. The README, the docs and this changelog follow suit.
- The first visit downloads less: Help, the tour, the setup, Preferences, the example gallery and the 3MF and GLB exporters load when first needed (and in the background once the page is idle) instead of with the page, and React and three.js come in their own files, so after an update the browser keeps them cached and fetches only Spoolmark's own code again.
- **Back up all settings** and **Restore settings…** in the File menu. A backup is one file holding every setting Spoolmark keeps in your browser: Preferences and the theme, your printer, slicer, filament setup, nozzle and layer settings, saved and custom printers, the loaded filaments, **My filaments**, and the panel layout and notices already seen. Restore shows what each part of the backup would change and asks before replacing anything; untick a part to keep what you have. Use it to move to a new computer or browser, or to get your setup back after clearing the browser's data. The file is a documented format ([docs/settings-backup.md](docs/settings-backup.md), with a JSON Schema).
- **Scan tag (USB)** reads a spool's NFC tag with a PN532 reader plugged in over USB, in Chrome or Edge on a computer, and adds a filament from it: OpenSpool and TigerTag tags (material, brand, color, and TD where the tag has it) and Bambu Lab spool tags (type and color). It sits beside the TD-1 buttons in the Filaments panel, **Add filament…** and **Change color…**, and shows once **Use an NFC tag reader** is ticked in **Preferences…** (or **I have an NFC tag reader** in the setup). Check the name and details in the **Scanned filament** box, then **Add filament**; **Save to My filaments** is ticked so the spool is kept there too. In Safari, Firefox and on phones, read the tag with a phone app and use **Import…** in My filaments.
- **My filaments** exports to and imports from two kinds of file. **Export…** now writes a filament library file, a documented format ([docs/filament-library.md](docs/filament-library.md), with a JSON Schema) whose spools are the same entries a project file holds, so TD, material, brand and where a spool came from all come back on **Import…**. Files exported by earlier builds still import. **⤓** next to a saved spool exports it as an [OpenPrintTag](https://specs.openprinttag.org) file (`.bin`), the open NFC tag standard for filament spools: name, brand, material, color and TD in the standard's fields, and Spoolmark's other details in its vendor fields. **Import…** reads an OpenPrintTag file too, such as one read from a spool's tag, and adds that spool.
- Projects saved as `.spoolmark.json` by early versions no longer open. Save projects as `.spoolmark` files.
- The `.spoolmark` project file is now a documented format, version 1.0, that other tools can read and write: see [docs/project-format.md](docs/project-format.md). It stores where the top of each image points instead of a rotation, sizes as `widthMm` and `heightMm`, and has room for other tools' data. Project files saved by earlier builds, and the last session they autosaved, don't open.
- The project format has a JSON Schema, [docs/project-format.schema.json](docs/project-format.schema.json), and sample projects in [docs/project-format-samples/](docs/project-format-samples/), each with what it should open as, for checking another tool's reader and writer. Opening a project clamps each sticker setting to its slider's range, as the spec now lists them.
- **Use a TD-1S scanner** in **Preferences…**, and **I have a TD-1S scanner** on the setup's filaments step, show or hide **Scan with TD-1 (USB)** in the Filaments panel, **Add filament…** and **Change color…**. It is off until you turn it on, so people without the scanner aren't offered it: if you scan spools, tick it once in Preferences.
- A sticker's **W** and **H** sit on one line, as in drawing apps, with a padlock between them that locks the aspect. Each takes a typed size or steps by 1 mm with its ▲ ▼ buttons (hold to keep going) or the arrow keys (Shift for 10 mm). They replace the Width and Height sliders. The model's **W**, **D**, **H** and **Scale (%)** in the Model panel have the same ▲ ▼ steppers. Clicking any of these numbers pops out a slider below it; the model's sliders run from 10 % to 1000 % of the size in the file and apply when you let go.
- A first visit now has a short **Set up** between the welcome notice and the tour. It asks for your printer and slicer (picking the printer picks its maker's slicer), filament setup, nozzle and layer height, then your filaments and object filament, then whether to allow Google Fonts (the same switch as in **Preferences…**). It ends with **Take the tour**, **Open a model** or **Try an example**. Every step can be skipped, it uses the panels' own controls, and **Set up** in Help (or **Set up…** in the Help menu) opens it again. Anyone who has used Spoolmark before skips it.
- **Preferences…** in the File menu. Its first setting, **Allow Google Fonts**, turns off the Google Fonts option for text stickers, so Spoolmark never contacts Google (the one outside service it can reach). It is on unless you turn it off. Under **Slicers**, untick the ones you don't use to hide them in the Printer panel; picking a printer whose maker's slicer is hidden (a Bambu Lab printer with Bambu Studio hidden) asks whether to turn it on or use one of yours.
- **File**, **Edit**, **View** and **Help** menus float as pills at the top left of the 3D view. They hold the project, sticker, view and help commands with the shortcuts those already have; on a Mac, Redo shows as ⇧⌘Z. **Undo**, **Redo** and **Full color** moved into them (Edit and View), so their buttons over the view are gone; the sidebar keeps its buttons for now.
- The bed in the 3D view has a hole exactly the model's shape when you look from below, so you can see the model's bottom and place stickers on it. From above the bed is whole.
- In dark mode the bed in the 3D view is lighter, so it stands out from the background.
- Filaments that neither the model nor any sticker prints with are tagged **Not used** in the Filaments panel, with a count above the list, so you can free their slot in the AMS or MMU.
- Links to spoolmark.com shared in chat apps and social sites show a preview card: the Spoolmark logo and wordmark, with a one-line description.
- Drag the selected sticker in the 3D view to move it. A see-through copy shows where it will land, and the move undoes in one step. Before, the only way to move a sticker was **Move** (R) and then a click on the model.
- Parts of a sticker that match the object filament now print nothing only where they reach the sticker's edge or a clear part of the image. Enclosed ones (white foam, a highlight) print in the object filament at full height, so they no longer leave pits in the sticker's top.
- **Color changes** in the Export panel estimates how many filament changes the print needs and how long they take, counted layer by layer from the colors the 3MF gets. **Seconds per change** starts at a typical time for your filament setup and can be set. **Layer height** now shows for PrusaSlicer too, for the estimate.
- Colors your filaments can't reach keep their hue. A dark navy with only a light cyan loaded used to match a dark purple, so *The Great Wave* printed purple; it now prints blue. Colors the filaments can reach match exactly as before.
- Clicking a sticker in the 3D view selects it in the Stickers panel again. Stickers placed in Sticker mode had stayed unclickable until the page was reloaded.
- Six new test prints put real pictures on a plaque, a cylinder and a dome: *The Harbor*, a painting by Josef Presser, and *The Great Wave*, a woodblock print by Hokusai, both public domain from the Met's Open Access collection and matched to White, Cyan, Magenta, Yellow and Black.
- The **Show bed in the 3D view** checkbox is gone: with a printer picked, the bed is always drawn.
- **Saved printers** keep only the slicer, printer, filament setup and nozzle. Loading one no longer replaces your filaments: keep spools in **My filaments**. Filaments in printers saved before are dropped from them.
- Opening a project, or removing filaments when there are more than the printer holds, first asks to save the filaments that would go and aren't in **My filaments** yet.
- Picking a printer in the Printer panel switches to its maker's slicer: Bambu Studio for Bambu Lab, PrusaSlicer for Prusa, Snapmaker Orca for Snapmaker, and Orca for every other maker. The Printer menu now lists every printer whichever slicer is picked, and changing slicer keeps the printer when the new slicer has a preset for it.
- The Printer menu in the Printer panel takes typing: type a maker or model to narrow the several hundred printers to the ones that match.
- The bed in the 3D view has a tab on its front edge, towards the right like a real build plate's, showing the maker, model and nozzle size, e.g. "Bambu Lab X1 Carbon 0.4mm".
- **Discussions** link at the bottom of the System panel and in the Help menu, for questions, prints to show and ideas. Bugs still go through **Report a bug**.
- **Buy me a coffee** link at the bottom of the System panel, to support Spoolmark.
- The tagline under the Spoolmark wordmark is gone.
- **Snapmaker Orca** 3MF target in the Printer panel, for the Snapmaker U1. Mixes now print as mixes there: they are written as Snapmaker Orca's own mixed filaments. The Orca export had listed each mix as one more filament to give a toolhead.

## [0.1.0] — 2026-12-16 — first public release

Spoolmark is an alpha. It puts image and text stickers on 3D models and exports them as real geometry, with colors matched to the filaments you actually have. Everything runs in your browser.

### Models

- Open **STL**, **OBJ** and **3MF** models ([#1], [#60]). A warning appears when a 3MF import drops painting or colors ([#61]).
- Models are repaired on load: tiny cracks are closed, flipped faces are turned round, and small holes are filled. A model that still isn't watertight exports anyway and the slicer repairs it ([#53]).
- Opening another model asks first when there are stickers on the current one ([#58]).
- **Size (mm)** and **Scale (%)** resize the model in the Model panel. Stickers move and resize with it; the nozzle, Detail and heights stay real millimeters. The scale is saved with the project.
- With a printer picked, the 3D view draws its bed to scale under the model and its build volume as a wireframe box, orange when the model doesn't fit (**Show bed in the 3D view**).
- **Examples…** gallery: real prints made with Spoolmark. **Open in 3D** loads one and pins photos of the print beside the 3D view to compare with the preview; your own filaments come back when you close it. Examples live in `public/examples/` (see its README).

### Stickers

- Image stickers from **PNG**, **JPEG**, **WebP** and **SVG**. SVGs are rasterized at high resolution ([#51]).
- **Text stickers** with a font picker: built-in fonts, fonts installed on your computer, a font file, or a Google Font loaded on request ([#75]).
- **Surface: Wrap or Project.** **Wrap** lays a sticker on like vinyl: round cylinders and right to the rim of thin parts, without folding onto the back. **Project** casts it straight on. **Don't wrap to back** trims it where the surface turns away ([#5], [#11], [#63], [#76], [#85]).
- **Height: On top or Flush.** **On top** stands the sticker on the surface. **Flush** sinks it in so its top is level with the surface, and overlapping Flush stickers stack down ([#52], [#81], [#94]).
- **Chamfer** bevels sticker edges ([#57], [#74]). **Level top** builds an On top sticker up on a riser, so its top stays level over lower stickers ([#90]).
- **Sticker mode:** after adding a sticker, every click stamps another copy that inherits the last one's settings. Stamps don't wrap to the back by default. After a run of stamps, the viewer banner offers **Merge into one** or **Keep separate** ([#64], [#65], [#72], [#73]).
- **Group with copies…** groups stickers that were kept separate (stamps or duplicates of the same image) after the fact, as if they had been merged when stamped. The selected sticker's settings win.
- **Place** controls: move, duplicate, delete, width and height with an aspect lock, and rotate in 15° steps. Alt/⌘/Ctrl+scroll resizes while placing or moving ([#13], [#43], [#71]).
- **Hide** (H) and **Lock** (L) stickers ([#60]).
- **Brightness**, **Contrast** and **Saturation** in the Image section change how an image's colors read before the match, in the preview and every export, without changing the image.
- **Image** options: **Flip H/V**, **Replace image**, **Drop bg**, **Drop all white** and **Flatten** ([#43], [#79]). **Drop bg** clears only the light background around the image, so white inside the artwork stays; **Drop all white** clears every near-white pixel.
- **Undo / redo** for sticker changes, filaments, the object filament and the printer setup (slicer, printer, nozzle, layer height, print orientation) ([#43], [#58]).
- Transparent images stack: stickers can overlap, with show-through worked out from each filament's TD ([#7], [#27]).
- A solid sticker preview, with a hover ghost that matches what gets placed ([#68], [#70], [#77]).

### Color and filaments

- Stickers are posterized to mixes of your loaded filaments, matched using each filament's TD (transmission distance) over the object filament underneath ([#2], [#3], [#26], [#47]).
- The **Mix colors** slider goes from pure filaments up to 32 blends.
- **TD-1S** support over Web Serial. An **Imported filament** dialog appears after each scan ([#4], [#12], [#14], [#42], [#48], [#69]).
- Filaments without a TD get one estimated from their color and material, fitted to the library's TD readings: dark and gray filaments read as far more opaque than before, vivid colors as more translucent, PETG about 1.4× as translucent as PLA and ABS about 0.77×.
- **Browse FilamentColors…**: a bundled library of measured filament colors you can browse by brand and material or search, with approximate TD where it is listed. It is licensed CC BY 4.0 ([#30], [#54], [#55], [#95]).
- The **Colors** panel lists the colors the match chose. Pin any of them to another color or force a single filament ([#60]).
- **Sticker color** / **Change color…** prints a one-color sticker in any filament, a TD-1 scan or a library color ([#89]).
- **Choose colors** has **Add filament…**: add a filament by hand, with a TD-1 scan or from the FilamentColors library without leaving the dialog, and the previews redo with it ([#117]).
- Color **Detail** follows the chosen nozzle.
- Previews are faster: posterize results are shared between views and recompute only once the sliders settle ([#59]).

### Printer and export

- **Layer height** and **Sub-layers** in the Printer panel (Orca and Bambu): colors are matched only to mixes the sticker's layers can print at each spot. A thin sticker on a flat top gets coarse mixes; walls and thicker stickers get fine ones. Saved with the project.
- **3MF export** for **Orca Slicer**, **Bambu Studio** and **PrusaSlicer**, each in the format it expects. Orca and Bambu get mixed-filament slots; Prusa gets solid extruder slots ([#3], [#6], [#28]).
- Printer profiles: the 3MF opens with your printer's preset and nozzle selected and the model centered on its bed ([#84]). The printer list is generated from the Orca and Bambu Studio presets: 452 printers from 69 brands ([#98]).
- **Filament setup:** pick AMS, AMS lite, MMU3, CFS or Prusa XL toolheads. The filament count is capped to what the setup holds, and a dialog asks which filaments to keep when there are too many ([#101]).
- **Saved printers:** save the slicer, printer, nozzle and filaments under a name, and load them back later ([#92]).
- Filaments have a **Material** and **Brand**, filled in from FilamentColors or typed. The Orca and Bambu Studio 3MF writes them as each slot's filament type and vendor, with a matching generic preset, instead of Generic PLA for everything. Each slot's TD is written as `filament_transmission_distance`, a setting proposed for OrcaSlicer that slicers don't read yet.
- **Print check** flags detail, gaps and color specks narrower than one nozzle line, and Flush stickers sunk too deep for a thin part ([#60], [#82]).
- **Download full-color GLB** writes a textured GLB in glTF units and orientation, for full-color printers, print services and renders ([#1], [#59], [#87]).
- Sticker geometry is checked with Manifold, so stickers export watertight ([#10]).
- **Save / Open project** as a `.spoolmark` file: a zip holding `project.json`, the original model and the sticker images, about a third the size of the old `.spoolmark.json` (which still opens).
- **Autosave:** the open project is kept in the browser as you work and reopens on the next visit. The Model panel shows whether it is saved, and closing the tab warns only while changes aren't saved yet.
- **New project** starts over with no model and no stickers, keeping filaments and printer setup. A welcome-back banner says what autosave reopened, with **Start fresh**.
- While the filaments are still the starter White, Black and Red, a note in the Filaments and Stickers panels asks you to set them up before adding stickers; **Set up filaments** jumps to the panel.
- **Test prints** in `test-prints/`: ready-to-open projects for checking a printer and its filaments (color swatches, detail and thickness ladders, Flush and chamfer depths, a wrapped cylinder, walls against tops, overlapping stickers, Benchy, text legibility, Project against Wrap on a dome, Level top, Smoothing and Remove specks, a part printed on its side).

### Interface

- The sidebar is split into resizable left and right columns ([#66]).
- Every sidebar panel collapses: click its heading. Which panels are open is remembered on this browser.
- The filament list is tidier and shows four filaments at once, each on whole rows when scrolled.
- A **view cube** for turning the model and snapping to faces, edges and corners. Models open in the top view, and **Reset view** returns to it ([#62], [#67]).
- Blender-style navigation with a collapsible controls legend ([#97]).
- **Help** screen (Help button or `?`), with a **?** on every panel and section ([#83]).
- A skippable first-visit tour, which you can replay from Help ([#99]).
- Dark mode: **Auto**, **Light** or **Dark** ([#88]).
- **Report a bug** opens a prefilled GitHub issue ([#78]). The app version is shown next to it and included in the report.
- First-visit notices: an alpha-software notice, and a warning on phones and tablets ([#86], [#96]).

### Privacy and licensing

- No uploads, no account and no third-party calls: fonts and filament data are bundled. The only exception is a Google Font you choose to load ([#50], [#55]).
- Licensed under **AGPL-3.0-or-later** ([#49]). Third-party licenses are followed in the browser build ([#29]). Anything you make with Spoolmark is yours to use.
- Hosted at [spoolmark.com](https://spoolmark.com) on GitHub Pages ([#23]).
- The welcome notice, footer, help screen and README say that Spoolmark is free and open source and was built with AI (Claude).

### Changed during development

These only matter if you used a pre-release build:

- **Standard mode was removed**. Its full-color output is now **Download full-color GLB**. Projects saved in Standard mode still open, with their stickers matched to filaments ([#87]).
- The **Inset** mode was renamed **Flush** ([#81]).
- **Pick USB port…** was removed: **Scan with TD-1 (USB)** asks for the port when there is none, when the remembered one won't open, or (on the next scan) when it sent nothing.
- The **Printer filament count** slider was removed: the Printer panel's **Filament setup** says how many filaments the printer holds, and filaments are added and removed in the Filaments panel.
- The **Color** and **Raise** modes were merged into **On top**. Older projects open as On top.
- The license changed from MIT to AGPL-3.0-or-later ([#8], [#49]).
- The FilamentColors live API was replaced by a bundled snapshot. TD is backfilled in older projects ([#55]).

[#1]: https://github.com/cyambo/spoolmark/pull/1
[#2]: https://github.com/cyambo/spoolmark/pull/2
[#3]: https://github.com/cyambo/spoolmark/pull/3
[#4]: https://github.com/cyambo/spoolmark/pull/4
[#5]: https://github.com/cyambo/spoolmark/pull/5
[#6]: https://github.com/cyambo/spoolmark/pull/6
[#7]: https://github.com/cyambo/spoolmark/pull/7
[#8]: https://github.com/cyambo/spoolmark/pull/8
[#10]: https://github.com/cyambo/spoolmark/pull/10
[#11]: https://github.com/cyambo/spoolmark/pull/11
[#12]: https://github.com/cyambo/spoolmark/pull/12
[#13]: https://github.com/cyambo/spoolmark/pull/13
[#14]: https://github.com/cyambo/spoolmark/pull/14
[#23]: https://github.com/cyambo/spoolmark/pull/23
[#26]: https://github.com/cyambo/spoolmark/pull/26
[#27]: https://github.com/cyambo/spoolmark/pull/27
[#28]: https://github.com/cyambo/spoolmark/pull/28
[#29]: https://github.com/cyambo/spoolmark/pull/29
[#30]: https://github.com/cyambo/spoolmark/pull/30
[#42]: https://github.com/cyambo/spoolmark/pull/42
[#43]: https://github.com/cyambo/spoolmark/pull/43
[#47]: https://github.com/cyambo/spoolmark/pull/47
[#48]: https://github.com/cyambo/spoolmark/pull/48
[#49]: https://github.com/cyambo/spoolmark/pull/49
[#50]: https://github.com/cyambo/spoolmark/pull/50
[#51]: https://github.com/cyambo/spoolmark/pull/51
[#52]: https://github.com/cyambo/spoolmark/pull/52
[#53]: https://github.com/cyambo/spoolmark/pull/53
[#54]: https://github.com/cyambo/spoolmark/pull/54
[#55]: https://github.com/cyambo/spoolmark/pull/55
[#57]: https://github.com/cyambo/spoolmark/pull/57
[#58]: https://github.com/cyambo/spoolmark/pull/58
[#59]: https://github.com/cyambo/spoolmark/pull/59
[#60]: https://github.com/cyambo/spoolmark/pull/60
[#61]: https://github.com/cyambo/spoolmark/pull/61
[#62]: https://github.com/cyambo/spoolmark/pull/62
[#63]: https://github.com/cyambo/spoolmark/pull/63
[#64]: https://github.com/cyambo/spoolmark/pull/64
[#65]: https://github.com/cyambo/spoolmark/pull/65
[#66]: https://github.com/cyambo/spoolmark/pull/66
[#67]: https://github.com/cyambo/spoolmark/pull/67
[#68]: https://github.com/cyambo/spoolmark/pull/68
[#69]: https://github.com/cyambo/spoolmark/pull/69
[#70]: https://github.com/cyambo/spoolmark/pull/70
[#71]: https://github.com/cyambo/spoolmark/pull/71
[#72]: https://github.com/cyambo/spoolmark/pull/72
[#73]: https://github.com/cyambo/spoolmark/pull/73
[#74]: https://github.com/cyambo/spoolmark/pull/74
[#75]: https://github.com/cyambo/spoolmark/pull/75
[#76]: https://github.com/cyambo/spoolmark/pull/76
[#77]: https://github.com/cyambo/spoolmark/pull/77
[#78]: https://github.com/cyambo/spoolmark/pull/78
[#79]: https://github.com/cyambo/spoolmark/pull/79
[#81]: https://github.com/cyambo/spoolmark/pull/81
[#82]: https://github.com/cyambo/spoolmark/pull/82
[#83]: https://github.com/cyambo/spoolmark/pull/83
[#84]: https://github.com/cyambo/spoolmark/pull/84
[#85]: https://github.com/cyambo/spoolmark/pull/85
[#86]: https://github.com/cyambo/spoolmark/pull/86
[#87]: https://github.com/cyambo/spoolmark/pull/87
[#88]: https://github.com/cyambo/spoolmark/pull/88
[#89]: https://github.com/cyambo/spoolmark/pull/89
[#90]: https://github.com/cyambo/spoolmark/pull/90
[#92]: https://github.com/cyambo/spoolmark/pull/92
[#94]: https://github.com/cyambo/spoolmark/pull/94
[#95]: https://github.com/cyambo/spoolmark/pull/95
[#96]: https://github.com/cyambo/spoolmark/pull/96
[#97]: https://github.com/cyambo/spoolmark/pull/97
[#98]: https://github.com/cyambo/spoolmark/pull/98
[#99]: https://github.com/cyambo/spoolmark/pull/99
[#101]: https://github.com/cyambo/spoolmark/pull/101
[#117]: https://github.com/cyambo/spoolmark/pull/117
