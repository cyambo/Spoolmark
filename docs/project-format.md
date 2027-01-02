# The Spoolmark project file, format 1.7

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

## Related formats

Spoolmark has three file formats, each with its own version, specification and
JSON Schema:

- [Filament library file](filament-library.md): a JSON list of spools (**My filaments**),
  and one spool as an OpenPrintTag file.
- [Settings backup](settings-backup.md): a JSON file of every setting kept in the
  browser.

## Schema and samples

- [`project-format.schema.json`](project-format.schema.json) is a JSON Schema
  (draft 2020-12) for `project.json`. It checks what a writer writes: the
  required fields, the types, the ranges in the tables below and, in a 1.0,
  1.1, 1.2, 1.3, 1.4, 1.5, 1.6 or 1.7 file, that nothing lies outside the format's fields (as of that
  version) and `extensions`. A file of a later 1.x minor version may hold
  fields the schema doesn't know.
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
images/<n>.<ext>    sticker images, relief height maps and pattern pictures, numbered from 0
fonts/<n>.<ext>     font files saved in the project, numbered from 0
```

- The model's entry name is the original file name, with any folder dropped
  and characters other than letters, digits, `.`, `-`, `_` and spaces
  replaced by `_` (`model.stl` if nothing is left). The model is left out if
  the project has none.
- Each distinct image is stored once: stamped copies and group members that
  share an image share one entry. The extension follows the MIME type (`png`,
  `jpg`, `webp`, `gif`, `svg`, otherwise `bin`).
- PNG, JPEG, WebP, GIF, WOFF and WOFF2 are stored uncompressed, because they
  are compressed already. Everything else is deflated.

`project.json` points at the model, images and fonts with **file refs**:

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

### Same project, same bytes

So a file can be identified by its hash, Spoolmark writes a project the same
way every time:

- entries in this order: the model, the images by number, the fonts by
  number, then `project.json`;
- every entry dated 1980-01-01 12:00, not the time of saving;
- `project.json` with the keys of every object sorted, indented by two
  spaces;
- `up` and `printUp` rounded to 9 decimals, and unchanged by another open and
  save.

Saving, opening that file and saving again gives the same bytes. Another
version of Spoolmark may compress or write the same project differently, so a
hash identifies a particular file, not a project across versions. Writers
don't have to do any of this: readers accept entries in any order, with any
date.

### Zips that are refused

Spoolmark refuses a zip with two entries of the same name: another reader
might take the other one, so one file, with one hash, would show different
things. In a 3MF model, names that differ only in case, `\` for `/` or a
leading `/` count as the same. Writers must not repeat an entry name.

A zip can unpack to far more than its own size, so Spoolmark refuses a file
that has more than 10,000 entries, an entry over 512 MiB, or over 1 GiB
unpacked in all. The same limits apply to the XML parts of a 3MF model. A
reader of your own should set limits too. Spoolmark unzips in memory and
never writes entries to disk; a tool that extracts them must refuse names
that lead outside its folder (`..`, a leading `/`).

## Versions and compatibility

`project.json` starts with:

| Field | Value |
| --- | --- |
| `format` | `"spoolmark"`. Required: anything else is not a Spoolmark project. |
| `version` | `"1.7"`: the format version, `"<major>.<minor>"`. Required. |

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
| 1.1 | `adjust` gains `exposure`, `highlights`, `shadows`, `blackPoint`, `fade`, `vibrance`, `warmth` and `tint` (the Edit image dialog's sliders). A 1.0 reader opens the file and ignores them, so the image's colors read as if those sliders were at 0. |
| 1.2 | New sticker field `relief`: an On top sticker's height follows the image's brightness. A 1.1 reader opens the file and ignores it, so the sticker reads as flat at its `raiseMm`. |
| 1.3 | New project field `fonts`: font files saved in the project. A 1.2 reader opens the file and ignores them, and drops them when it saves; text stickers keep their rendered image and their text. |
| 1.4 | New project field `printSpin`: the model's rotation on the bed. A 1.3 reader opens the file and ignores it, so the model exports unturned, and drops it when it saves. |
| 1.5 | New project field `paint` (color painted on the model), new sticker fields `qr`, `pattern` and `area`, and `text` gains `align`, `letterSpacing` and `outline`. A 1.4 reader opens the file and ignores them: stickers keep their stored image, a sticker with a painted area prints whole, the model's paint is not shown or exported, and all of it is dropped when it saves. |
| 1.6 | New project field `view`: how the model was turned and zoomed on screen. A paint step can also be a loop fill (`loopEdge`), in a sticker's `area` and the project's `paint`. A 1.5 reader ignores both: the model is seen from above, a sticker limited only by loop fills prints whole and their color on the model is not shown or exported, and all of it is dropped when it saves. |
| 1.7 | New sticker field `colorHeights`: single colors stand lower than `raiseMm`, or don't print. A paint step in the project's `paint` can be a `pattern` over the whole model. A 1.6 reader ignores both: every color prints at `raiseMm`, the pattern is not shown or exported, and both are dropped when it saves. |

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

Every position and length is in millimeters, in the **model space**
described below, scaled about its origin by `modelScale`. STL and 3MF are
Z-up and OBJ is Y-up, but the format doesn't depend on that: directions are
plain vectors in that space.

### Model space

A project has one model, and stickers are placed on it as a single mesh. A
model file holding several objects or parts is merged into that one mesh,
and its coordinates are the merged mesh's. A reader must merge the same way,
or stickers land in the wrong place. `src/lib/loadModelGeometry.ts` and
`src/lib/load3mf.ts` are the reference.

- **STL:** the triangles as written, taken to be in millimeters.
- **OBJ:** every mesh in the file, taken to be in millimeters. Groups and
  objects are merged as they are; OBJ has no transforms.
- **3MF:** every printable build item of the root model part (the one
  `_rels/.rels` names, else `3D/3dmodel.model`), in build coordinates:
  - each component's transform, then its build item's transform, is applied,
    following components into other model parts (the production
    extension's `p:path`);
  - the root model's `unit` converts to millimeters (`micron`, `millimeter`,
    `centimeter`, `inch`, `foot`, `meter`; missing or unknown is
    millimeters);
  - left out: build items with `printable="0"`, objects of type `support`,
    `solidsupport` or `other`, and volumes a slicer project marks as not
    printing. Those are Bambu Studio / OrcaSlicer parts whose `subtype` in
    `Metadata/model_settings.config` isn't `normal_part`, and PrusaSlicer
    volumes in `Metadata/Slic3r_PE_model.config` with `modifier` `1` or a
    `volume_type` other than `ModelPart`.
  - Colors, materials, textures and paint are ignored: the model prints in
    the object filament.

The model space doesn't move when the model is printed: `printUp`,
`printSpin` and the placement on the bed are applied on export, not stored in the coordinates.

Several objects, each with its own stickers, filament and orientation, are a
planned feature. They will come as optional fields in a later minor version,
with a missing field meaning the single merged model above, so files written
now keep their meaning.

Each sticker is placed by three vectors:

- `position`: the point on the model where the sticker's center sits.
- `normal`: the direction the sticker faces, out of the surface. Needs not be
  unit length, but must not be zero.
- `up`: the direction the top edge of the image points, across the surface.
  Writers write a unit vector at right angles to `normal`. Readers normalize
  it, take away its part along **z** (below) and normalize what is left. If
  `up` is missing, or what is left is shorter than 0.1 (it is within about 6°
  of `normal`), the **default up** is used instead:
  - **r** = (0, 1, 0), or (1, 0, 0) when |**z**.y| ≥ 0.9;
  - **x₀** = **r** × **z**, normalized;
  - default up = **z** × **x₀**.

  This is the file's +Y projected onto the surface, except on faces that
  point almost along ±Y. Writers should always write `up`: the default is
  there so every reader places a file without it the same way.

From these, the sticker's frame is: **z** = `normal` (normalized), **y** = `up`
(as projected), **x** = **y** × **z**. Looking at the sticker from outside the
model (against **z**), **x** points right and **y** points up, and the image
reads the right way round: its left edge is at −**x**, its right edge at +**x**,
its top row at +**y**. The image is `widthMm` wide along **x** and `heightMm`
tall along **y**, centered on `position`.

How the image reaches the surface depends on `mapping`:

- **`project`**: the image lies on the plane through `position` at right
  angles to **z**, and each point is cast straight along −**z** onto the model,
  to the first surface it meets. `widthMm` and `heightMm` are measured on
  that plane. Surfaces facing more than `wrapDeg` degrees away from **z** get
  no color. Spoolmark also carries the color down a deep groove from its rim.
- **`wrap`**: the image is laid on the surface like vinyl. Its horizontal
  center line follows the straightest path along the surface from `position`
  in direction **x**, and each column follows the straightest path from that
  line in direction **y**. `widthMm` and `heightMm` are measured along the
  surface. On surfaces that unroll flat (cylinders, cones, folded box faces)
  this is exact. On others, tools may differ slightly: Spoolmark's
  implementation (`stickerWrap.ts`) is the reference: where those paths would
  tear the image apart, as on a bumpy surface, it instead grows the sheet
  outward from `position`, keeping neighboring points together, or flattens the
  whole patch of surface under the image. An opening in a flat
  or curved surface, more than 3 mm deep and with a sharp rim, is spanned: the paths run straight across it,
  the image over it gets no color, and they carry on beyond. With
  `noWrapBack`, the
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
| `baseFilamentId` | string or `null` | The object filament (the model's own color), by filament `id`. If it doesn't match a filament, the first filament is used. |
| `filaments` | `Filament[]` | Required (may be empty). See [Filaments](#filaments). |
| `stickers` | `Sticker[]` | Required (may be empty). Listed bottom to top. See [Stickers](#stickers). |
| `fonts` | `Font[]` | Font files saved in the project (see [Fonts](#fonts)). Left out when there are none. New in 1.3. |
| `modelName` | string or `null` | The original model file name. It decides how the model is read (by extension, STL if unknown). |
| `modelFile` | file ref | The model. Missing when the project has none. |
| `printUp` | `[x, y, z]` or `null` | The direction that faces up when printed. Normalized on open. `null`, missing or zero length means the file's +Z. |
| `printSpin` | number | Degrees the model is turned on the bed about the up direction, after `printUp` is turned to +Z; positive is counterclockwise seen from above. Values outside −180 … 180 are wrapped into it. Missing means 0. Written only when it isn't 0. New in 1.4. |
| `paint` | `ModelDab[]` | Color painted on the model (see [Painting](#painting)). Missing means none. New in 1.5. |
| `view` | `{ rotation, pan?, zoom? }` | How the model was turned, moved and zoomed on screen when it was saved, and how it opens. Display only: it changes nothing that prints. `rotation` is a unit quaternion `[x, y, z, w]` turning the model from display space (+X right, +Y top, +Z front; a Z-up file's +Z is display +Y) into the scene, which a fixed camera at (0, 40, 140) views looking at the origin. `pan` moves the model in scene units (default none); `zoom` is 0.15 … 12 (default 1). Missing means the top view. New in 1.6. |
| `modelScale` | number | Model scale, clamped to 0.01 … 100. Written only when it isn't 1. Positions and sizes are at this scale. |
| `layerHeightMm` | number | The slicer layer height mixes are matched for, clamped to 0.04 … 0.6 mm. Missing keeps the height already in use in the app. |
| `mixSublayers` | boolean | Two passes per layer for mixes (Orca's "Mixed color sublayer"). Missing keeps the setting already in use. Ignored when `slicerTarget` is `"snapmaker"`, which gives each mix filament whole layers. |
| `extensions` | object | Other tools' data. See [Extensions](#extensions). |

### Not in the file

Settings of the app and the machine, rather than of the project, stay in the
browser and are not in the file: the selected printer and its nozzle, saved
printers, My filaments, the theme and the layout. The nozzle only sets the
**Detail** of new stickers (which is stored per sticker, as `cellMm`) and the
print check, so it doesn't change how a project matches or exports. See
[settings-backup.md](settings-backup.md) for how those settings move between
browsers.

### Filaments

Each entry in `filaments`:

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Stable id that stickers refer to. A missing or duplicate id is replaced with a new random one. |
| `name` | string | Default `Filament <n>`. |
| `color` | string | Hex `#RRGGBB` or `#RGB`, with or without `#`. Stored as `#RRGGBB` in upper case. **An entry without a valid color is dropped.** |
| `source` | `"manual"`, `"td1s"` or `"filamentcolors"` | Where the filament came from. Default `"manual"`. |
| `td` | number > 0 | Transmission distance (mm), used for color matching. Optional. |
| `tdApprox` | `true` | The TD came from a library, not a reading of this spool. Kept only when `td` is present. |
| `libraryId` | number | FilamentColors.xyz swatch id. Optional. |
| `libraryUrl` | string | FilamentColors.xyz swatch URL. Optional. |
| `material` | string | "PLA", "Silk PLA", "PETG-CF" and so on. Missing means PLA. |
| `brand` | string | Missing means Generic. |

