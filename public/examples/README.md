# Example gallery

Each example is a saved Spoolmark project plus photos of the real print. The
**Examples…** button in the Model panel lists them; **Open in 3D** loads the
project and pins the photos over the 3D view so the preview can be turned to
match the print.

## Adding an example

1. In Spoolmark, open the model, place the stickers and set up the filaments
   you printed with, then **Save project**. The `.spoolmark` file holds the
   model and sticker images, so it opens on its own. (Older `.spoolmark.json`
   saves work too, but are about three times bigger.)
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
      "description": "One image sticker in colour mode, 4 filaments.",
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
