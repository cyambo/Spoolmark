# Settings backup files, format 3.2

**File › Back up all settings** downloads every setting Spoolmark keeps in
the browser as one JSON file, and **File › Restore settings…** reads one
back, on the same browser or another. This page specifies the file, so a
backup can be checked, edited by hand or written by another tool.

The code is the reference implementation: `src/lib/settingsBackup.ts`. Keep
this page and [`settings-backup.schema.json`](settings-backup.schema.json) in
step with it; `src/lib/settingsBackup.test.ts` checks a written backup
against the schema, and fails when the app keeps a setting in `localStorage`
that no group below holds.

## Related formats

Spoolmark has three file formats, each with its own version, specification and
JSON Schema:

- [Project file](project-format.md): a `.spoolmark` zip holding the model, images and
  stickers, with the filaments they use.
- [Filament library file](filament-library.md): a JSON list of spools (**My filaments**),
  and one spool as an OpenPrintTag file.

## What it holds, and what it doesn't

Everything Spoolmark keeps in `localStorage`: Preferences and the theme, the
Edit image dialog's saved presets, the printer and its settings, saved and
custom printers, the loaded filaments, My filaments, the panel layout and
which first-visit notices have been seen.

Not the open project: its model, stickers and the autosave of them belong in
a `.spoolmark` project file ([project-format.md](project-format.md)), which
**Save project** writes. Nor are the copies behind **File › Open recent**, which
are projects too.

My filaments is in the backup because clearing the browser's site data loses
it with everything else. Its own **Export…** / **Import…** file
([filament-library.md](filament-library.md)) stays the way to share spools or
merge them into another list: restoring a backup replaces the list.

## The file

A JSON object (UTF-8, MIME type `application/json`). Spoolmark names it
`spoolmark-settings-<YYYY-MM-DD>.json`, by the local date.

