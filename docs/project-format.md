# The Spoolmark project file, format 1.0

**Save project** writes a `.spoolmark` file, and **Open project** reads it
back. This page is the specification of that file, written so that other
tools can read and write it too. The code is the reference implementation:

- `src/lib/projectArchive.ts` packs and unpacks the zip.
- `src/lib/projectFile.ts` turns the app's project into file form
  (`projectToJson`) and checks a file on open (`parseProjectValue`), giving
  missing fields their defaults.
- `src/types.ts` defines `Sticker`, `Filament` and the types they use.
- `src/lib/stickerFrame.ts` and `src/lib/stickerProjection.ts` place stickers.

Keep this page in step with them: any change to what a project file holds or
how it is read updates this page, the schema and the samples (below) in the
same change.

## Schema and samples

- [`project-format.schema.json`](project-format.schema.json) is a JSON Schema
  (draft 2020-12) for `project.json`. It checks what a writer writes: the
  required fields, the types, the ranges in the tables below and, in a 1.0
  file, that nothing lies outside the format's fields and `extensions`. A
  file of a later 1.x minor version may hold fields the schema doesn't know.
  Readers are more forgiving than the schema, as this page says: they clamp
  numbers, drop what they can't use and ignore what they don't know. So a
  file that fails the schema can still open.
- [`project-format-samples/`](project-format-samples/) holds sample projects,
  each with what Spoolmark opens it as: which fields a reader keeps, the
  defaults it fills in, what it clamps and drops, and what it refuses. Its
  README lists them.

Spoolmark's tests check that what it writes passes the schema, that the
schema's ranges are the ones its reader clamps to, and that every sample opens
as its `expected.json` says.

## The file

A `.spoolmark` file is a zip (MIME type `application/vnd.spoolmark+zip`)
holding `project.json` and the model and images as files:

