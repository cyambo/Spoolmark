# Feature audit: overlaps and organization

December 2026. A snapshot of every control in the UI, where controls overlap, and a proposed layout that is easier to find your way around.

**Status:** done, except overlap 3 (the filament count slider), which is being handled separately. Differences from the plan below:
- **Print check** stays at the top of the selected sticker, not in the Colour section: its warnings cover height and surface problems too, and should be seen first.
- Colour→On top keeps the Raise geometry (0.08 mm into the surface). No slicer could be run here, but that geometry is what Raise has always exported. Wrap laps now clear that overlap too, so a part never cuts into itself.
- `Sidebar.tsx` is split into `src/components/sidebar/`: one file per panel, plus the sticker editor, brush, list row, text form and colour panels.

## Where the controls are today

**Left column:** Help · Theme · **Model** (upload, Reset view, Save/Open, a hint listing shortcuts) · **Filaments** (filament count slider, Object filament, filament list, Add row, Browse FilamentColors…, TD-1 scan, a long TD-1 troubleshooting hint) · **Export** (Nozzle, Slicer target, Printer, Download 3MF, Download full-color GLB) · footer.

**Right column, Stickers:** Undo/Redo · Add sticker image · Add text sticker (font panel) · brush panel while placing (Size, Rotate, Don't wrap to back, When done stamping) · sticker list (per row: hide, lock, stack ↑↓, ⚠) · Clear all.

**Selected-sticker editor**, in this order, about 30 controls in one long scroll:
Group bar → Name → Hide/Lock → Print check → Posterize preview → Colours (pins) → Stack down/up → Move/Duplicate/Replace image → Flip H/Flip V/Drop bg/Flatten → **Color/Raise/Flush** → **Wrap/Project** → Don't wrap to back → Size (lock, Width, Height) → Rotation (slider, −15°, Snap, +15°) → Thickness → Level top → Flush depth → Chamfer → Mix colors → *Projection settings* (Wrap angle, Detail) → Delete.

The order follows the order features were added, not the order people work in. Mix colors is eight controls below the Colours panel it feeds, and Detail (which drives Print check) is hidden behind "Projection settings".

## Overlaps

### 1. Color and Raise are nearly the same mode (biggest one)
Both use the same **Thickness** slider (`thicknessPatch` sets `raiseMm` and `shellMm` to the same value). Their geometry differs by about 0.1 mm: in `shellOffsets`, Color starts 0.02 mm above the surface and Raise sinks 0.08 mm into it. Otherwise only the chamfer differs: Raise can have one and Color can't. Users have to pick between two modes they can't tell apart.

**Proposal:** two modes, **On top** and **Flush**. On top gets Thickness, Chamfer and Level top. Old Color and Raise stickers both open as On top. *Check first:* whether the 0.02 mm gap or the 0.08 mm overlap matters to any slicer (part fusing, overlap rules). If it does, keep the fuse overlap as an internal default, not a mode.

### 2. "Wrap" means four different things
- **Wrap** (a way of mapping the sticker)
- **Don't wrap to back** (Wrap only)
- **Wrap angle** (Project only, hidden under "Projection settings")
- "Wraps 90°+ on the …" (status text)

Wrap angle only shows for Project, not Wrap, and it's the one most likely to confuse people.
**Proposal:** rename Wrap angle to **Edge cut-off** and show it directly under Project, the same way Don't wrap to back shows under Wrap. Each mapping then has one extra control, right below it.

### 3. The filament count slider repeats the filament list
"Printer filament count" adds or removes filaments (`resizeFilaments`). The Add row and the × buttons do the same thing, so there are three ways to change one number. The slider also removes from the end, which is surprising.
**Proposal:** remove the slider. Show "3 of 16" next to the list heading.

### 4. Size and rotation are set in three places
- **Brush:** Size and Rotate, plus `[` `]` `,` `.` and modifier+scroll
- **Editor:** Width, Height, aspect lock, Rotation slider, −15°/Snap/+15°
- **Move:** modifier+scroll

That's reasonable (next stamp vs. this sticker), but the controls look and behave differently: Rotate is in degrees on the brush and a raw slider in the editor, and the ±15° buttons only exist in the editor.
**Proposal:** one shared Size/Rotate component in both places, with the same keys working whenever a sticker is selected.

### 5. Grouping is controlled from three places
"When done stamping" (a select in the brush panel), the merge banner in the viewer, and the group bar in the editor.
**Proposal:** drop the select. Add a "Do this every time" checkbox to the merge banner, and let the group bar change it back.

### 6. Duplicated row and editor controls
Hide, Lock and Stack up/down are in both the list row and the editor. That's fine for Hide and Lock (they're toggles people want close by), but **Stack down/up in the editor can go**: the row arrows already do it.