```json
{
  "format": "spoolmark-settings",
  "version": "3.2",
  "spoolmarkVersion": "0.1.0",
  "savedAt": "2026-12-20T21:00:00.000Z",
  "preferences": {
    "theme": "dark",
    "googleFonts": true,
    "hiddenSlicers": ["prusa"],
    "stampGrouping": "ask",
    "autoAlign": true,
    "tagReaderPort": null,
    "imagePresets": [
      { "id": "5b0c", "name": "Beach", "adjust": { "warmth": 30, "fade": 10 } }
    ]
  },
  "printer": {
    "slicer": "bambu",
    "printers": { "bambu": "bambu-lab-x1-carbon" },
    "filamentSetups": { "bambu-lab-x1-carbon": "ams" },
    "nozzleMm": 0.4,
    "layerHeightMm": 0.2,
    "mixSublayers": false,
    "changeSeconds": null,
    "savedPrinters": [],
    "customPrinters": []
  },
  "filaments": {
    "loaded": [
      { "id": "a1", "name": "White", "color": "#FFFFFF", "source": "manual" },
      { "id": "b2", "name": "Black", "color": "#000000", "source": "td1s", "td": 0.5 }
    ],
    "objectFilamentId": "a1",
    "confirmed": true
  },
  "myFilaments": [
    { "id": "c3", "name": "Galaxy Black", "color": "#3D3E3D", "source": "manual", "td": 0.3 }
  ],
  "layout": {
    "panelWidths": { "left": 320, "right": 380 },
    "collapsedSidebars": { "left": false, "right": false },
    "openPanels": { "export": false },
    "viewControlsHidden": false,
    "keepAllFilaments": null,
    "seen": { "welcome": true, "mobileNotice": false, "setup": true, "tour": true, "filamentQuestion": true }
  }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `format` | `"spoolmark-settings"` | Required: anything else is not a settings backup. |
| `version` | `"3.2"` | Required. `"<major>.<minor>"`, versioned as the project format is: a reader opens any minor version of the major versions it knows, ignoring fields it doesn't know, and refuses a newer major version. |
| `spoolmarkVersion` | string | The Spoolmark that wrote it. For people; not used when reading. |
| `savedAt` | string | When it was written, as an ISO 8601 time. For people; not used when reading. |
| `preferences`, `printer`, `filaments`, `myFilaments`, `layout` | | The groups below. |

**Every group is optional, and so is every field in a group.** Restore
leaves a setting as it is when the file doesn't hold it, or holds a value
Spoolmark can't use (a nozzle it doesn't offer, a theme it doesn't know). A
group that is there but isn't an object (`myFilaments`: isn't a list) makes
the file unreadable. Spoolmark always writes every group and field.

### `preferences`

| Field | Type | Notes |
| --- | --- | --- |
| `theme` | `"system"`, `"light"` or `"dark"` | View › Theme. `system` is **Auto**. |
| `googleFonts` | boolean | **Allow Google Fonts**. |
| `hiddenSlicers` | slicer names | Slicers unticked under **Slicers**: `orca`, `bambu`, `snapmaker`, `prusa`. Never all of them: a list naming all is skipped. |
| `stampGrouping` | `"ask"`, `"merge"` or `"separate"` | What to do after stamping copies (**Do this every time**). |
| `autoAlign` | boolean | Since 2.2. The sticker bar's **Auto align** button. |
| `tagReaderPort` | `{ usbVendorId, usbProductId }` or `null` | USB ids of the NFC tag reader last picked, so a scan finds it without the port chooser. |
| `imagePresets` | list of `{ id, name, adjust }` | Since 1.1. The Edit image dialog's saved presets (**Save preset**), in order. `name` is 1 to 40 characters; `adjust` holds the sliders the preset sets, as a sticker's `adjust` in the project format (the ones left out are 0). An entry with no name, or whose sliders are all 0, is skipped. |

### `printer`

| Field | Type | Notes |
| --- | --- | --- |
| `slicer` | slicer name | The 3MF target. |
| `printers` | object | Printer id per slicer name: a catalog preset id, `none` (keep the slicer's printer), or a custom printer's id. |
| `filamentSetups` | object | Filament setup id (`ams`, `mmu3`, …, or `custom`) per printer id. |
| `nozzleMm` | 0.2, 0.4, 0.6 or 0.8 | |
| `layerHeightMm` | number | Clamped to 0.04–0.6. |
| `mixSublayers` | boolean | **Sub-layers** (Orca's Mixed color sublayer). |
| `changeSeconds` | number or `null` | **Seconds per change**, clamped to 1–600; `null` is the typical time for the printer and setup. In 2.x, and again since 3.2. |
| `savedPrinters` | list | **Saved printers**: `{ id, name, slicerTarget, printerId, filamentSetupId?, nozzleMm, layerHeightMm?, mixSublayers? }`. Entries without a name are skipped. `layerHeightMm` and `mixSublayers` are new in 2.1; a saved printer without them leaves the current values when loaded. |
| `customPrinters` | list | **Custom printers**: `{ id, name, bed: [width, depth], height, filaments }`, sizes in mm (10–2000). An `id` starts with `custom-`; entries with a missing or out-of-range size are skipped. |

### `filaments`

| Field | Type | Notes |
| --- | --- | --- |
| `loaded` | filament list | The Filaments panel's list, in order: filament entries exactly as the project format defines them ([Filaments](project-format.md#filaments)). 2–16 of them; a list with fewer than 2 usable entries is skipped. |
| `objectFilamentId` | string or `null` | The `id` of the loaded filament the model prints in; `null` (or an id not in the list) is the first. |
| `confirmed` | boolean | The user said the starter filaments are theirs (**These are my filaments**). |

### `myFilaments`

A list of filament entries, as a filament library file's `filaments` holds
them ([filament-library.md](filament-library.md)): `name` is required, a
repeated name is dropped when it is the same spool again and numbered
("Name (2)") when its color, TD, material or brand differ, and at most 300 are
read.

### `layout`

| Field | Type | Notes |
| --- | --- | --- |
| `panelWidths` | `{ left, right }` or `null` | Sidebar widths in px; `null` is the defaults. Spoolmark keeps each between 240 and 640. |
| `collapsedSidebars` | `{ left, right }` | Booleans: which sidebars are hidden. |
| `openPanels` | object | Open (`true`) or folded (`false`), by panel or section id. |
| `viewControlsHidden` | boolean | The Controls box over the 3D view is collapsed. It starts collapsed, so a browser that never opened it is `true`. |
| `keepAllFilaments` | string or `null` | The slicer, printer and setup **Keep all** was pressed for in the too-many-filaments box. |
| `seen` | `{ welcome, mobileNotice, setup, tour, filamentQuestion }` | Booleans: the welcome notice, the unsupported screen notice (phones, tablets, low resolution), the first-visit setup and the tour have been seen, so they don't open by themselves, and **What's loaded in your printer?** has been answered (`filamentQuestion`, since 3.2). |

The layout is read when the page opens, so a restored layout shows the next
time Spoolmark opens.

## Restoring

**Restore settings…** reads the file, then lists each group it holds with
what restoring it would change. Groups that would change nothing can't be
ticked. Ticked groups replace what the browser has when the user presses
**Restore**; nothing changes before that. The open model and stickers stay,
and one Undo takes back the loaded filaments and the slicer, printer,
filament setup, nozzle and layer settings.

## Versions

- **3.2** adds `layout.seen.filamentQuestion`, and brings back `printer.changeSeconds`.
- **3.1** adds `layout.collapsedSidebars`.
- **3.0** removes `printer.changeSeconds` (**Seconds per change**), along with
  the color change time estimate it set. Older files still restore; the field
  is skipped.
- **2.2** adds `preferences.autoAlign`.
- **2.1** adds `layerHeightMm` and `mixSublayers` to saved printers.
- **2.0** removes `preferences.td1s` and `preferences.tagReader`, the switches
  that showed the TD-1 and tag scan buttons, which now always show. 1.x files
  still restore; the two fields are skipped.
- **1.1** adds `preferences.imagePresets`. A 1.0 reader skips it, as it
  skips any field it doesn't know.
- **1.0** is the first version.

[`settings-backup.schema.json`](settings-backup.schema.json) is the JSON
Schema (draft 2020-12) for the file. It takes the filament entry and a preset's
`adjust` from [`project-format.schema.json`](project-format.schema.json), so
load both. As
with projects, it checks what a writer writes; readers are more forgiving.
