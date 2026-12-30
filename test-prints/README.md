# Test prints

Ready-to-open Spoolmark projects for checking a printer, its filaments and Spoolmark's color
matching on real prints. Open one with **Open project** in the Model panel, check it in the 3D
view, then export the 3MF as usual.

Every project uses a **White, Cyan, Magenta, Yellow** PLA set (the picture prints, 14 to 19, add Black) with White as the object filament,
**Orca** as the slicer and **0.2 mm** layers. Opening a project replaces your filaments with these.
Change them in the Filaments panel to the spools you actually have (or load your saved printer):
the colors re-match straight away. Set **Layer height** under Printer to the one you slice with.

| File | Model | What it tests | What to look for |
| --- | --- | --- | --- |
| `01-colour-swatches` | 100 × 80 × 2 mm plate | 12 hues × 4 tints, matched to your filaments, at 0.4 mm (top) and 1.2 mm (bottom) | How close each printed swatch is to the preview. The 0.4 mm row spans only 2 layers, so it gets pure filaments and 50/50 mixes only; the 1.2 mm row (6 layers) gets finer mixes and stronger color. Swatches matched to White print nothing, so they show as gaps. |
| `02-detail-ladder` | Plate | Bars, gaps, dots and rings from 0.2 to 2.0 mm, in Magenta | The thinnest bar, gap and dot that come out clean with your nozzle. The print check marks what it expects to fail. Compare it with the print. |
| `03-thickness-ladder` | 70 × 62 × 2 mm plate | One hue band at 0.2, 0.4, 0.6, 0.8 and 1.2 mm | How much White shows through each thickness (TD), and how the mixes get finer as the band gets more layers. Use it to check your filaments' TD values. |
| `04-flush-and-chamfer` | 90 × 50 × 5 mm block | Flush pockets 0.4, 0.8, 1.2 and 2.0 mm deep (cyan); On top badges 1.2 mm high with 0, 0.4, 0.8 and 1.2 mm chamfers (magenta) | Flush tops level with the surface and no gaps at the pocket walls; clean chamfer slopes. The round hole and cross show the edges in every direction. |
| `05-cylinder-wrap` | 40 mm × 50 mm cylinder | A 120 mm Wrap band around a 125.7 mm round cylinder, with a slit every 10 mm (longer every 50 mm) | The band's pointed ends should stop **5.7 mm** apart: Wrap measures along the surface. The slits should be 10 mm apart round the curve. |
| `06-walls-vs-top` | 30 mm cube | The same hue band on the top and on two walls | On the top, a 0.4 mm sticker has 2 layers: coarse mixes. On the walls the shell spans many layers: fine mixes, which can show as thin horizontal stripes. |
| `07-overlap-stack` | 70 × 70 × 2 mm plate | Three thin (0.2 mm) translucent circles, cyan, magenta and yellow, overlapping | Where two overlap, the colors mix by show-through, and all three meet in the middle. Compare each overlap with the preview to check your filaments' TD. |
| `08-benchy` | Benchy | A swatch grid on the cabin roof and a band wrapped along the hull | Stickers on a real model: the roof grid sits on the cabin roof beside the chimney, and the hull band follows the hull's curve. |
| `09-text-legibility` | 85 × 108 × 3 mm plate | Block letters 2, 3, 4, 5, 6 and 8 mm tall: On top 0.6 mm in Magenta (upper half) and Flush 0.6 mm in Cyan (lower half) | The smallest text you can read, raised and sunk. Strokes are 1/7 of the letter height, so 2 and 3 mm text is under a nozzle line and the print check marks it. |
| `10-dome-project-vs-wrap` | 50 mm dome | A 6 mm grid shot straight down with **Project** (angle limit 60°), and a 5 mm grid laid round the lower side with **Wrap** | Project: the squares stretch toward the rim and the grid stops where the dome turns more than 60° from straight down. Wrap: the squares stay square on the curve. |
| `11-level-top` | 70 × 40 × 2 mm plate | A 0.6 mm hue strip with two 0.8 mm magenta badges lying half over it: the left one stepped, the right one with **Level top** | The left badge steps up where it crosses the strip; the right one has one flat top, built up on a White riser beside the strip. |
| `12-smoothing-and-specks` | 50 × 66 × 2 mm plate | The same grainy gradient with stray specks three times: no Smoothing or Remove specks, Smoothing 2 with the default specks, Smoothing 4 with specks under 2 mm² | How much grain and how many specks survive each setting, against the preview. The raw copy is meant to look noisy and to fail the print check. |
| `13-print-on-side` | 70 × 6 × 34 mm plaque, standing | Six grouped copies of Cyan, Magenta, Yellow and their 50/50 mixes on the big face, with the print orientation set to lay that face up | The 3MF prints the plaque lying down, stickers up, so the mixes blend on a top face instead of striping on a wall. Choose **Default** beside Orientation in the Model panel and the print check warns about mixes on a steep face. |
| `14-the-harbor` | 130 × 88 × 2 mm plaque | A real picture: *The Harbor*, a 1943 painting by Josef Presser, 120 × 77.5 mm at 1.2 mm with up to 16 colors. This one adds a **Black** spool to the set | How a busy, dark painting matches: the cranes' yellows, the reds and the navy shadows against the preview, and how much fine brushwork survives at 0.4 mm. Take Black out in the Filaments panel to see why it's there: Cyan, Magenta and Yellow over White can't reach the darks, so the whole picture turns magenta. |
| `15-the-harbor-cylinder` | 50 mm × 70 mm cylinder | The same painting, 100 mm wide, upright, with **Wrap** about two thirds of the way round | Curved one way: the picture should keep its proportions round the curve, with nothing stretched toward its sides. On a wall the mixes alternate layer by layer, so expect fine horizontal stripes, and the print check warns about them (see `06`). |
| `16-the-harbor-dome` | 60 mm dome | The same painting, 45 mm wide, with **Wrap** on the side of the dome, 40° up | Curved both ways: a flat picture can't lie on a dome without stretching, so its edges bow, most at the corners. The middle should stay true to the preview. The top has few layers and the sides many, so the mixes get finer from top to bottom. |
| `17-the-great-wave` | 130 × 91 × 2 mm plaque | A woodblock print: *The Great Wave* by Hokusai, 120 × 81 mm at 1.2 mm with up to 16 colors, color-corrected so the paper is white. Adds **Black** | How deep blue matches (Cyan, Magenta and Black), the graded gray behind Mount Fuji, and how much of the foam's claws and spray survives at 0.4 mm. The sky and foam match White. The sky reaches the edge, so it prints nothing and the wave stands up from the plaque; foam enclosed by the wave prints in White at full height, so the wave's top stays flat. The pale blue in the troughs is a known weak spot: the preview gives it White or gray rather than a light Cyan mix. |
| `18-the-great-wave-cylinder` | 50 mm × 70 mm cylinder | The same print, 100 mm wide, with **Wrap** round the cylinder | As `15`: the wave should keep its shape round the curve; expect fine stripes in the mixes on the wall. |
| `19-the-great-wave-dome` | 60 mm dome | The same print, 45 mm wide, with **Wrap** on the side of the dome, 40° up | As `16`: the edges bow where Wrap bends the picture. The wave's raised outline against the dropped sky shows the bend clearly. |

