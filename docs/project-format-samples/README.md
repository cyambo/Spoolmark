# Project format samples

Sample `.spoolmark` projects for testing a reader or writer of the
[project format](../project-format.md). Each folder is the inside of one
`.spoolmark` file: zip its contents, with `project.json` at the top of the
zip, to get the file. On macOS or Linux:

```bash
cd docs/project-format-samples/minimal && zip -r ../minimal.spoolmark . -x expected.json
```

Each folder's `expected.json` says what a reader should make of it:

- `validAgainstSchema`: whether `project.json` passes
  [`project-format.schema.json`](../project-format.schema.json). Samples that
  fail it on purpose show what readers do with a file no writer should write.
- `opens`: whether the file opens. When it doesn't, `error` is Spoolmark's
  message.
- `project`: the `project.json` Spoolmark writes when it saves the project
  straight after opening it. Every default is filled in, every number is
  clamped, and every unusable entry is gone, so it shows what the reader
  understood. `entries` lists the files in that zip. Numbers are rounded to 9
  decimal places.

Spoolmark then fills its filament list to between 2 and 16 filaments, as the
spec's Filaments section says; `project` shows the file as read, before that.

| Sample | What it covers | Schema | Opens |
| --- | --- | --- | --- |
| `minimal` | Only the required fields, a 20 mm cube and one sticker on its top face without `up`. Every other field reads as its default. | ✓ | ✓ |
| `default-up` | Stickers without `up` on the top, front and right faces, and one whose `up` points almost along its normal: the default up in each case. | ✓ | ✓ |
| `wrap` | A **Wrap** sticker round a cylinder with **Don't wrap to back**, a filament with TD, material and brand, and the project settings (`slicerTarget`, `baseFilamentId`, `printUp`, `layerHeightMm`, `mixSublayers`). | ✓ | ✓ |
| `flush` | A version 1.1 file: a **Flush** sticker with every image setting (Edge cut-off, Chamfer, Mix colors, Detail, Smoothing, Remove specks, adjust with sliders new in 1.1, a color pin, locked), a hidden **On top** sticker with Level top in one filament, two images, and `modelScale`. | ✓ | ✓ |
| `relief` | A version 1.2 file: an **On top** sticker with **Relief** (inverted, with a base), one whose relief reads a separate height map (`images/1.png`), and one whose `relief` names a source this reader doesn't know, which drops the whole `relief`. | ✗ | ✓ |
| `text` | A text sticker: its text and font, and the rendered image. | ✓ | ✓ |
| `group` | Two stickers in one group sharing one image, and a group of one, which opens as an ordinary sticker. | ✓ | ✓ |
| `fonts` | A version 1.3 file: a font saved in the project (Sora, under the SIL Open Font License) and a text sticker drawn in it. | ✓ | ✓ |
| `extensions` | Another tool's data at the top level and on a sticker, kept and written back unchanged. | ✓ | ✓ |
| `missing-image` | A sticker whose image isn't in the zip (dropped) and a model ref with no model (the project opens without a model). | ✓ | ✓ |
| `missing-filament` | A `baseFilamentId`, a sticker's `solidFilamentId` and its `colorPins` that name no filament in the file. They are kept as written. The app treats the object filament as the first filament, and ignores the other two (the sticker prints with the automatic match). | ✓ | ✓ |
| `rotated` | A version 1.4 file: the model turned 90° on the bed (`printSpin`). | ✓ | ✓ |
| `drawn` | A version 1.5 file: a text sticker with alignment, letter spacing and an outline, a QR code, a picture pattern limited to a painted area, and color painted on the model. | ✓ | ✓ |
| `view` | A version 1.6 file: the model saved turned, moved and zoomed (`view`). | ✓ | ✓ |
| `loop-fill` | A version 1.6 file: a sticker limited to one side of an edge loop, and color painted on the other side of it. | ✓ | ✓ |
| `color-heights` | A version 1.7 file: a sticker with one color standing lower than its Thickness and one that doesn't print (`colorHeights`). | ✓ | ✓ |
| `unknown-minor` | Version `1.8`, with fields this reader doesn't know at the top level, on a filament and on a sticker. It opens, and they are dropped. | ✓ | ✓ |
| `clamped` | Numbers outside their ranges (clamped, among them a Fade below 0), settings of 0 (off or default), unknown enum values, a color without `#`, a blank text, a filament without a color and stickers with a zero normal or zero width (dropped). | ✗ | ✓ |
| `newer-major` | Version `2.0`: refused, with a message that a newer Spoolmark is needed. | ✗ | ✗ |

The models are made for these samples (a 20 mm cube, and a cylinder 30 mm
across and 40 mm tall, both binary STL) and the images are Spoolmark's test
images. They are under Spoolmark's license; the font in `fonts` is under its own.

`src/lib/projectSchema.test.ts` checks every sample against the schema and
Spoolmark's reader on each test run, and `e2e/files.spec.ts` opens each one in
the app. After an intended change to the reader, rewrite the `expected.json`
files with `UPDATE_SNAPSHOT=1 npx tsx src/lib/projectSchema.test.ts`, and check
the differences make sense.