```
project.json        the project (below)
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

`project.json` points at the model and images with **file refs**:

```json
{ "path": "images/0.png", "type": "image/png" }
```

- `path` is the zip entry's name exactly: case matters, folders are
  separated by `/`, and there is no leading `/`. Writers use `model/` and
  `images/` as above, but a reader follows the path wherever it points.
- Several refs may name the same entry.
- `type` is the entry's MIME type and is required: a ref without a string
  `path` and `type` counts as missing. A sticker image is read as that type
  (`image/png`, `image/jpeg`, `image/webp`, `image/gif` or `image/svg+xml`).
  The model's `type` is informational: how the model is read depends on
  `modelName` (see [The project object](#the-project-object)).

A sticker whose image entry is missing is dropped. A missing model entry
leaves the project with no model, and the user has to load one.

Spoolmark's autosave (`src/lib/autosave.ts`) keeps the same project object in
the browser, with the model and images inline as data URLs (`modelDataUrl`,
`imageDataUrl`) instead of file refs. That form is internal: files the user
opens are always the zip. Early plain-JSON `.spoolmark.json` files don't open.

## Versions and compatibility

`project.json` starts with:

| Field | Value |
| --- | --- |
| `format` | `"spoolmark"`. Required: anything else is not a Spoolmark project. |
| `version` | `"1.0"`: the format version, `"<major>.<minor>"`. Required. |

The format version is separate from the app version. `FORMAT_VERSION` in
`src/lib/projectFile.ts` is the one Spoolmark writes.

- A **minor** version only adds optional fields with defaults. A reader opens
  any minor version of the major versions it knows, and ignores the fields
  it doesn't know.
- A **major** version changes or removes something. A reader refuses a major
  version it doesn't know, saying the file needs a newer version.
- Spoolmark keeps reading every released major version: a new major version
  comes with a migration from the earlier ones in `parseProjectValue`, and a
  row here.

| Version | Change |
| --- | --- |
| 1.0 | First public format. |

## Extensions

Other tools can store their own data in an `extensions` object, at the top
level of the project and on each sticker. Its keys are tool names (for
example `"extensions": { "mytool": { … } }`), and each value is up to that
tool.

- A reader keeps the extensions it doesn't understand and writes them back
  unchanged when it saves.
- Fields outside `extensions` that the format doesn't define may be dropped
  on save. A tool's own data belongs in its extension, not beside the
  format's fields.

Spoolmark itself writes no extensions: everything it stores is part of the
format.

## Coordinates and placement

Every position and length is in millimetres, in the **model space**
described below, scaled about its origin by `modelScale`. STL and 3MF are
Z-up and OBJ is Y-up, but the format doesn't depend on that: directions are
plain vectors in that space.

### Model space

A project has one model, and stickers are placed on it as a single mesh. A
model file holding several objects or parts is merged into that one mesh,
and its coordinates are the merged mesh's. A reader must merge the same way,
or stickers land in the wrong place. `src/lib/loadModelGeometry.ts` and
`src/lib/load3mf.ts` are the reference.

- **STL:** the triangles as written, taken to be in millimetres.
- **OBJ:** every mesh in the file, taken to be in millimetres. Groups and
  objects are merged as they are; OBJ has no transforms.
- **3MF:** every printable build item of the root model part (the one
  `_rels/.rels` names, else `3D/3dmodel.model`), in build coordinates:
  - each component's transform, then its build item's transform, is applied,
    following components into other model parts (the production
    extension's `p:path`);
  - the root model's `unit` converts to millimetres (`micron`, `millimeter`,
    `centimeter`, `inch`, `foot`, `meter`; missing or unknown is
    millimetres);
  - left out: build items with `printable="0"`, objects of type `support`,
    `solidsupport` or `other`, and volumes a slicer project marks as not
    printing. Those are Bambu Studio / OrcaSlicer parts whose `subtype` in
    `Metadata/model_settings.config` isn't `normal_part`, and PrusaSlicer
    volumes in `Metadata/Slic3r_PE_model.config` with `modifier` `1` or a
    `volume_type` other than `ModelPart`.
  - Colours, materials, textures and paint are ignored: the model prints in
    the object filament.

The model space doesn't move when the model is printed: `printUp` and the
placement on the bed are applied on export, not stored in the coordinates.

Several objects, each with its own stickers, filament and orientation, are a
planned feature. They will come as optional fields in a later minor version,
with a missing field meaning the single merged model above, so files written
now keep their meaning.

Each sticker is placed by three vectors:

- `position`: the point on the model where the sticker's centre sits.
- `normal`: the direction the sticker faces, out of the surface. Needs not be
  unit length, but must not be zero.
- `up`: the direction the top edge of the image points, across the surface.
  Writers write a unit vector at right angles to `normal`. Readers normalise
  it, take away its part along **z** (below) and normalise what is left. If
  `up` is missing, or what is left is shorter than 0.1 (it is within about 6°
  of `normal`), the **default up** is used instead:
  - **r** = (0, 1, 0), or (1, 0, 0) when |**z**.y| ≥ 0.9;
  - **x₀** = **r** × **z**, normalised;
  - default up = **z** × **x₀**.

  This is the file's +Y projected onto the surface, except on faces that
  point almost along ±Y. Writers should always write `up`: the default is
  there so every reader places a file without it the same way.

From these, the sticker's frame is: **z** = `normal` (normalised), **y** = `up`
(as projected), **x** = **y** × **z**. Looking at the sticker from outside the
model (against **z**), **x** points right and **y** points up, and the image
reads the right way round: its left edge is at −**x**, its right edge at +**x**,
its top row at +**y**. The image is `widthMm` wide along **x** and `heightMm`
tall along **y**, centred on `position`.

How the image reaches the surface depends on `mapping`:

- **`project`**: the image lies on the plane through `position` at right
  angles to **z**, and each point is cast straight along −**z** onto the model,
  to the first surface it meets. `widthMm` and `heightMm` are measured on
  that plane. Surfaces facing more than `wrapDeg` degrees away from **z** get
  no colour.
- **`wrap`**: the image is laid on the surface like vinyl. Its horizontal
  centre line follows the straightest path along the surface from `position`
  in direction **x**, and each column follows the straightest path from that
  line in direction **y**. `widthMm` and `heightMm` are measured along the
  surface. On surfaces that unroll flat (cylinders, cones, folded box faces)
  this is exact. On others, tools may differ slightly: Spoolmark's
  implementation (`stickerWrap.ts`) is the reference. With `noWrapBack`, the
  sticker stops where the surface turns more than 90° away from **z**.

The image is then printed as a thin shell over that area:

- **`raise`** (On top): `raiseMm` thick, standing on the surface. Where
  stickers overlap, a later sticker in the `stickers` list stands on the
  earlier ones.
- **`inset`** (Flush): `insetMm` deep, sunk into the model with its top
  level with the surface. Flush stickers never stand on other stickers;
  where two overlap, the later one wins.

## The project object

The top level of `project.json`. Only `format`, `version`, `filaments` and
`stickers` are required. Any other field may be left out, and reads as its
default. The same holds for filaments and stickers below: a field without
"required" may be left out.

| Field | Type | Notes |
| --- | --- | --- |
| `format`, `version` | string | See [Versions](#versions-and-compatibility). |
| `slicerTarget` | `"orca"`, `"bambu"`, `"snapmaker"` or `"prusa"` | The 3MF target. Default `"orca"`. |
| `baseFilamentId` | string or `null` | The object filament (the model's own colour), by filament `id`. If it doesn't match a filament, the first filament is used. |
| `filaments` | `Filament[]` | Required (may be empty). See [Filaments](#filaments). |
| `stickers` | `Sticker[]` | Required (may be empty). Listed bottom to top. See [Stickers](#stickers). |
| `modelName` | string or `null` | The original model file name. It decides how the model is read (by extension, STL if unknown). |
| `modelFile` | file ref | The model. Missing when the project has none. |
| `printUp` | `[x, y, z]` or `null` | The direction that faces up when printed. Normalised on open. `null`, missing or zero length means the file's +Z. |
| `modelScale` | number | Model scale, clamped to 0.01 … 100. Written only when it isn't 1. Positions and sizes are at this scale. |
| `layerHeightMm` | number | The slicer layer height mixes are matched for, clamped to 0.04 … 0.6 mm. Missing keeps the height already in use in the app. |
| `mixSublayers` | boolean | Two passes per layer for mixes (Orca's "Mixed color sublayer"). Missing keeps the setting already in use. |
| `extensions` | object | Other tools' data. See [Extensions](#extensions). |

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

A [filament library file](filament-library.md) holds a list of these
entries, and Spoolmark's **My filaments** exports and imports one.

The app keeps between 2 and 16 filaments (`limits.ts`). When a project has
fewer it adds starter filaments, and when it has more it keeps the first 16.
An empty list opens with the starter filaments.

### Stickers

A sticker is dropped unless it has a string `id`, an image, `position` and
`normal` as three finite numbers (the normal not zero), and `widthMm` and
`heightMm` greater than 0. Every other field may be left out and gets the
default shown here.

Numbers are clamped to the range shown, which is the range of the matching
control in Spoolmark. A setting that is "off" or "none" by default is also off
when it is 0 or less. Whole-number settings (`maxColors`, `smoothing`) are
rounded.

| Field | Type | Default | Notes |
| --- | --- | --- | --- |
| `id` | string | required | |
| `name` | string | `Sticker <n>` | |
| `imageFile` | file ref | required | The image. Text stickers store their rendered image here too, so a tool without the font can still show them. |
| `position` | `[x, y, z]` | required | See [Coordinates and placement](#coordinates-and-placement). |
| `normal` | `[x, y, z]` | required | |
| `up` | `[x, y, z]` | default up | The direction of the image's top. See [Coordinates and placement](#coordinates-and-placement). |
| `widthMm`, `heightMm` | number | required | Size of the image on the model. |
| `mapping` | `"project"` or `"wrap"` | `"project"` | **Project** or **Wrap**. |
| `wrapDeg` | number, 45 … 180 | `110` | Project only: **Edge cut-off**, the steepest surface angle, in degrees, that still gets colour. |
| `noWrapBack` | `true` | off | Wrap only: **Don't wrap to back**. |
| `mode` | `"raise"` or `"inset"` | `"raise"` | `raise` is **On top**, `inset` is **Flush**. Any other value opens as `raise`. |
| `raiseMm` | number, 0.1 … 3 | `0.4` | On top **Thickness**, in mm. Also the thickness colours are matched for. 0 or less reads as the default. |
| `insetMm` | number, 0.2 … 2 | `0.6` | **Flush depth**, in mm. Used only when `mode` is `inset`, but kept either way. |
| `chamferMm` | number, 0 … 3 | none | **Chamfer**: bevel width along the outline, in mm. |
| `levelTop` | `true` | off | Level top: build up a riser so the top is flat over stickers below. |
| `maxColors` | whole number, 1 … 32 | `8` | **Mix colours**: most colours the match may use. |
| `cellMm` | number, 0.1 … 2 | `0.4` | **Detail**: the size of one printed colour cell, in mm. (New stickers in Spoolmark start at half the nozzle width; a file without the field reads as 0.4.) |
| `smoothing` | whole number, 0 … 4 | off | **Smoothing** passes. |
| `speckMm2` | number, 0 … 2 | off | **Remove specks**: colour islands smaller than this area (mm²) are merged into their neighbours. |
| `adjust` | `{ brightness?, contrast?, saturation? }` | none | Each −100 … 100. Values are clamped, zeros are dropped, and an all-zero adjust is dropped. |
| `colorPins` | object | none | Colour pins: maps a mix key the automatic match picked to the mix key to print instead. Only string-to-string entries whose two sides differ are kept. |
| `solidFilamentId` | string | none | Print the whole sticker in this one filament. |
| `groupId` | string | none | Stickers with the same id form a group, merged into one part per colour in the 3MF. A group with one sticker is ungrouped on open. |
| `text` | object | none | Text stickers only (see below). Missing means an image sticker. |
| `editor` | `{ hidden?, locked? }` | none | Editing state that doesn't change the print: `hidden: true` (not drawn in the view, but still exported) and `locked: true` (can't be selected or changed). |
| `extensions` | object | none | Other tools' data. See [Extensions](#extensions). |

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

## Example

A minimal `project.json`:

```json
{
  "format": "spoolmark",
  "version": "1.0",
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
      "imageFile": { "path": "images/0.png", "type": "image/png" },
      "position": [0, -12.5, 20],
      "normal": [0, -1, 0],
      "up": [0, 0, 1],
      "widthMm": 30,
      "heightMm": 15,
      "mapping": "project",
      "wrapDeg": 110,
      "mode": "raise",
      "raiseMm": 0.4,
      "maxColors": 8
    }
  ],
  "modelName": "box.stl",
  "modelFile": { "path": "model/box.stl", "type": "model/stl" },
  "printUp": null,
  "layerHeightMm": 0.2,
  "mixSublayers": false
}
```

This is a 30 × 15 mm logo on the front (−Y) face of a Z-up box, upright.
