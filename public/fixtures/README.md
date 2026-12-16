# Test fixtures

Models and images the tests use (`src/lib/*.test.ts`). They live in `public/`, so they
ship with the site. Every file here must be one we are allowed to redistribute: list
each new one below with its source and licence, and add third-party ones to the
notices generator (`scripts/generate-third-party-notices.mjs`) as well.

| File | What it is | Source | Licence |
|---|---|---|---|
| `benchy.stl` | 3DBenchy, unmodified | Creative Tools AB, now NTI Group: <https://www.3dbenchy.com/> | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `BrainV3.stl` | "Human brain", a brain scan from MRI, unmodified | Jan Vejtasa (@JanVejtasa): <https://www.printables.com/model/230891-human-brain> | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `drip bracvelet.stl` | Drip bracelet | Made for Spoolmark by the project's author | Same as Spoolmark |
| `horror vertical.stl` | Horror relief, vertical | Made for Spoolmark by the project's author | Same as Spoolmark |
| `stickers/*.png` | Small generated test images (solids, stripes, crosses, a checker, a gradient) | Made for Spoolmark | Same as Spoolmark |

`BrainV3.stl` stays under CC BY-SA 4.0 on its own. That licence covers this model only,
not the rest of Spoolmark.