The files are built by `scripts/make-test-prints.ts` (`npm run test-prints`): the models with
three.js (Benchy comes from `testdata/fixtures/`) and the images drawn pixel by pixel (the paintings and prints come from `images/`), packed with
the app's own project code. Change a print there and rerun it rather than editing the files.

## Dithering experiment

`dither/` compares Spoolmark's posterized colors (without Smoothing or Remove specks) with
Floyd-Steinberg dithering, which Spoolmark itself can't do. Open a `-orca` or `-bambu` 3MF in that
slicer. The set is the picture prints' White, Cyan, Magenta, Yellow and Black PLA, Flush 0.8 mm.
One black square marks the posterized column, two mark the dithered one.

- `dither-top` (92 x 48 x 2 mm, lying flat): few filament changes.
- `dither-wall` (standing): the same on a wall, where mixes stripe. It takes several hundred changes.

`npx tsx scripts/make-dither-test.ts` rebuilds them.

## Credits

`08-benchy` carries 3DBenchy, unmodified, by Creative Tools AB, now NTI Group
(<https://www.3dbenchy.com/>), under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
`14-the-harbor`, `15-the-harbor-cylinder`, `16-the-harbor-dome` and `dither/` carry *The Harbor* (about 1943, oil on wood) by Josef Presser (American, born Poland, 1907–1967):
The Metropolitan Museum of Art, Gift of Pennsylvania W. P. A., 1943, accession number 43.46.2
(<https://www.metmuseum.org/art/collection/search/488108>). The Met's Open Access programme makes the
image public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). `images/the-harbor.jpg` is the Met's photograph
cropped inside the frame and scaled to 1200 px wide; the script reads it from there.

`17-the-great-wave`, `18-the-great-wave-cylinder` and `19-the-great-wave-dome` carry *Under the Wave off Kanagawa
(Kanagawa oki nami ura)*, or *The Great Wave*, from the series *Thirty-six Views of Mount Fuji* (about 1830–32,
woodblock print) by Katsushika Hokusai (Japanese, 1760–1849): The Metropolitan Museum of Art, The Howard Mansfield
Collection, Purchase, Rogers Fund, 1936, accession number JP2569
(<https://www.metmuseum.org/art/collection/search/39799>), public domain under the Met's Open Access programme
([CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)). `images/the-great-wave.jpg` is the Met's photograph
cropped inside the sheet, scaled to 1400 px wide and color-corrected so the aged paper reads as white.

The other models and every other sticker image are made by the script and are under the same license as Spoolmark.
