# Bundled third-party data

## `filamentcolors-swatches.json`

| | |
| --- | --- |
| **Work** | Compact filament swatch snapshot (id, brand, color name, type, hex, optional TD in mm) |
| **Source** | [FilamentColors.xyz](https://filamentcolors.xyz) public API |
| **Copyright** | Joe Kaufeld and FilamentColors.xyz contributors |
| **License** | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| **Attribution** | Swatch data from FilamentColors.xyz (Joe Kaufeld & contributors), licensed CC BY 4.0. |

Spoolmark ships this snapshot so the library picker works offline. The app
only reads this file — it never calls the FilamentColors API from the browser.
Opening an older project fills in library TD from it for FilamentColors
filaments that were saved without one.

`td` is FilamentColors’ transmission distance in **millimetres** on the
HueForge / TD-1 scale (blacks ≈ 0.3, typical opaque PLA 1–6, translucents 10+,
clears clamped at 100). It was measured on the contributor’s spool, so Spoolmark
imports it as an **approximate** TD (`tdApprox`, shown as `~`) that a TD-1 scan
or a typed value replaces. Snapshots made before this change named the same
value `tdIndex`; the loader still accepts it.

### Refreshing

```bash
npm run data:filamentcolors            # fetch + write
npm run data:filamentcolors -- --dry-run
```

The script (`scripts/update-filamentcolors-snapshot.ts`) pages the public API
one request at a time with a 1 s pause, reuses the app’s swatch parser, and
refuses to overwrite this file if the API returns HTML (a Cloudflare challenge)
or fewer than 80% of the current swatch count (`--force` overrides). Keep the
attribution fields it writes.

## `tigertag-ids.json`

| | |
| --- | --- |
| **Work** | Names for the material, brand and aspect ids a TigerTag spool tag carries (id → name only) |
| **Source** | [TigerTag reference registry](https://github.com/TigerTag-Project/TigerTag-RFID-Guide/tree/main/database) (`id_material.json`, `id_brand.json`, `id_aspect.json`) |
| **Copyright** | TigerSystem; released into the public domain |
| **License** | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |

**Scan tag…** in My filaments reads this file when it scans a TigerTag, so a
tag's ids show as "Rosa3D", "PLA" and "Silk". The app never calls TigerTag's
API. Brand logos are not part of the snapshot.

```bash
npm run data:tigertag                 # fetch + write
npm run data:tigertag -- --dry-run
npm run data:tigertag -- --from ../TigerTag-RFID-Guide/database
```

See also [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).
