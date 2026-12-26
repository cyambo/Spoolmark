# Test fixtures

Models and images the tests use (`src/lib/*.test.ts`). They are kept in the repository
and are not part of the built app. Every file here must be one we are allowed to redistribute: list
each new one below with its source and license, and add third-party ones to the
notices generator (`scripts/generate-third-party-notices.mjs`) as well.

| File | What it is | Source | License |
|---|---|---|---|
| `benchy.stl` | 3DBenchy, unmodified | Creative Tools AB, now NTI Group: <https://www.3dbenchy.com/> | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `All_in_One_3D_Printer_Test.stl` | "Complete 3D Printer test all in one", unmodified. A remix of "All In One 3D Printer test" by majda107 (<https://www.thingiverse.com/thing:2656594>, CC BY); Gabbox3D added a stringing test and text on the bottom | Gabbox3D (@Gabbox3D): <https://www.printables.com/model/112181-complete-3d-printer-test-all-in-one-stress-test-be> | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); original [CC BY](https://creativecommons.org/licenses/) |
| `BrainV3.stl` | "Human brain", a brain scan from MRI, unmodified | Jan Vejtasa (@JanVejtasa): <https://www.printables.com/model/230891-human-brain> | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `drip bracvelet.stl` | Drip bracelet | Made for Spoolmark by the project's author | Same as Spoolmark |
| `horror vertical.stl` | Horror relief, vertical | Made for Spoolmark by the project's author | Same as Spoolmark |
| `shapes/*.stl` | Generated test models: `grooved-sphere`, `fluted-vase`, `mug`, `holed-plate`, `terraces`, `wave-tile`, `saddle`, `torus`, `pen`, `gem`, `undercut-grooves`, `eaves`, `molding`. Built in code by `src/lib/testShapes.ts` (which says what each one tests); rebuild with `npm run fixtures:shapes` | Made for Spoolmark | Same as Spoolmark |
| `models/*.stl` | Procedural test models for the end-to-end and slicer tests: `thin_plate`, `nail`, `gear`, `noisy_sphere`, `open_bowl`, `tiny_cube`, `huge_block`, `overlapping_bodies`, `ribbed_block`. Built in code by `src/lib/testModels.ts` (which says what each one tests); rebuild with `npm run fixtures:models` | Made for Spoolmark | Same as Spoolmark |
| `openprinttag/spec-test-01.bin` … `spec-test-05.bin`, `openprinttag/spec-sample-tag.bin` | OpenPrintTag test tags, unmodified: `tests/encode_decode/*_data.bin` and `docs_src/sample_data/sample_tag.bin` of the OpenPrintTag specification. Read by `src/lib/openPrintTag.test.ts` | Prusa Research a.s.: <https://github.com/OpenPrintTag/openprinttag-specification> | [MIT](https://opensource.org/license/mit) |
| `stickers/*.png` | Small generated test images (solids, stripes, crosses, a checker, a gradient) | Made for Spoolmark | Same as Spoolmark |

`BrainV3.stl` stays under CC BY-SA 4.0 on its own. That license covers this model only,
not the rest of Spoolmark.
