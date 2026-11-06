# Bundled third-party data

## `filamentcolors-swatches.json`

| | |
| --- | --- |
| **Work** | Compact filament swatch snapshot (id, brand, color name, type, hex, optional TD index) |
| **Source** | [FilamentColors.xyz](https://filamentcolors.xyz) public API |
| **Copyright** | Joe Kaufeld and FilamentColors.xyz contributors |
| **License** | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| **Attribution** | Swatch data from FilamentColors.xyz (Joe Kaufeld & contributors), licensed CC BY 4.0. |

Spoolmark ships this snapshot so the library picker works offline and when
Cloudflare challenges block live browser calls. Transmission Distance values in
the file are FilamentColors’ **0–100** translucency index — Spoolmark does not
treat them as millimetre TD.

See also [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).
