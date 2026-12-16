# Test prints

Ready-to-open Spoolmark projects for checking a printer, its filaments and Spoolmark's colour
matching on real prints. Open one with **Open project** in the Model panel, check it in the 3D
view, then export the 3MF as usual.

Every project uses a **White, Cyan, Magenta, Yellow** PLA set with White as the object filament,
**Orca** as the slicer and **0.2 mm** layers. Opening a project replaces your filaments with these.
Change them in the Filaments panel to the spools you actually have (or load your saved printer):
the colours re-match straight away. Set **Layer height** under Printer to the one you slice with.

| File | Model | What it tests | What to look for |
| --- | --- | --- | --- |
| `01-colour-swatches` | 100 × 80 × 2 mm plate | 12 hues × 4 tints, matched to your filaments, at 0.4 mm (top) and 1.2 mm (bottom) | How close each printed swatch is to the preview. The 0.4 mm row spans only 2 layers, so it gets pure filaments and 50/50 mixes only; the 1.2 mm row (6 layers) gets finer mixes and stronger colour. Swatches matched to White print nothing, so they show as gaps. |
| `02-detail-ladder` | Plate | Bars, gaps, dots and rings from 0.2 to 2.0 mm, in Magenta | The thinnest bar, gap and dot that come out clean with your nozzle. The print check marks what it expects to fail. Compare it with the print. |
| `03-thickness-ladder` | 70 × 62 × 2 mm plate | One hue band at 0.2, 0.4, 0.6, 0.8 and 1.2 mm | How much White shows through each thickness (TD), and how the mixes get finer as the band gets more layers. Use it to check your filaments' TD values. |
| `04-flush-and-chamfer` | 90 × 50 × 5 mm block | Flush pockets 0.4, 0.8, 1.2 and 2.0 mm deep (cyan); On top badges 1.2 mm high with 0, 0.4, 0.8 and 1.2 mm chamfers (magenta) | Flush tops level with the surface and no gaps at the pocket walls; clean chamfer slopes. The round hole and cross show the edges in every direction. |
| `05-cylinder-wrap` | 40 mm × 50 mm cylinder | A 120 mm Wrap band around a 125.7 mm round cylinder, with a slit every 10 mm (longer every 50 mm) | The band's pointed ends should stop **5.7 mm** apart: Wrap measures along the surface. The slits should be 10 mm apart round the curve. |
| `06-walls-vs-top` | 30 mm cube | The same hue band on the top and on two walls | On the top, a 0.4 mm sticker has 2 layers: coarse mixes. On the walls the shell spans many layers: fine mixes, which can show as thin horizontal stripes. |
| `07-overlap-stack` | 70 × 70 × 2 mm plate | Three thin (0.2 mm) translucent circles, cyan, magenta and yellow, overlapping | Where two overlap, the colours mix by show-through, and all three meet in the middle. Compare each overlap with the preview to check your filaments' TD. |
| `08-benchy` | Benchy | A swatch grid on the cabin roof and a band wrapped along the hull | Stickers on a real model: the roof grid sits on the cabin roof beside the chimney, and the hull band follows the hull's curve. |

The files are built by `scripts/make-test-prints.ts` (`npm run test-prints`): the models with
three.js (Benchy comes from `public/fixtures/`) and the images drawn pixel by pixel, packed with
the app's own project code. Change a print there and rerun it rather than editing the files.

## Credits

`08-benchy` carries 3DBenchy, unmodified, by Creative Tools AB, now NTI Group
(<https://www.3dbenchy.com/>), under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
The other models and every sticker image are made by the script and are under the same licence as Spoolmark.
