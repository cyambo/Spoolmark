# Changelog

All notable changes to Spoolmark are listed here. Numbers in brackets link to the pull request that made the change.

## [Unreleased]

### Changed

- Models open at an angle, zoomed to fit, on a plate even with no printer picked.
- New stickers start larger: 40% of the model's longest side, up to 30 mm.
- The sticker bar's rotation reads 0 when the art is upright, also on walls.

### Added

- The Printer panel, the export window, the help and the README say which slicer versions the 3MF needs. [#312]
- A blank image is turned away with a message instead of placing an invisible sticker, and dropping a color or cropping can't empty a sticker. [#312]
- **Paint model** can cover the whole model in stripes, checks, dots or camo.
- Each color of a sticker can stand at its own **Height**, or be set to **Skip** so the model shows there.
- The color change time estimate and **Seconds per change** are back, in the Export window and under the sticker list.
- **Layer preview** and **Measure** in the View menu, and the color change count under the sticker list.
- GLB and PLY models open (as STL), and the Export window downloads STL or OBJ parts, one solid per color.
- Choose colors marks a **Suggested** setting, and the print check says how much of the sticker its issues touch.
- Your first image asks **What's loaded in your printer?** before showing colors, until your filaments are set up. Settings backups are now format 3.2.
- Colors your filaments can't reach come with a suggested filament, from **My filaments** or the FilamentColors library, and an **Add** button.
- **Wrap** holds the image together much better on bumpy surfaces, where it used to break into streaks. [#308]
- Stickers stay whole on crumpled models such as a brain: **Wrap** flattens the surface under them, **Project** follows grooves down, and a sticker faces the way the surface around the click does.
- SVGs with no stated size are no longer cut off, SVG code copied from a web page opens, and very long text draws. [#308]
- Changing a text sticker keeps the size of its letters, also when you add a line. [#308]
- While placing, you see the sticker the click will make: your **Choose colors** settings, and no letters missing from wide text. [#308]
- The 3D view shows filament colors without darkening them or tinting the selected sticker, and stickers on top of others at the height they print. [#308]
- Projects with more than 24 stickers no longer slow down with every edit. [#308]
- A second tab shows an **Autosave is off in this tab** banner with **Save project**.
- A privacy policy, opened by **Privacy policy** in the **Help** menu. [#309]
- **Scan tag (USB)** works with a Flipper Zero, including Prusa's OpenPrintTag spools, and **Import…** opens the Flipper's `.nfc` files.
- **Fill** shows the model's edges (**Wireframe**), and double-clicking an edge picks its loop: move to either side of it and click to fill that side. Project files are now format 1.6. [#303]
- **View › Wireframe** (W) shows the model as its edges. [#303]
- Select several stickers with Shift or ⌘/Ctrl click, or all with ⌘/Ctrl+A. Edits, handles, moves, hiding, locking, duplicating and deleting apply to all of them. [#301]
- A project keeps your view of the model (turn, position and zoom) and opens that way. The mug demo opens facing its stickers. [#304]
- **Choose colors** marks a setting **Shapes lost** when different colors of the image would print as one, and picks one that keeps them. [#304]
- On laptop screens the selected sticker's bar takes two lines instead of three, and steps aside while **Color** or **Settings** is open. [#304]
- Mix names and the message beside them are no longer cut off in the **Color** panel. [#304]
- **Group** any stickers, whatever their images, and change one member on its own from the list under the group's row. This replaces **Group with copies**; **Select copies** picks stickers that share an image. Members of a group now keep their own settings. [#301]
- **Align** the selected stickers (left, center, right, top, middle, bottom) or space them evenly. [#301]
- The selected sticker is outlined on the model, with corner handles to resize it and a knob to rotate it (Shift: 15° steps). The outline follows the surface. [#300]
- **Add QR code…** makes a QR code sticker, with a print check warning when its squares are too small to print. [#302]
- **Add pattern…** makes repeating patterns and textures from built-in designs or your own image. [#302]
- **Paint model…** colors the model itself with your filaments, by brush or by **Fill** up to sharp edges. The 3MF carries it as the slicer's own color painting. [#302]
- **Paint area** limits a sticker to where you brush or fill on the model. [#302]
- Text stickers have **Align**, **Letter spacing** and **Outline**. Project files are now format 1.5. [#302]
- **Add icon…** in the **Stickers** menu (`N`) and under the sticker list: 1,500 filled Phosphor icons, placed like an image and recolored under **Color**. [#297]
- The arrow tab on either sidebar's edge hides it, as do **Left sidebar** (1) and **Right sidebar** (2) in the **View** menu. The choice is remembered and is part of a settings backup (now format 3.1). [#296]
- **About Spoolmark…** in the **Help** menu shows the version and license, with a **Buy me a coffee** link. [#291]
- **Show logs…** in the **Help** menu lists every status message since you opened Spoolmark, and replaces **System…**. [#293]
- **View › Standard** (F) shows which view is on when neither Full color nor Print preview is, and goes back to it. [#286]
- Buttons for **Reset view** and the three view modes at the bottom of the 3D view, left of **Controls**. Pointing at the view modes explains each one. [#286]
- A **Report a bug** button at the top right of the 3D view (or `B`) downloads a zip with a screenshot and, if you like, your project, to attach to the GitHub issue it opens. [#283]
- ⌘/Ctrl+← and → turn the selected sticker 1°, or 5° with Shift, also while you **Move** it. [#278]
- **File name** in the **Export…** window names the downloaded 3MF or GLB. [#276]
- The **Export…** window closes once the file downloads, and a note over the 3D view shows the result and any warnings. [#276]
- **Rotation (°)** in the Model panel turns the model on the bed. Project files are now format 1.4. [#271]
- **Save project** asks for a name the first time and reuses it after that; **Save project as…** in the **File** menu (⌘/Ctrl+Shift+S) saves under another. [#270]
- **Auto align** in the sticker bar turns off re-aligning a sticker when you move it. [#268]
- Double-click a sticker in the 3D view to **Move** it: click the model where it should go. [#266]
- The arrow keys nudge the sticker while you **Move** it. [#269]
- **X**, **Y** and **Z** in the selected sticker's bar show its position, step it with ▲ ▼ or the arrow keys, and take typed numbers. [#269] [#275]
- The **W** and **H** boxes in that bar are wider, so three-digit sizes aren't cut off. [#269]
- **Open recent** in the **File** menu reopens one of the last 10 projects you opened or saved (⌘/Ctrl+Shift+L for the newest). The browser keeps a copy of each. [#261]
- On flat tops, mixed colors are predicted from the layers your slicer prints: the top one, with what shows through it by TD, instead of an even blend. [#267]
- **Slicer for this export** in the **Export…** window downloads a 3MF for another slicer without changing the project.
- **Project fonts**: save font files in the project and pick them for text stickers after reopening it. Project files are now format 1.3. [#263]
- The Google Fonts box searches every family, not only a few popular ones, and accepts a name typed in any case. [#263]

### Fixed

- Deleting a sticker with its **Color** or **Settings** view open no longer raises an error behind the scenes. [#308]
- Large **Wrap** stickers that go round a part are placed several times faster. [#308]
- A project file with two stickers of one id opens with both editable on their own. [#308]
- The desktop app no longer downloads spelling dictionaries from Google when it opens on Windows and Linux. Text fields there are no longer spellchecked. [#309]
- A model file that can't be read no longer replaces the open model, or the session autosave keeps. [#296]
- Model errors, mesh repair notes, what a 3MF import left out, and failed settings restores now show over the 3D view, not only in **Show logs…**.
- A mix's percentages always add up to 100.
- "Open a model first" goes away once a model is open.
- A message over the 3D view no longer stretches across it, blocking clicks, while a sticker is selected.

### Changed

- Every button is now a pill, with text the same size. [#298]
- The 3D view redraws only when something changes, so an idle window no longer keeps the processor busy. [#289]
- The **View** menu is now right after **Edit**, before **Stickers**.
- New stickers are **Flush** instead of **On top**. Saved projects keep each sticker's setting. [#280]
- Text stickers can be printed in a filament you pick in the text form. With **Match color** instead, **Prints as** shows what the color you chose comes out as. [#279]
- While you drag or **Move** a sticker, it's hidden from its old spot and only the see-through copy shows where it will go. [#274]
- The arrow keys nudge a sticker 0.1 mm, or 0.5 mm with Shift, instead of 1 mm and 10 mm. [#272]
- Auto align only stands stickers upright on walls (within 45° of vertical). On tops and slopes they no longer turn to point uphill, so they don't spin as you move them over a rounded top. [#268]
- A sticker's **Color** and **Settings** open in a compact panel under the 3D view instead of covering it, so changes show on the model as you make them. The panel uses its width: a text sticker's form sits beside its preview, in two columns when there is room, and **Print check** gets its own column in a wide **Color** panel, so there is much less to scroll. [#265] [#273]
- The **Add text sticker** window's **Place text** button is now **Add**, beside **Cancel**. [#263]
- The selected sticker's **Move**, **Duplicate**, **Hide**, **Lock**, **Deselect** and **Delete** commands moved from the **Edit** menu to the **Stickers** menu.
- **Move up** and **Move down** are now **Raise** and **Lower**.
- Sticker previews show the whole image instead of cropping wide and tall ones to a square, and the ones in the list are larger, spanning both lines of the row. Point at one to see the sticker's own image or text, bigger.
- The selected sticker's bar shows its preview, with its name on a tab below; its rotate slider is wider, and vertical bars separate its sections. In a narrower window rotation goes on a second row.
- The sticker list takes the whole right column, and its panel no longer collapses. The **Add sticker image** and **Add text sticker** buttons and the notes above the list are gone: add stickers with **Add image…** and **Add text…**, now buttons at the bottom of the column as well as in the **Stickers** menu (or drop or paste an image).
- The sticker list shows the top of the print stack first, and **▲** moves a sticker up in both.
- The sticker row's **Edit** button is **Settings**.
- The sticker row's **▲ ▼** stack buttons are at its right, one above the other.
- Sticker rows are two lines, like filament rows, with icons for **Hide**, **Lock**, **Color**, **Settings** and **Delete**. [#255]
- The X, Y and Z axes are now on the view cube; the separate axes at the top right are gone. [#253]
- Filament rows are two lines, so more fit, and names get the full width. The object filament is picked from the **Object filament** menu, not by clicking a row's swatch.
- **My filaments…** opens the table (**Manage My filaments…** and the small window are gone); **Import filaments…** and **Export filaments** go straight to the file, and **Export for HueForge** is in the menu. **Suggest My Filaments…** is now **Suggest filaments…**.
- **Group…** and its window are gone: group and ungroup under the sticker list, or with **Group with copies** and **Ungroup** in the **Stickers** menu.
- Each row of the **Printer** panel opens just that setting, with a new **Filament setup** row.
- Saved printers keep the layer height and Sub-layers. Settings backups are now format 2.1, and older ones still restore.
- The print check is one line with the number of issues until you open it, and isn't shown twice beside the Color and Settings views.
- **Report a bug** is in the **Help** menu. **Reset Spoolmark…** is only in the **File** menu.
- Windows end with **Done** and **Cancel**, or **Close** when there is nothing to undo; **Preferences…** gained **Cancel**.
- Phones, tablets and low-resolution screens (under 1280 × 600) aren't supported, and get a warning.
- Shorter notes in the Filaments and Stickers panels, the printer settings and Browse FilamentColors.
- Pointing at a menu’s name no longer shows its key in a tooltip, which covered the open menu. The keys are listed in **Help** under **Shortcuts**.
- The print check shows one line for each problem; open a line for the explanation. [#245]
- The menus are tighter, so they fit one row in a 1280-pixel-wide window. [#245] [#247]
- **Hide in view** and **Lock sticker** under the sticker list are gone: use **Hide** and **Lock** on the sticker's row. [#245]
- Only the **Filaments** panel asks you to set up your filaments; the second note in the **Stickers** panel is gone. [#245]
- The tour covers the current layout in shorter steps, with new ones for the menus, adjusting a sticker, and exporting and saving.
- The Filaments, Printer and **Group stickers** windows and the sticker **Color** and **Edit** views have a **Cancel** button that undoes what you changed there. **Export…** has one that closes it.
- A selected sticker's **Move**, **Duplicate**, **W** / **H** and rotation are in a bar under the menus. [#241] [#242]
- **Delete** is on each sticker row; the **Delete sticker**, **Delete all** and **Clear all stickers** buttons are gone (**Clear all** is in the **Stickers** menu). [#241]
- Sticker rows have **▲ ▼**, **Hide**, **Lock**, **Color** and **Edit**. Color settings, and Name, Surface, Height and Image, moved from under the list into the **Color** and **Edit** views, which take the main area. [#239] [#240]
- The filament list grows with your filaments down to the bottom of the left column, then scrolls. It always shows at least four. [#238]
- The **Export** panel is gone: export with **Export…** in the **File** menu. Print orientation moved to the Model panel, under the scale, as **Orientation**: **Default**, **Auto** and **Lay Face On Bed**. **Sticker up** and **Show on bed** are gone. [#235]
- The **Printer** panel shows the current printer, slicer, nozzle and layer height; clicking one opens all the printer settings in a window. [#232]

### Added

- **Color…**, **Sticker settings…**, **Move up**, **Move down**, **Group with copies**, **Ungroup** and **Deselect sticker** commands, and **Filament setup…** and **Printer settings…** in the **Printer** menu, with keys. **Esc** or a click on empty space deselects.
- Keys for the menus (Alt, or ⌥ on a Mac, and the menu's letter) and for their main commands, such as ⌘/Ctrl+S to **Save project** and ⌘/Ctrl+E for **Export…**. Each is shown beside its command, written for your platform.
- A **Stickers** menu: **Add image…**, **Add text…**, **Group…** (a window to group and ungroup stickers that share an image) and **Clear all**. [#239]
- **Export…** in the File menu opens the color change estimate and downloads in a window. [#233]
- A **Printer** menu: saved printers, **Save current…**, **Select printer model…**, **Create custom printer…**, **Nozzle size**, **Slicer** and **Layer height…**. [#232]
- **Manage My filaments…** opens your saved spools as a table over the 3D view, with sorting, filters, editing in place and actions on several at once. It asks before a change reaches a spool in the open project.
- **Import…** in My filaments reads HueForge filament libraries and Spoolman exports, and **Export for HueForge…** writes one.
- **Scan with TD-1 (USB)** and **Scan tag (USB)** are always offered in **Add filament…** (grayed out where the browser can't reach USB devices): the two switches for them in **Preferences…** and the setup are gone. Settings backups are now format 2.0, and older ones still restore.
- A **Filaments** menu: **Add filament…**, **My filaments…**, **Manage My filaments…**, **Suggest My Filaments…**, **Browse FilamentColors…**, **Import filaments…** and **Export filaments…**, each in its own window.
- **Suggest My Filaments…** picks the spools, loaded or in My filaments, that print your stickers closest to their images. The note about colors your filaments can't get close to opens it too.
- The desktop app opens `.spoolmark` projects on double-click, and is offered under **Open with** for STL, OBJ and 3MF models.
- Opening a project when there are stickers asks first (**Replace project?**).
- A Linux build of the desktop app (AppImage).
- Nudge a sticker with the arrow keys. [#246]
- **Lay Face On Bed** chooses the print orientation by hand.
- Paste an image to add it as a sticker.
- Spoolmark works offline after the first visit.
- A note names the image colors your filaments can't get close to, when choosing colors and in the sticker's **Color** section.

### Changed

- **Color changes** in the **Export…** window counts the filament changes but no longer estimates the time they take, and **Seconds per change** is gone. Settings backups are now format 3.0; older ones still restore. [#284]

### Fixed

- A 3MF for Orca, Bambu Studio or Snapmaker Orca selects the printer's default process preset at your layer height. Before, the slicer opened it on built-in defaults: no prime tower and slow speeds. [#282]
- Exporting a 3MF of a model with millions of triangles finishes, instead of running the browser out of memory headroom. [#281]
- A **Wrap** sticker beside a hole, in a flat face or a curved wall, spans the hole instead of running down into it, which lost the part of the sticker past the hole. [#281]
- Letting go of a dragged sticker off the model leaves it where it was, instead of moving it to the last spot under the cursor. [#274]
- Text stickers are centered on their letters, not on the font's line box, so they no longer print off the sticker's center. Text stickers in saved projects keep their old image until you change their text. [#264]
- The installed and Google font name boxes offer every font when clicked, instead of only names matching the font already in the box. [#263]
- The demo's note no longer covers the logo, and the menus no longer cover the axis gizmo in a narrow window. On a phone, the note sits under the 3D view and the empty view's **or see a demo** button stays inside it.
- **Duplicate** puts the copy beside the sticker instead of exactly on top of it, where it printed twice as thick.
- Dropping an image with no model open no longer starts placing it.
- Errors, such as a model that can't be read, show over the 3D view, not only in **Help › Show logs…**.
- A dropped file Spoolmark can't open says so, and GIFs are refused as the file picker refuses them.
- The container image serves its files with their proper types again, so the app loads from it.
- White and gray filaments are no longer passed over for colors out of reach: a rounding error gave them a faint yellow hue, which counted against them for blues and reds.
- **Remove specks** no longer removes an area that has grown past the set size by taking in smaller specks.
- A session that can't be restored is no longer erased from the browser.
- Closing or reloading the tab with an example open no longer replaces your filaments, slicer and layer settings with the example's.
- **Replace model** with a file that can't be read keeps the model and its stickers.
- A 3MF with control characters in a sticker or filament name is now valid.
- Importing filaments no longer loses one of two that share a name but differ: both are kept, and a clash with a saved spool asks **Replace**, **Keep both** or **Skip**.
- On a slow computer, a question box opened again right after **Cancel** no longer closes by itself.
- Saving two loaded filaments that share a name keeps both, the second numbered, instead of only the last.
- **Remove specks** no longer gives part of a sticker a mixed color that its layers there can't print.

### Changed

- The Filaments panel holds the object filament, the filament list and **Add filament…**. Scanning, My filaments, FilamentColors and Suggest are in that window or the **Filaments** menu; **Manage My filaments…** moved there from the View menu.
- The **System** panel is gone. **Show logs…** in the **Help** menu has its status messages; the theme is in the **View** menu. [#234]
- The File menu starts with **New project…**, **Open project…** and **Save project**, together. [#229]
- The Model panel holds only the file name, size and scale. Open model, Save project, Open project and New project are in the File menu, Examples in the Help menu and Reset view in the View menu. [#229] [#230]

## [0.1.0] — first public release

_Not released yet: the date goes here on launch day._

Spoolmark is an alpha. It puts image and text stickers on 3D models and exports them as real geometry, with colors matched to the filaments you actually have. Everything runs in your browser.

### Models

- Open **STL**, **OBJ** and **3MF** models ([#1], [#60]). A warning appears when a 3MF import drops painting or colors ([#61]).
- Models are repaired on load: tiny cracks are closed, flipped faces are turned round, and small holes are filled. A model that still isn't watertight exports anyway and the slicer repairs it ([#53]).
- An empty, cut-short or damaged STL says so in plain words, and triangles with coordinates that aren't numbers are dropped.
- Opening another model asks first when there are stickers on the current one ([#58]).
- **Size (mm)** and **Scale (%)** resize the model in the Model panel. Stickers move and resize with it; the nozzle, Detail and heights stay real millimeters. The scale is saved with the project.
- With a printer picked, the 3D view draws its bed to scale under the model and its build volume as a wireframe box, orange when the model doesn't fit. Seen from below, the bed has a hole exactly the model's shape, so you can see the model's bottom and place stickers on it; the bed is lighter in dark mode. A tab on its front edge shows the maker, model and nozzle size, e.g. "Bambu Lab X1 Carbon 0.4mm".
- The model's **W**, **D**, **H** and **Scale (%)** take typed sizes or step by 1 mm with ▲ ▼ (hold to keep going) or the arrow keys (Shift for 10 mm). Clicking a number pops out a slider; the model's sliders run from 10 % to 1000 % of the size in the file and apply when you let go.
- **Examples…** gallery: real prints made with Spoolmark. **Open in 3D** loads one and pins photos of the print beside the 3D view to compare with the preview; your own filaments come back when you close it. Examples live in `public/examples/` (see its README).

### Stickers

- Image stickers from **PNG**, **JPEG**, **WebP** and **SVG**. SVGs are rasterized at high resolution ([#51]).
- **Text stickers** with a font picker: built-in fonts, fonts installed on your computer, a font file, or a Google Font loaded on request ([#75]).
- **Surface: Wrap or Project.** **Wrap** lays a sticker on like vinyl: round cylinders and right to the rim of thin parts, without folding onto the back. **Project** casts it straight on. **Don't wrap to back** trims it where the surface turns away ([#5], [#11], [#63], [#76], [#85]).
- **Height: On top or Flush.** **On top** stands the sticker on the surface. **Flush** sinks it in so its top is level with the surface, and overlapping Flush stickers stack down ([#52], [#81], [#94]).
- **Chamfer** bevels sticker edges ([#57], [#74]). **Level top** builds an On top sticker up on a riser, so its top stays level over lower stickers ([#90]).
- **Sticker mode:** after adding a sticker, every click stamps another copy that inherits the last one's settings. Stamps don't wrap to the back by default. After a run of stamps, the viewer banner offers **Merge into one** or **Keep separate** ([#64], [#65], [#72], [#73]).
- **Group with copies…** groups stickers that were kept separate (stamps or duplicates of the same image) after the fact, as if they had been merged when stamped. The selected sticker's settings win.
- **Place** controls: move, duplicate, delete, and rotate in 15° steps. Alt/⌘/Ctrl+scroll resizes while placing or moving ([#13], [#43], [#71]).
- Drag the selected sticker in the 3D view to move it. A see-through copy shows where it will land, and the move undoes in one step.
- A sticker's **W** and **H** sit on one line, as in drawing apps, with a padlock between them that locks the aspect. Each takes a typed size or steps by 1 mm with ▲ ▼ or the arrow keys (Shift for 10 mm); clicking a number pops out a slider.
- **Hide** (H) and **Lock** (L) stickers ([#60]).
- **Edit image…** in the Image section opens the image large, with tabs for **Crop**, **Light** (Exposure, Brightness, Contrast), **Tone** (Highlights, Shadows, Black point, Fade) and **Color** (Saturation, Vibrance, Warmth, Tint). The sliders change how an image's colors read before the match, in the preview and every export. **Done** applies the crop and the sliders as one undo step; the sidebar lists what is set, with **Reset adjustments**.
- **Crop** cuts the image and shrinks the sticker's W and H to match, so what is left keeps its size on the model. **Rotate left**, **Rotate right**, **Flip H** and **Flip V** turn a sideways photo upright or mirror it.
- **Presets** sets the sliders to a look in one tap (Mono, Noir, Vivid, Warm, Cool, Faded); **Save preset** keeps your own slider settings under a name to use on other stickers. **Drop color** makes a color you click transparent, with a **Tolerance**, around the click or everywhere.
- **Image** options: **Flip H/V**, **Replace image**, **Drop bg**, **Drop all white** and **Flatten** ([#43], [#79]). **Drop bg** clears only the light background around the image, so white inside the artwork stays; **Drop all white** clears every near-white pixel.
- **Undo / redo** for sticker changes, filaments, the object filament and the printer setup (slicer, printer, nozzle, layer height, print orientation) ([#43], [#58]).
- Parts of a sticker that match the object filament print nothing only where they reach the sticker's edge or a clear part of the image. Enclosed ones (white foam, a highlight) print in the object filament at full height, so they leave no pits in the sticker's top.
- Transparent images stack: stickers can overlap, with show-through worked out from each filament's TD ([#7], [#27]).
- A solid sticker preview, with a hover ghost that matches what gets placed ([#68], [#70], [#77]).
- **Relief** (Height section, On top stickers): the top follows the image's brightness, white at the full Thickness and black at a **Base**, with **Invert**, read from the sticker's own brightness or from a separate **Grayscale image**. It works with Project and Wrap, mixes, Chamfer and stacking.

### Color and filaments

- Stickers are posterized to mixes of your loaded filaments, matched using each filament's TD (transmission distance) over the object filament underneath ([#2], [#3], [#26], [#47]).
- The **Mix colors** slider goes from pure filaments up to 32 blends.
- **TD-1S** support over Web Serial. An **Imported filament** dialog appears after each scan ([#4], [#12], [#14], [#42], [#48], [#69]).
- **Scan tag (USB)** reads a spool's NFC tag with a PN532 reader plugged in over USB, in Chrome or Edge on a computer, and adds a filament from it: OpenSpool and TigerTag tags (material, brand, color, and TD where the tag has it) and Bambu Lab spool tags (type and color). Check the details in the **Scanned filament** box, then **Add filament**. In Safari, Firefox and on phones, read the tag with a phone app and use **Import…** in My filaments.
- Filaments without a TD get one estimated from their color and material, fitted to the library's TD readings: dark and gray filaments read as far more opaque than before, vivid colors as more translucent, PETG about 1.4× as translucent as PLA and ABS about 0.77×.
- **Browse FilamentColors…**: a bundled library of measured filament colors you can browse by brand and material or search, with approximate TD where it is listed. It is licensed CC BY 4.0 ([#30], [#54], [#55], [#95]).
- The **Colors** panel lists the colors the match chose. Pin any of them to another color or force a single filament ([#60]).
- **Sticker color** / **Change color…** prints a one-color sticker in any filament, a TD-1 scan or a library color ([#89]).
- **Choose colors** has **Add filament…**: add a filament by hand, with a TD-1 scan or from the FilamentColors library without leaving the dialog, and the previews redo with it ([#117]).
- **My filaments** keeps your spools in the browser (up to 300). **Export…** writes a filament library file, a documented format ([docs/filament-library.md](docs/filament-library.md), with a JSON Schema); **Import…** reads it, and also reads an [OpenPrintTag](https://specs.openprinttag.org) file (such as one read from a spool's tag). **⤓** next to a saved spool exports it as an OpenPrintTag `.bin` file, the open NFC tag standard for filament spools. When My filaments is full, Import says so instead of reporting spools that were dropped.
- Filaments that neither the model nor any sticker prints with are tagged **Not used**, with a count above the list, so you can free their slot in the AMS or MMU.
- Colors your filaments can't reach keep their hue: a dark navy with only a light cyan loaded matches blue, not purple. Colors they can reach match exactly.
- Color **Detail** follows the chosen nozzle.
- Previews are faster: posterize results are shared between views and recompute only once the sliders settle ([#59]).

### Printer and export

- **Layer height** and **Sub-layers** in the Printer panel (Orca and Bambu): colors are matched only to mixes the sticker's layers can print at each spot. A thin sticker on a flat top gets coarse mixes; walls and thicker stickers get fine ones. Saved with the project.
- **3MF export** for **Orca Slicer**, **Bambu Studio** and **PrusaSlicer**, each in the format it expects. Orca and Bambu get mixed-filament slots; Prusa gets solid extruder slots ([#3], [#6], [#28]).
- **Snapmaker Orca** 3MF target, for the Snapmaker U1. Mixes are written as Snapmaker Orca's own mixed filaments.
- **Color changes** in the Export panel estimates how many filament changes the print needs, counted layer by layer from the colors the 3MF gets. **Layer height** shows for PrusaSlicer too, for the estimate.
- Printer profiles: the 3MF opens with your printer's preset and nozzle selected and the model centered on its bed ([#84]). The printer list is generated from the Orca and Bambu Studio presets: 452 printers from 69 brands ([#98]).
- The Printer menu takes typing: type a maker or model to narrow the several hundred printers to the ones that match. Picking a printer switches to its maker's slicer (Bambu Studio for Bambu Lab, PrusaSlicer for Prusa, Snapmaker Orca for Snapmaker, Orca for every other maker); changing slicer keeps the printer when the new slicer has a preset for it.
- **Filament setup:** pick AMS, AMS lite, MMU3, CFS or Prusa XL toolheads. The filament count is capped to what the setup holds, and a dialog asks which filaments to keep when there are too many ([#101]).
- **Saved printers:** save the slicer, printer, filament setup and nozzle under a name, and load them back later ([#92]). Loading one doesn't replace your filaments: keep spools in **My filaments**. Opening a project, or removing filaments when there are more than the printer holds, first asks to save the filaments that would go and aren't in My filaments yet.
- Filaments have a **Material** and **Brand**, filled in from FilamentColors or typed. The Orca and Bambu Studio 3MF writes them as each slot's filament type and vendor, with a matching generic preset, instead of Generic PLA for everything. Each slot's TD is written as `filament_transmission_distance`, a setting proposed for OrcaSlicer that slicers don't read yet.
- **Print check** also warns when a sticker's Thickness or Flush depth is under one layer height, which a slicer rounds away or up.
- **Print check** flags detail, gaps and color specks narrower than one nozzle line, and Flush stickers sunk too deep for a thin part ([#60], [#82]).
- **Download full-color GLB** writes a textured GLB in glTF units and orientation, for full-color printers, print services and renders ([#1], [#59], [#87]).
- Sticker geometry is checked with Manifold, so stickers export watertight ([#10]).
- **Save / Open project** as a `.spoolmark` file: a zip holding `project.json`, the original model and the sticker images. It is a documented format, version 1.2, that other tools can read and write ([docs/project-format.md](docs/project-format.md)), with a JSON Schema ([docs/project-format.schema.json](docs/project-format.schema.json)) and sample projects with what each should open as ([docs/project-format-samples/](docs/project-format-samples/)). Opening a project clamps each sticker setting to its slider's range. A project from an older Spoolmark opens without the newer sliders it doesn't know. An unchanged project saves as the same bytes every time, so a file can be checked by its hash, and a project or 3MF model that unpacks to more than 1 GiB (or 512 MiB in one part), or that holds two files of the same name, is refused.
- **Back up all settings** and **Restore settings…** in the File menu. A backup is one file holding every setting Spoolmark keeps in your browser: Preferences and the theme, your printer, slicer, filament setup, nozzle and layer settings, saved and custom printers, the loaded filaments, **My filaments**, saved image presets, and the panel layout and notices already seen. Restore shows what each part would change and asks before replacing anything; untick a part to keep what you have. Use it to move to a new computer or browser. The file is a documented format ([docs/settings-backup.md](docs/settings-backup.md), with a JSON Schema).
- **Autosave:** the open project is kept in the browser as you work and reopens on the next visit. The Model panel shows whether it is saved, and closing the tab warns only while changes aren't saved yet.
- Only one tab autosaves, so two open tabs can't overwrite each other's work, and Spoolmark asks the browser to keep its storage when space runs short.
- **New project** starts over with no model and no stickers, keeping filaments and printer setup. A welcome-back banner says what autosave reopened, with **Start fresh**.
- While the filaments are still the starter White, Black and Red, a note in the Filaments and Stickers panels asks you to set them up before adding stickers; **Set up filaments** jumps to the panel.
- **Test prints** in `test-prints/`: ready-to-open projects for checking a printer and its filaments (color swatches, detail and thickness ladders, Flush and chamfer depths, a wrapped cylinder, walls against tops, overlapping stickers, Benchy, text legibility, Project against Wrap on a dome, Level top, Smoothing and Remove specks, a part printed on its side). Six of them put real pictures on a plaque, a cylinder and a dome: *The Harbor*, a painting by Josef Presser, and *The Great Wave*, a woodblock print by Hokusai, both public domain from the Met's Open Access collection and matched to White, Cyan, Magenta, Yellow and Black.
- **Print check** ignores the very tips of sharp corners, which a print only rounds off.

### Interface

- **File**, **Edit**, **View** and **Help** menus float as pills at the top left of the 3D view. They hold the project, sticker, view and help commands with the shortcuts those already have; on a Mac, Redo shows as ⇧⌘Z.
- **Preferences…** in the File menu. **Allow Google Fonts** turns off the Google Fonts option for text stickers, so Spoolmark never contacts Google. Under **Slicers**, untick the ones you don't use to hide them in the Printer panel; picking a printer whose maker's slicer is hidden asks whether to turn it on or use one of yours. It also holds the TD-1S and NFC reader switches.
- A first visit opens one short welcome card: **See a demo** (a mug with a large logo and some text, mixed from cyan, magenta, yellow and white, loaded in one click) or **Open my model**. The demo offers the tour.
- **Set up** (in Help) asks for your printer and slicer, filament setup, nozzle and layer height, then your filaments and object filament, then whether to allow Google Fonts. Every step can be skipped.
- **View › Print preview** shows the stickers as your nozzle and layer height are likely to print them: detail, gaps and color areas narrower than one line are lost or take the neighboring color, and Thickness or Flush depth rounds to whole layers. It is an estimate of the stickers only, and it changes the view, not the exports.
- The sidebar is split into resizable left and right columns ([#66]).
- Every sidebar panel collapses: click its heading. Which panels are open is remembered on this browser.
- The filament list is tidier and shows four filaments at once, each on whole rows when scrolled.
- A **view cube** for turning the model and snapping to faces, edges and corners. Models open in the top view, and **Reset view** returns to it ([#62], [#67]).
- Blender-style navigation, with a **Controls** legend over the 3D view that starts collapsed ([#97]).
- **Help** screen (Help button or `?`), with a **?** on every panel and section ([#83]).
- A short tour, which you can skip or replay from Help ([#99]).
- Dark mode: **Auto**, **Light** or **Dark** ([#88]).
- **Report a bug** opens a prefilled GitHub issue ([#78]). The app version is shown next to it and included in the report.
- **Discussions** and **Buy me a coffee** links at the bottom of the System panel; **Discussions** is also in the Help menu. Bugs still go through **Report a bug**.
- Links to spoolmark.com shared in chat apps and social sites show a preview card.
- The first visit downloads little: Help, the tour, the setup, Preferences, the example gallery and the 3MF and GLB exporters load when first needed, and React and three.js come in their own files so the browser keeps them cached across updates.
- First-visit notices: an alpha-software notice, and a warning on phones and tablets ([#86], [#96]).
- A prototype desktop app (`desktop/`), with the menus in the operating system's menu bar.
- A container image (`ghcr.io/cyambo/spoolmark`) for Docker and Apple's `container`, plus a `Dockerfile` and `compose.yaml`, so you can run your own copy.

### Privacy and licensing

- No uploads, no account and no third-party calls: fonts and filament data are bundled. The only exception is a Google Font you choose to load, and **Allow Google Fonts** in Preferences turns even that off ([#50], [#55]).
- Licensed under **AGPL-3.0-or-later** ([#49]). Third-party licenses are followed in the browser build ([#29]). Anything you make with Spoolmark is yours to use.
- Hosted at [spoolmark.com](https://spoolmark.com) on GitHub Pages ([#23]).
- The welcome notice, footer, help screen and README say that Spoolmark is free and open source and was built with AI (Claude).

### Changed during development

These only matter if you used a pre-release build. Everything else above is new to anyone opening Spoolmark for the first time.

- **Standard mode was removed**. Its full-color output is now **Download full-color GLB**. Projects saved in Standard mode still open, with their stickers matched to filaments ([#87]).
- The **Inset** mode was renamed **Flush** ([#81]).
- **Pick USB port…** was removed: **Scan with TD-1 (USB)** asks for the port when there is none, when the remembered one won't open, or (on the next scan) when it sent nothing.
- The **Printer filament count** slider was removed: the Printer panel's **Filament setup** says how many filaments the printer holds, and filaments are added and removed in the Filaments panel.
- The **Color** and **Raise** modes were merged into **On top**. Older projects open as On top.
- The license changed from MIT to AGPL-3.0-or-later ([#8], [#49]).
- Projects saved as `.spoolmark.json`, and the project file and autosaved session of earlier builds, no longer open: save projects as `.spoolmark` files.
- The **Show bed in the 3D view** checkbox was removed: with a printer picked, the bed is always drawn.
- Saved printers no longer hold filaments; filaments in printers saved before are dropped from them.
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
[#229]: https://github.com/cyambo/spoolmark/pull/229
[#230]: https://github.com/cyambo/spoolmark/pull/230
[#231]: https://github.com/cyambo/spoolmark/pull/231
[#232]: https://github.com/cyambo/spoolmark/pull/232
[#233]: https://github.com/cyambo/spoolmark/pull/233
[#234]: https://github.com/cyambo/spoolmark/pull/234
[#235]: https://github.com/cyambo/spoolmark/pull/235
[#238]: https://github.com/cyambo/spoolmark/pull/238
[#239]: https://github.com/cyambo/spoolmark/pull/239
[#240]: https://github.com/cyambo/spoolmark/pull/240
[#241]: https://github.com/cyambo/spoolmark/pull/241
[#242]: https://github.com/cyambo/spoolmark/pull/242
[#245]: https://github.com/cyambo/spoolmark/pull/245
[#247]: https://github.com/cyambo/spoolmark/pull/247
[#246]: https://github.com/cyambo/spoolmark/pull/246
[#253]: https://github.com/cyambo/spoolmark/pull/253
[#261]: https://github.com/cyambo/Spoolmark/pull/261
[#264]: https://github.com/cyambo/Spoolmark/pull/264
[#265]: https://github.com/cyambo/Spoolmark/pull/265
[#266]: https://github.com/cyambo/Spoolmark/pull/266
[#269]: https://github.com/cyambo/Spoolmark/pull/269
[#270]: https://github.com/cyambo/Spoolmark/pull/270
[#272]: https://github.com/cyambo/Spoolmark/pull/272
[#275]: https://github.com/cyambo/Spoolmark/pull/275
[#276]: https://github.com/cyambo/Spoolmark/pull/276
[#278]: https://github.com/cyambo/Spoolmark/pull/278
[#279]: https://github.com/cyambo/Spoolmark/pull/279
[#280]: https://github.com/cyambo/Spoolmark/pull/280
[#281]: https://github.com/cyambo/Spoolmark/pull/281
[#282]: https://github.com/cyambo/Spoolmark/pull/282
[#283]: https://github.com/cyambo/Spoolmark/pull/283
[#284]: https://github.com/cyambo/Spoolmark/pull/284
[#286]: https://github.com/cyambo/Spoolmark/pull/286
[#255]: https://github.com/cyambo/spoolmark/pull/255
[#289]: https://github.com/cyambo/Spoolmark/pull/289
[#291]: https://github.com/cyambo/Spoolmark/pull/291
[#297]: https://github.com/cyambo/Spoolmark/pull/297
[#296]: https://github.com/cyambo/Spoolmark/pull/296
[#298]: https://github.com/cyambo/Spoolmark/pull/298
[#300]: https://github.com/cyambo/Spoolmark/pull/300
[#301]: https://github.com/cyambo/Spoolmark/pull/301
[#302]: https://github.com/cyambo/Spoolmark/pull/302
[#309]: https://github.com/cyambo/Spoolmark/pull/309
[#303]: https://github.com/cyambo/Spoolmark/pull/303
[#304]: https://github.com/cyambo/Spoolmark/pull/304