A [filament library file](filament-library.md) holds a list of these
entries, and Spoolmark's **My filaments** exports and imports one.

The format itself puts no minimum on `filaments`: an empty list, or one
holding a single filament, is valid, and so is a file with only a model and
settings. The 2 to 16 range is a rule of the Spoolmark app (`limits.ts`),
applied when it opens a project:

- With fewer than 2 filaments, it adds starter filaments (with new ids) up to
  2. An empty list opens with 3 starter filaments.
- With more than 16, it keeps the first 16.

The added filaments are not in the file you opened. They are written the next
time the project is saved, so a tool that wants a file to stay exactly as it
wrote it should not expect it back unchanged from Spoolmark. Stickers and
`baseFilamentId` that name a filament must name one in the file's own list.

### Fonts

Each entry in `fonts`:

| Field | Type | Notes |
| --- | --- | --- |
| `name` | string, required | The name the font is listed under, unique in the project: at most 80 characters, none of `\"` `'` `\\` `;` `{` `}` `<` `>`. |
| `fontFile` | file ref, required | A TTF, OTF, WOFF or WOFF2 file, with `type` `font/ttf`, `font/otf`, `font/woff` or `font/woff2`. |

An entry with no usable name, the name of an earlier entry, or no file in the
zip is dropped. A text sticker drawn in a project font has `fontSource`
`"upload"` and the font's `name` as its `fontName`.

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
| `id` | string | required | A repeated or empty id is replaced with a new random one. |
| `name` | string | `Sticker <n>` | |
| `imageFile` | file ref | required | The image. Text stickers store their rendered image here too, so a tool without the font can still show them. |
| `position` | `[x, y, z]` | required | See [Coordinates and placement](#coordinates-and-placement). |
| `normal` | `[x, y, z]` | required | |
| `up` | `[x, y, z]` | default up | The direction of the image's top. See [Coordinates and placement](#coordinates-and-placement). |
| `widthMm`, `heightMm` | number | required | Size of the image on the model. |
| `mapping` | `"project"` or `"wrap"` | `"project"` | **Project** or **Wrap**. |
| `wrapDeg` | number, 45 … 180 | `110` | Project only: **Edge cut-off**, the steepest surface angle, in degrees, that still gets color. |
| `noWrapBack` | `true` | off | Wrap only: **Don't wrap to back**. |
| `mode` | `"raise"` or `"inset"` | `"raise"` | `raise` is **On top**, `inset` is **Flush**. Any other value opens as `raise`. |
| `raiseMm` | number, 0.1 … 3 | `0.4` | On top **Thickness**, in mm. Also the thickness colors are matched for. 0 or less reads as the default. |
| `insetMm` | number, 0.2 … 2 | `0.6` | **Flush depth**, in mm. Used only when `mode` is `inset`, but kept either way. |
| `chamferMm` | number, 0 … 3 | none | **Chamfer**: bevel width along the outline, in mm. |
| `relief` | `{ source, imageFile?, invert?, baseMm? }` | none | **Relief** (On top only; a Flush sticker ignores it). The sticker's top follows a grayscale map instead of one flat height: white stands at `raiseMm`, black at `baseMm`. `source` is `"luminance"` (the sticker's own brightness, after the `adjust` sliders and `smoothing`) or `"image"` (a separate grayscale image: `imageFile`, a file ref like the sticker's, stretched over the sticker's whole width and height; clear pixels count as black). Any other source, or `"image"` without a readable `imageFile`, drops the whole `relief`. `invert: true` makes dark high. `baseMm`: number, 0.05 … 3, default `0.2`, kept at least 0.05 mm under `raiseMm` when read. New in 1.2. |
| `levelTop` | `true` | off | Level top: build up a riser so the top is flat over stickers below. |
| `maxColors` | whole number, 1 … 32 | `8` | **Mix colors**: most colors the match may use. |
| `cellMm` | number, 0.1 … 2 | `0.4` | **Detail**: the size of one printed color cell, in mm. (New stickers in Spoolmark start at half the nozzle width; a file without the field reads as 0.4.) |
| `smoothing` | whole number, 0 … 4 | off | **Smoothing** passes. |
| `speckMm2` | number, 0 … 2 | off | **Remove specks**: color islands smaller than this area (mm²) are merged into their neighbors. |
| `adjust` | `{ exposure?, brightness?, contrast?, highlights?, shadows?, blackPoint?, fade?, saturation?, vibrance?, warmth?, tint? }` | none | The Edit image sliders, applied to the image's colors before the match (see [Image adjustments](#image-adjustments)). Each −100 … 100, except `fade`, 0 … 100. Values are rounded and clamped, zeros are dropped, and an all-zero adjust is dropped. All but `brightness`, `contrast` and `saturation` are new in 1.1. |
| `colorPins` | object | none | Color pins: maps a mix key the automatic match picked to the mix key to print instead. Only string-to-string entries whose two sides differ are kept. |
| `colorHeights` | `{ matchMm, byColor }` | none | Heights of single colors. `byColor` maps the mix key the automatic match picked (as `colorPins`) to a height in mm, 0 … 3: at `0` the color doesn't print and the model shows there; below `raiseMm` it stands that high (at least 0.2 mm), its top sloping to its neighbors across one cell. A Flush sticker, or one with `relief`, only skips. `matchMm` (above 0, up to 3) is the thickness colors are still matched at, the sticker's when the first height was set; the smaller of it and `raiseMm` is used, and a missing one reads as 3. Ignored with `solidFilamentId`. New in 1.7. |
| `solidFilamentId` | string | none | Print the whole sticker in this one filament, by filament `id`. If no filament has that id, it is ignored and the sticker prints with the automatic match, as if the field were missing. The sticker is kept and the id is written back on save. |
| `groupId` | string | none | Stickers with the same id form a group: they are selected together, and merged into one part per color in the 3MF. Any stickers can share a group, and each keeps its own settings and image. A group with one sticker is ungrouped on open. |
| `text` | object | none | Text stickers only (see below). Missing means an image sticker. |
| `qr` | object | none | QR code stickers only (see below). New in 1.5. |
| `pattern` | object | none | Pattern stickers only (see below). New in 1.5. |
| `area` | `PaintDab[]` | none | The painted area the sticker is limited to (see [Painted area](#painted-area)). New in 1.5. |
| `editor` | `{ hidden?, locked? }` | none | Editing state that doesn't change the print: `hidden: true` (not drawn in the view, but still exported) and `locked: true` (can't be selected or changed). |
| `extensions` | object | none | Other tools' data. See [Extensions](#extensions). |

A **mix key** names a color by its recipe, using filament ids rather than slot
numbers so it survives reordering: each component written as `<filament
id>:<ratio to 4 decimals>`, sorted, and joined with `|` (for example
`a1b2:0.5000|c3d4:0.5000`). See `mixKey` in `src/lib/colorPins.ts`. A pin is
ignored once one of its filaments is gone.

**`text`** keeps what a text sticker was drawn from, so it can be edited:

| Field | Type | Notes |
| --- | --- | --- |
| `text` | string | Must not be blank, or the whole `text` object is dropped. |
| `color` | string | Hex color. Default `#1A1A1A`. |
| `bold` | boolean | Default `true`. |
| `fontSource` | `"builtin"`, `"system"`, `"google"` or `"upload"` | Required. |
| `fontName` | string | Required. The built-in font's label, the font family name, or the name of one of the project's [fonts](#fonts). |
| `align` | `"center"` or `"right"` | How lines line up. Missing means left. New in 1.5. |
| `letterSpacing` | number, −5 … 50 | Extra space between letters, in percent of the font size. Default 0. New in 1.5. |
| `outline` | `{ color?, width }` | A line round the letters; `width` 1 … 15, in percent of the font size; `color` defaults to `#FFFFFF`. New in 1.5. |

The stored image is always what prints: a reader need not draw `text`, `qr`
or `pattern` itself. They are what Spoolmark redraws the image from.

**`qr`** (new in 1.5):

| Field | Type | Notes |
| --- | --- | --- |
| `text` | string | Required and not empty, or the whole `qr` object is dropped. Encoded as UTF-8 bytes. |
| `level` | `"L"`, `"M"`, `"Q"` or `"H"` | Error correction. Default `"M"`. |
| `color` | string | Hex color of the squares. Default `#000000`. |
| `background` | string | Hex color behind them. Default `#FFFFFF`. |

The image has a margin of 4 blank squares on each side.

**`pattern`** (new in 1.5):

| Field | Type | Notes |
| --- | --- | --- |
| `kind` | `"stripes"`, `"checker"`, `"dots"`, `"hexagons"`, `"carbon"`, `"knurl"`, `"wood"` or `"image"` | Required; any other drops the whole `pattern`. |
| `tileMm` | number, 1 … 100 | Size of one repeat (an `image` repeat's width). Default 4. |
| `angle` | number, −180 … 180 | Turn inside the sticker, in degrees. Default 0. |
| `color` | string | Hex color of the marks. Default `#000000`. Unused by `image`. |
| `background` | string or `null` | Hex color between the marks; `null` or missing leaves the model showing. |
| `tileFile` | file ref | `image` only, and required there: the picture that repeats. Without it the whole `pattern` is dropped. |

### Painting

Paint is a list of steps in model coordinates (the same as `position`), applied
in order, so a later step wins where two meet. A step is one of:

- **A brush dab**, `{ "center": [x, y, z], "radiusMm": r }`: the points of the
  model within `r` of `center`.
- **A fill**, `{ "center": [x, y, z], "fillDeg": a }`: starting at the triangle
  nearest `center`, every triangle reached across shared edges whose two face
  normals differ by at most `a` degrees (1 … 90). Vertices at the same place
  count as one.
- **A loop fill** (new in 1.6),
  `{ "center": [x, y, z], "loopEdge": [[x, y, z], [x, y, z]] }`: one side of a
  closed loop of edges, the side `center` is on.

Any of them takes `"erase": true`, which removes paint instead of adding it. A
step without a `center`, or with no `loopEdge`, positive `radiusMm` or
`fillDeg`, is dropped. `loopEdge` wins over `fillDeg`, and `fillDeg` over
`radiusMm`.

#### Loop fills

`loopEdge` holds the two ends of one mesh edge, in the order the triangle on one
side of it winds them. An edge's angle is the angle between its two triangles'
normals (180° for an edge with one triangle). With `A` the angle of `loopEdge`,
try `t = 0.7 A − 0.05`, then `0.4 A − 0.05`, then 0.1 degrees, each at least
0.1, until one works:

1. Take the triangles reached from `loopEdge`'s triangle without crossing an
   edge of angle `t` or more.
2. Their outline is their edges of angle `t` or more with no reached triangle
   across. `loopEdge` must be in it.
3. The loop is the part of the outline joined to `loopEdge` through shared
   vertices.
4. Without crossing the loop, the triangle across `loopEdge` must not be
   reachable from `loopEdge`'s triangle.

The step paints the triangles reached from the one nearest `center` without
crossing the loop. When no `t` works, or the mesh has no such edge, the step
paints nothing. `src/lib/edgeLoop.ts` is the reference.

### Painted area

A sticker's `area` is a list of paint steps. A point of the model is in the
area when the last step covering it is not an `erase` step. The sticker prints
only where its cells' corners are in the area. An empty list is the same as no
field (the whole sticker prints).

The project's `paint` is the color painted on the model itself: the same steps,
each but an `erase` one also naming a filament in `filamentId`. A painting step
without one is dropped. A step naming a filament that isn't in the file is kept
and does nothing. Spoolmark splits triangles along the brush's outline and
writes the colors to the 3MF as the slicer's own color painting.

A step of the project's `paint` can instead be a pattern over the whole model
(new in 1.7): `{ "center": [0, 0, 0], "pattern": { "kind", "sizeMm" },
"filamentId" }`. It covers the points on the pattern's marks, in the same
later-steps-win order; `center` is not used. `sizeMm` is the repeat, 2 … 100.
`kind` is `stripes`, `checker`, `dots` or `camo`; another kind drops the step.
With `s = sizeMm` and a point `(x, y, z)` in model coordinates:

- `stripes`: `t = (x + y + z) / (√3·s) + 0.185`; on a mark when the fractional
  part of `t` is below 0.5.
- `checker`: `c(v) = floor(2v/s + 0.37)`; on a mark when `c(x) + c(y) + c(z)`
  is odd.
- `dots`: balls of radius `0.36 s` at every point `s·(n − 0.185)` and
  `s·(n + 0.5 − 0.185)`, `n` any three whole numbers (a body-centered lattice).
- `camo`: smooth value noise of `(x, y, z) / (0.6 s)`, on a mark above 0.55.
  See `noise` in `src/lib/modelPattern.ts`.


### Image adjustments

`adjust` changes the colors the match reads, never the image file and never
alpha. `adjustPixels` in `src/lib/imageAdjust.ts` is the reference. Each
value is divided by 100, so it runs −1 … 1 (Fade 0 … 1), and with every
channel `v` in 0 … 255:

1. **White balance**, per channel: red × (1 + 0.2 · warmth), green ×
   (1 − 0.2 · tint), blue × (1 − 0.2 · warmth), clamped to 0 … 255.
2. **Tone**, per channel, in this order, clamping to 0 … 255 between steps
   except between 2d and 2e:
   1. Exposure: `255 · ((v / 255)^2.2 · 2^(1.5 · exposure))^(1 / 2.2)`.
   2. Black point `b = 0.2 · blackPoint`: when `b > 0`, `(v − 255b) / (1 − b)`;
      when `b < 0`, `−255b + v · (1 + b)`.
   3. Highlights and shadows, with `x = v / 255`:
      `255 · (x + 0.14 · shadows · 6.75x(1 − x)² + 0.14 · highlights · 6.75x²(1 − x))`.
   4. Brightness: `v + 128 · brightness`.
   5. Contrast: `(v − 128) · k + 128`, with `k = 1 + 2 · contrast` when
      contrast ≥ 0 and `1 + contrast` below.
   6. Fade `f = 0.3 · fade`: `v · (1 − f) + 127.5 · f`.

   The result is rounded and clamped. Steps 1 and 2 together are a table of
   256 entries per channel.
3. **Saturation**: with the pixel's gray `Y = 0.2126R + 0.7152G + 0.0722B`,
   each channel becomes `Y + (c − Y) · (1 + saturation)`.
4. **Vibrance**: the same with `1 + vibrance · (1 − s)`, where `s` is the
   pixel's (max − min) / max, so muted colors change most.

The final channels are rounded and clamped to 0 … 255. Crop, Rotate, Flip and
Drop color in Edit image aren't stored: they change the image itself, so
`imageFile` holds the cropped, turned image with the dropped color
transparent, and `width` and `height` are already its new size. Presets
aren't stored either: they only set the `adjust` values.

## Example

A minimal `project.json`:

```json
{
  "format": "spoolmark",
  "version": "1.7",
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
