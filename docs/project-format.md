# The Spoolmark project file

**Save project** writes a `.spoolmark` file, and **Open project** reads it
back. This page describes that file. The code is the reference:

- `src/lib/projectArchive.ts` packs and unpacks the zip.
- `src/lib/projectFile.ts` defines `SpoolmarkProject` and checks it on open
  (`parseProjectValue`), giving missing fields their defaults.
- `src/types.ts` defines `Sticker`, `Filament` and the types they use.

Keep this page in step with them: any change to what a project file holds or
how it is read updates this page in the same change.

## Two forms

| Form | Extension | What it is |
| --- | --- | --- |
| Archive (current) | `.spoolmark` | A zip: `project.json` plus the model and images as files. MIME type `application/vnd.spoolmark+zip`. |
| Plain JSON (older) | `.spoolmark.json` | One JSON object, with the model and images inline as base64 data URLs. |

Spoolmark saves only the archive, but opens both. `readProjectBytes` tells them
apart by the zip signature (`PK\3\4`) at the start of the file, not by the
extension.

## The archive

```
project.json        the project (below), with files replaced by refs
model/<name>        the model file exactly as it was loaded (STL, OBJ or 3MF)
images/<n>.<ext>    sticker images, numbered from 0
```

- The model's entry name is the original file name, with any folder dropped
  and characters other than letters, digits, `.`, `-`, `_` and spaces
  replaced by `_` (`model.stl` if nothing is left). The model is left out if
  the project has none.
- Each distinct image is stored once: stamped copies and group members that
  share an image share one entry. The extension follows the MIME type (`png`,
  `jpg`, `webp`, `gif`, `svg`, otherwise `bin`).
- PNG, JPEG, WebP and GIF are stored uncompressed, because they are
  compressed already. Everything else is deflated.

A **file ref** points at an entry in the zip:

```json
{ "path": "images/0.png", "type": "image/png" }
```

`project.json` is the project object described below, with these differences:

| Field | Archive form |
| --- | --- |
| `format` | `"spoolmark-archive"`. Marks the archive form. Ignored on open. |
| `modelDataUrl` | Always `null`. |
| `modelFile` | A file ref to the model, or missing when there is none. |
| `stickers[].imageDataUrl` | Left out. |
| `stickers[].imageFile` | A file ref to the sticker's image. |

On open, each ref is read back into a data URL. A sticker whose image entry is
missing is dropped, and a missing model entry leaves the project with no model.

## The project object

The top level of `project.json` (or of a `.spoolmark.json` file):