### 7. Settings that drive Print check live in different places
- **Nozzle** is under Export.
- **Detail** (cell size, "0.4 mm ≈ one nozzle line") is hidden under Projection settings.
- **Printer** is under Export.

These are printer setup, not export options, and changing the nozzle doesn't change the default Detail.
**Proposal:** a **Printer** panel (Printer, Nozzle, Slicer), with Detail defaulting to the nozzle width.

### 8. Image edits are mixed in with placement
Replace image, Flip H/V, Drop bg and Flatten sit between the stack buttons and the mode chips. Text stickers are turned into images when placed, so their text can't be edited later: only "Replace image" works on them.
**Proposal:** an **Image** section (or **Text** section for text stickers, with Edit text). Keeping the text, font and colour on the sticker would let it be re-rendered.

### 9. Smaller ones
- **Undo/Redo** sit in the Stickers panel but don't cover filament changes. They should move to a top bar, and the README or help should say what they cover.
- **Theme** takes the second row of the left column for a setting people change once. Move it to the footer.
- The Model panel's shortcut hint repeats the Shortcuts help topic. Replace it with "Press ? for help and shortcuts".
- The TD-1 hint is 5 lines of troubleshooting that are always visible. Put them behind "Trouble connecting?".
- "Width (mm-ish)": either show real mm or explain why it isn't exact.

## Proposed layout

**Left column:** Help (top) · **Model** · **Printer** (Printer, Nozzle, Slicer) · **Filaments** (list, object filament, add/browse/scan) · **Export** (two download buttons and their notes) · footer with Theme.

**Top of the viewer:** Undo, Redo.

**Selected-sticker editor:** sections in working order, each folding shut, and each with its rarer settings in a small "More" disclosure:

| Section | Always shown | Under "More" |
|---|---|---|
| *(header)* | Name, Hide, Lock, group bar | — |
| **Place** | Move, Duplicate, Size (W/H/lock), Rotation (±15°, Snap) | — |
| **Surface** | Wrap / Project, then Don't wrap to back *or* Edge cut-off | — |
| **Height** | On top / Flush, Thickness *or* Flush depth | Chamfer, Level top |
| **Colour** | Preview, Mix colors, Colours (pins), Print check | Detail |
| **Image** / **Text** | Replace image, Flip H/V | Drop bg, Flatten / Edit text |
| *(footer)* | Delete sticker | — |

That goes from about 30 controls showing at once to about 15, with no features removed, and each feature sits next to the ones it affects.

## Discovery

- **A ? next to each section heading** that opens Help at that topic. `HelpDialog` already tracks a topic, so it only needs an `initialTopic` prop. Help topics should then follow the editor sections (Place, Surface, Height, Colour, Image).
- **Show why a control is missing.** Level top does nothing with no sticker underneath, Don't wrap to back only appears on wide stickers, and Chamfer only works on Raise. Instead of hiding these, show them greyed out with a one-line reason, so people learn they exist.
- **Shortcuts in every tooltip** (some have them, like Move (R); others like Hide and Lock only have them in the row tooltip). Keep `SHORTCUTS` in sync.
- **Remember open sections** for each browser, so people who use Chamfer every time don't have to open "More" each time.

## Pausing new modes: finding out what people use

Spoolmark has no analytics, on purpose. That should stay the case: there's no fair way to measure use without it. Instead:

1. Ask users (a pinned GitHub Discussion or a short poll) which settings they change and which ones confused them.
2. Bug reports and shared `.spoolmark.json` files show which settings aren't at their defaults. A small script could count them across any projects people choose to share.
3. Until then, don't add new sticker settings. Each new one goes into one of the sections above, or it waits.

## Suggested order of work

1. Merge Color and Raise into **On top** (after the slicer check). It removes the most confusion and is the most contained change.
2. Regroup the editor into sections (pure layout, no behaviour change). This is also when `Sidebar.tsx` gets split, one component per section.
3. Printer panel, remove the filament count slider, move Undo/Redo and Theme.
4. Rename Wrap angle to Edge cut-off and show it inline.
5. Help links next to headings, greyed-out controls with reasons, and editable text stickers.

Each step needs its Help and README changes, as CLAUDE.md requires.
