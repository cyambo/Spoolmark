# Example gallery

Each example is a saved Spoolmark project plus photos of the real print. The
**Examples…** button in the Model panel lists them; **Open in 3D** loads the
project and pins the photos over the 3D view so the preview can be turned to
match the print.

## Adding an example

1. In Spoolmark, open the model, place the stickers and set up the filaments
   you printed with, then **Save project**. The `.spoolmark` file holds the
   model and sticker images, so it opens on its own.
2. Make a folder here named after the example, e.g. `benchy-flag/`, and put the
   project and the photos in it. Keep photos around 1600 px on the long side
   (JPEG or WebP) so the gallery loads quickly.
3. Add an entry to `manifest.json`:

```json
{
  "examples": [
    {
      "id": "benchy-flag",
      "title": "Benchy with a flag",
      "description": "One image sticker in color mode, 4 filaments.",
      "project": "benchy-flag/benchy-flag.spoolmark",
      "photos": [
        { "src": "benchy-flag/front.jpg", "caption": "Front" },
        { "src": "benchy-flag/side.jpg", "caption": "Port side" }
      ],
      "printer": "Bambu Lab X1C · 0.4 mm nozzle · PLA",
      "credit": "Printed by …"
    }
  ]
}
```

`id`, `title` and `project` are required; the rest is optional. Paths are
relative to this folder. The first photo is the gallery card's cover.

`mug-badge` is the demo the first-visit welcome opens (`DEMO_EXAMPLE_ID` in `src/lib/examples.ts`). It has no photos, so it opens without the photo panel. It is a generated mug (`testdata/fixtures/shapes/mug.stl`, scaled 1.4× and turned on its side in the file, so the logo faces up and the project needs no print orientation), one 42 mm logo made from `public/logo.svg` (Flush), the word SPOOLMARK in Sora bold (Flush), and four filaments: cyan, magenta, yellow and white. Keep it clean in the print check (both stickers use a Detail of 0.2 mm, so the Print preview shows fairly smooth edges at a 0.4 mm nozzle without making the first load slow; the logo uses 5 Mix colors, as 6 or 7 leave a color band thinner than a line) and small, because a first visit loads it.