| Field | Type | Notes |
| --- | --- | --- |
| `version` | `1` or `2` | Required. Any other value is refused. See [Versions](#versions). |
| `slicerTarget` | `"orca"`, `"bambu"`, `"snapmaker"` or `"prusa"` | The 3MF target. Default `"orca"`. |
| `baseFilamentId` | string or `null` | The object filament (the model's own colour), by filament `id`. If it doesn't match a filament, the first filament is used. |
| `filaments` | `Filament[]` | Required (may be empty). See [Filaments](#filaments). |
| `stickers` | `Sticker[]` | Required (may be empty). See [Stickers](#stickers). |
| `modelName` | string or `null` | The original model file name. It decides how the model is read (by extension, STL if unknown). |
| `modelDataUrl` | string or `null` | Plain JSON form only: the model as a base64 data URL. `null` means the user has to load the model again. |
| `printUp` | `[x, y, z]` or `null` | The direction, in model file coordinates, that faces up when printed. Normalised on open. `null`, missing or zero length means the file's +Z. |
| `modelScale` | number | Model scale, clamped to 0.01 … 100. Written only when it isn't 1. Sticker positions and sizes are stored at this scale. |
| `layerHeightMm` | number | The slicer layer height mixes are matched for, clamped to 0.04 … 0.6 mm. Missing keeps the height already in use in the app. |
| `mixSublayers` | boolean | Two passes per layer for mixes (Orca's "Mixed color sublayer"). Missing keeps the setting already in use. |

Unknown top-level fields are ignored.

### Filaments

Each entry in `filaments`:

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Stable id that stickers refer to. A missing or duplicate id is replaced with a new random one. |
| `name` | string | Default `Filament <n>`. |
| `color` | string | Hex `#RRGGBB` or `#RGB`, with or without `#`. Stored as `#RRGGBB` in upper case. **An entry without a valid colour is dropped.** |
| `source` | `"manual"`, `"td1s"` or `"filamentcolors"` | Where the filament came from. Default `"manual"`. |
| `td` | number > 0 | Transmission distance (mm), used for colour matching. Optional. |
| `tdApprox` | `true` | The TD came from a library, not a reading of this spool. Kept only when `td` is present. |
| `libraryId` | number | FilamentColors.xyz swatch id. Optional. |
| `libraryUrl` | string | FilamentColors.xyz swatch URL. Optional. |
| `material` | string | "PLA", "Silk PLA", "PETG-CF" and so on. Missing means PLA. |
| `brand` | string | Missing means Generic. |

The app keeps between 2 and 16 filaments (`limits.ts`). When a project has
fewer it adds starter filaments, and when it has more it keeps the first 16.
An empty list opens with the starter filaments.

### Stickers

A sticker is dropped unless it has a string `id`, an image (`imageDataUrl`,
or `imageFile` in the archive), `position` and `normal` as three finite
numbers, and `width` and `height` greater than 0. Every other field is
optional in the file and gets the default shown here.

Positions and sizes are in millimetres, in model file coordinates at
`modelScale`.

| Field | Type | Default | Notes |
| --- | --- | --- | --- |
| `id` | string | required | |
| `name` | string | `Sticker <n>` | |
| `imageDataUrl` | string | required | The image as a data URL (`imageFile` in the archive). Text stickers store their rendered image here too. |
| `position` | `[x, y, z]` | required | The point on the model where the sticker is placed. |
| `normal` | `[x, y, z]` | required | The surface normal there: the direction the sticker faces. |
| `rotation` | number | `0` | Spin around the normal, in radians. |
| `width`, `height` | number | required | Size in mm. |
| `mode` | `"raise"` or `"inset"` | `"raise"` | `raise` is **On top**, `inset` is **Flush**. Older modes open as follows: `"recess"` as `inset`, `"color"` and anything else as `raise`. |
| `raiseMm`, `shellMm` | number | `0.4` | Thickness in mm. Both are always written with the same value. Older `color` stickers kept their thickness in `shellMm`, other modes in `raiseMm`; on open, the one that mode used is copied to both. |
| `insetMm` | number | 0.6 when used | Flush depth in mm. Older recess stickers stored it as `recessMm`, which is read in its place. |
| `chamferMm` | number > 0 | none | Bevel width along the outline, in mm. |
| `levelTop` | `true` | off | Level top: build up a riser so the top is flat over stickers below. |
| `maxColors` | number | `8` | Most colours the match may use. |
| `mapping` | `"project"` or `"wrap"` | `"project"` | **Project** shoots the image along the normal; **Wrap** lays it on the surface. |
| `noWrapBack` | `true` | off | Wrap only: Don't wrap to back. |
| `wrapDeg` | number | `110` | Project only: the steepest surface angle, in degrees, that still gets colour. |
| `cellMm` | number | 0.4 when used | Printed detail: the size of one colour cell, in mm. |
| `smoothing` | number > 0 | off | Smoothing passes, 0 … 4. |
| `speckMm2` | number > 0 | off | Remove specks: colour islands smaller than this area (mm²) are merged into their neighbours. |
| `adjust` | `{ brightness?, contrast?, saturation? }` | none | Each −100 … 100. Values are clamped, zeros are dropped, and an all-zero adjust is dropped. |
| `colorPins` | object | none | Colour pins: maps a mix key the automatic match picked to the mix key to print instead. Only string-to-string entries whose two sides differ are kept. |
| `solidFilamentId` | string | none | Print the whole sticker in this one filament. |
| `hidden` | `true` | off | Not drawn in the view, but still exported. |
| `locked` | `true` | off | |
| `groupId` | string | none | Stickers with the same id form a group. A group with one sticker is ungrouped on open. |
| `text` | object | none | Text stickers only (see below). Missing means an image sticker. |

A **mix key** names a colour by its recipe, using filament ids rather than slot
numbers so it survives reordering: each component written as `<filament
id>:<ratio to 4 decimals>`, sorted, and joined with `|` (for example
`a1b2:0.5000|c3d4:0.5000`). See `mixKey` in `src/lib/colorPins.ts`. A pin is
ignored once one of its filaments is gone.

**`text`** keeps what a text sticker was drawn from, so it can be edited:

| Field | Type | Notes |
| --- | --- | --- |
| `text` | string | Must not be blank, or the whole `text` object is dropped. |
| `color` | string | Hex colour. Default `#1A1A1A`. |
| `bold` | boolean | Default `true`. |
| `fontSource` | `"builtin"`, `"system"`, `"google"` or `"upload"` | Required. |
| `fontName` | string | Required. The built-in font's label, or the font family name. |

Fields not listed here are kept as they are on open but have no effect.

## Versions

`PROJECT_VERSION` in `src/lib/projectFile.ts` is the version that files are
saved as. It is separate from the app version and goes up only when older
files can no longer be read as they are. New optional fields with defaults
don't need a new version.

| Version | Change |
| --- | --- |
| 2 | Sticker positions and sizes are in model file coordinates (mm). |
| 1 | Stickers were stored in a model space centred on the model's bounding box and scaled so its longest side was 80 units. On open, they are converted to version 2 using the model's bounding box (`convertLegacyStickers`), so a version 1 project with stickers but no embedded model can't be opened. |

## Example

A minimal `project.json` in an archive:

```json
{
  "format": "spoolmark-archive",
  "version": 2,
  "slicerTarget": "orca",
  "baseFilamentId": "f-white",
  "filaments": [
    { "id": "f-white", "name": "White", "color": "#FFFFFF", "source": "manual", "td": 2.5 },
    { "id": "f-black", "name": "Black", "color": "#1A1A1A", "source": "manual", "td": 0.4 }
  ],
  "stickers": [
    {
      "id": "s1",
      "name": "Logo",
      "position": [0, -12.5, 20],
      "normal": [0, -1, 0],
      "rotation": 0,
      "width": 30,
      "height": 15,
      "mode": "raise",
      "raiseMm": 0.4,
      "shellMm": 0.4,
      "maxColors": 8,
      "mapping": "project",
      "wrapDeg": 110,
      "imageFile": { "path": "images/0.png", "type": "image/png" }
    }
  ],
  "modelName": "box.stl",
  "modelDataUrl": null,
  "modelFile": { "path": "model/box.stl", "type": "application/octet-stream" },
  "printUp": null,
  "layerHeightMm": 0.2,
  "mixSublayers": false
}
```
