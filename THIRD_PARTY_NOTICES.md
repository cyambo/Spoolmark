# Third-party notices

Spoolmark itself is MIT-licensed ([LICENSE](LICENSE)). This file records third-party
data and code Spoolmark uses, and the attribution required for each.

## FilamentColors.xyz swatch data

Spoolmark’s filament library browser searches a **bundled compact snapshot** of
FilamentColors swatches (`public/data/filamentcolors-swatches.json`) and may
optionally try the live [FilamentColors.xyz API](https://filamentcolors.xyz/api/).

| | |
| --- | --- |
| **Work** | Measured filament swatch data (names, brands, hex colors, optional TD index) from filamentcolors.xyz |
| **Copyright** | Joe Kaufeld and FilamentColors.xyz contributors |
| **License** | [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/) |
| **Source** | [https://filamentcolors.xyz](https://filamentcolors.xyz) · [About / licensing](https://filamentcolors.xyz/about) |
| **Bundled copy** | [`public/data/filamentcolors-swatches.json`](public/data/filamentcolors-swatches.json) · notice in [`public/data/README.md`](public/data/README.md) |
| **Code (not vendored)** | The FilamentColors *application* source is separately [MIT-licensed](https://github.com/itsthejoker/filamentcolors.xyz); Spoolmark does **not** copy that codebase |

**How Spoolmark complies**

- Attribution is shown in the FilamentColors library UI whenever the picker is open,
  and linked from this notice, `public/data/README.md`, and the README.
- Spoolmark does not imply endorsement by FilamentColors or its maintainers.
- The bundled snapshot redistributes only the compact fields needed for picking
  (id, brand, color name, type, hex, optional TD index) under CC BY 4.0 with
  attribution; no FilamentColors images are redistributed.
- FilamentColors documents Transmission Distance on a **0–100** translucency scale.
  Spoolmark’s mix matching uses **millimetre** TD (HueForge / TD-1 convention). Library
  imports therefore take **color (and name) only**; millimetre TD must be entered
  manually or scanned with a TD-1 / TD-1S.
- Live API use (when enabled) should stay polite: debounce search and prefer the
  bundled snapshot so Spoolmark does not hammer their servers.

Suggested attribution line (also used in-app):

> Swatch data from FilamentColors.xyz (Joe Kaufeld & contributors), licensed CC BY 4.0.

## npm / JavaScript dependencies

Runtime and build dependencies are declared in [`package.json`](package.json) and
locked in [`package-lock.json`](package-lock.json). They are predominantly MIT (and
similar permissive licenses), including React, Three.js, `three-mesh-bvh`,
`manifold-3d`, JSZip, Vite, and TypeScript tooling.

To print a license summary from a checkout:

```bash
npx --yes license-checker --summary
```

Spoolmark does **not** currently redistribute the Open Filament Database, HueForge
community libraries, or other TD catalogues.
