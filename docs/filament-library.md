# Filament library files, format 1.0, and OpenPrintTag

**My filaments** keeps a user's own spools in the browser. It moves in and
out of Spoolmark two ways:

- **Export…** and **Import…** read and write the whole list as a **filament
  library file**, a JSON file specified here.
- **⤓** next to a spool writes that one spool as an **OpenPrintTag** file,
  the data of an NFC tag on the spool, and **Import…** reads one back. The
  last section says how Spoolmark's fields map onto the tag.

The code is the reference implementation: `src/lib/filamentLibrary.ts` (the
library file, and telling the two kinds apart on import) and
`src/lib/openPrintTag.ts` (OpenPrintTag). Keep this page in step with them.

## Related formats

Spoolmark has three file formats, each with its own version, specification and
JSON Schema:

- [Project file](project-format.md): a `.spoolmark` zip holding the model, images and
  stickers, with the filaments they use.
- [Settings backup](settings-backup.md): a JSON file of every setting kept in the
  browser.

## The library file

A JSON object (UTF-8, MIME type `application/json`). Spoolmark names it
`my-filaments.json`.

```json
{
  "format": "spoolmark-filaments",
  "version": "1.0",
  "filaments": [
    {
      "id": "5b0c…",
      "name": "Galaxy Black",
      "color": "#3D3E3D",
      "source": "manual",
      "td": 0.3,
      "material": "PLA",
      "brand": "Prusament"
    }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `format` | `"spoolmark-filaments"` | Required: anything else is not a filament library. |
| `version` | `"1.0"` | Required. `"<major>.<minor>"`, versioned as the project format is: a reader opens any minor version of the major versions it knows, ignoring fields it doesn't know, and refuses a newer major version. |
| `filaments` | `Filament[]` | Required (may be empty). The entries, in the user's order. |
| `extensions` | object | Other tools' data, by tool name, as in the project format. Spoolmark merges the entries into its own list on import and doesn't keep a file's extensions. |

Each entry is a filament exactly as the project format defines it (see
[Filaments](project-format.md#filaments): `id`, `name`, `color`, `source`, `td`,
`tdApprox`, `libraryId`, `libraryUrl`, `material`, `brand`), with the same
defaults and checks, and two more rules:

- `name` is required and must not be blank: a library matches spools by
  name, trimmed and ignoring case. An entry without one is skipped. When two
  entries share a name, Spoolmark drops the second if it has the same color,
  TD, material and brand, and otherwise keeps it as "Name (2)".
- `id` names the entry in the file. It is optional, and a reader may give the
  entry its own id: Spoolmark keeps the id it already has for a spool of that
  name, or makes a new one.

On import Spoolmark adds each entry to My filaments, up to 300 spools. A
spool already saved under the same name, or a numbered copy of it, with the
same color, TD, material and brand isn't added again. When the saved spool of
that name differs, Spoolmark asks whether to replace it, keep both (the new
one as "Name (2)") or skip the entry. Files exported by Spoolmark
before this format (`{ "app": "spoolmark", "kind": "my-filaments", "version":
1, "filaments": […] }`, or a bare list of entries) still import.

[`filament-library.schema.json`](filament-library.schema.json) is the JSON
Schema (draft 2020-12) for the file. It takes the filament entry from
[`project-format.schema.json`](project-format.schema.json), so load both. As
with projects, it checks what a writer writes; readers are more forgiving.

## Flipper Zero NFC files

**Import…** also reads the `.nfc` file a Flipper Zero saves for a spool's tag
(`src/lib/flipperNfc.ts`), and adds that spool. The `Device type` line says
what is read: `NTAG/Ultralight` pages (OpenSpool, TigerTag, or an OpenPrintTag
record), the `Data Content` of a `SLIX` or `ISO15693-3` tag (OpenPrintTag), or
`Mifare Classic` blocks (Bambu Lab, when the Flipper could unlock them).
Spoolmark doesn't write these files.

## Other apps' files

**Import…** also reads these (`src/lib/filamentInterchange.ts`). Entries with
the same name from different brands get the brand in front of the name, and an
entry without a single color is left out. At most 300 spools are read.

**HueForge** filament libraries: JSON (`{ "Filaments": [...] }`) or CSV. `Name`,
`Color`, `Type` (material), `Brand` and `Transmissivity` or `TD` are read. When
any entry is `Owned`, only those are read. **Export for HueForge…** writes the
JSON form, every spool `Owned`. A spool without a TD is written with
Spoolmark's estimate and tagged `spoolmark:no-td`, and an approximate TD is
tagged `spoolmark:td-approx`. A spool without a material is written as PLA and
tagged `spoolmark:no-material`, and one picked from FilamentColors keeps its
entry in `spoolmark:library-id=<number>`, so an export reads back unchanged.

**Spoolman** exports of spools or filaments, JSON or CSV: the filament's `name`,
`color_hex`, `material`, `vendor.name` and the extra field `td`. Archived
spools are left out. Spoolman has no import for these, so Spoolmark writes none.

## OpenPrintTag

[OpenPrintTag](https://specs.openprinttag.org) is an open standard (MIT,
from Prusa Research) for the NFC tag on a filament spool. A tag holds an NDEF
message with one record of MIME type `application/vnd.openprinttag`, whose
payload is three CBOR maps with integer keys: a meta section saying where the
other two are, the main section describing the material, and an auxiliary
section that printers update and that holds vendor-specific fields.

### The file

An OpenPrintTag file (`.bin`, `application/octet-stream`) holds the tag's
memory as an NFC-V (ISO 15693) tag holds it, as the standard's own tools
write it: a 4-byte capability container, the NDEF message in an NDEF TLV, and
the terminator `FE`. Spoolmark writes:

- 312 bytes, the size of the standard's test tags (an ICODE SLIX2), growing
  in steps of 8 bytes only if the data doesn't fit;
- one record: the meta section (`{2: aux_region_offset}`), the main section
  right after it, and the auxiliary region at the end of the payload, at
  least 32 bytes and starting on a 4-byte block, with unused bytes zero;
- the main and auxiliary sections as indefinite-length maps with their keys
  in order, numbers as integers or the smallest float within 0.001, as the
  standard's tools do.

Spoolmark reads a tag dump with a 4- or 8-byte capability container and any
other TLVs and NDEF records around the OpenPrintTag record (a URL record
first, as in the standard's test tags), or a bare NDEF message. It reads the sections
wherever the meta section puts them, takes their keys in any order, and
skips keys it doesn't use.

### Fields

What Spoolmark writes into the main section, and reads back:

| Spoolmark | OpenPrintTag (main section) | Notes |
| --- | --- | --- |
| — | `material_class` (8) | Always `FFF` (0). A tag for resin (`SLA`) is refused. |
| `material` | `material_type` (9) | The type whose abbreviation the material is (`PETG`, `PA12`), else the base Spoolmark finds in it (`Silk PLA` → `PLA`, `PETG-CF` → `PETG`). A missing material is PLA; a material with no base Spoolmark knows (`Wood`, `Nylon`) has no type. |
| `material` | `material_abbreviation` (52) | The material when it isn't the type's abbreviation and fits in 7 bytes (`PETG-CF`). |
| `material` | `tags` (28) | `silk`, `matte` or `glitter` when the material says so. Not read. |
| `name` | `material_name` (10) | Cut to 63 bytes of UTF-8. |
| `brand` | `brand_name` (11) | Cut to 31 bytes. |
| `color` | `primary_color` (19) | 3 bytes, RGB. |
| `td` | `transmission_distance` (27) | Both are HueForge TD. Read to 3 decimals. |

Reading a tag Spoolmark didn't write:

- **Color:** `primary_color` (its alpha is ignored), else
  `primary_color_lab` (59) converted to sRGB, else `secondary_color_0` (20).
  A tag with none of them (a multicolor filament) is refused.
- **Material:** `material_abbreviation`, else the abbreviation of
  `material_type`.
- **Name:** `material_name`, else the brand and material together.
- `source` is `manual`, and every other field (temperatures, weights, the
  spool's size…) is ignored.

What the standard has no field for goes in Spoolmark's vendor-specific fields,
in the auxiliary section's general purpose range (65400–65534), with
`general_purpose_range_user` (2) set to `Spoolmrk` as the standard asks. They
are written only when needed, and read only when that user is set:

| Key | Spoolmark field | Written when |
| --- | --- | --- |
| 65400 | `material` | it isn't exactly the type's abbreviation (`Silk PLA`, `Wood`). |
| 65401 | `name` | it was cut to fit `material_name`. |
| 65402 | `brand` | it was cut to fit `brand_name`. |
| 65403 | `source` | it isn't `manual`. |
| 65404 | `tdApprox` (`true`) | it is set and there is a TD. |
| 65405 | `libraryId` | it is set. |
| 65406 | `libraryUrl` | it is set. |

So a spool exported from Spoolmark imports with every field it had, and a
reader that doesn't know Spoolmark's fields still gets the name, brand,
material type, color and TD. The import gives the spool a new `id`.

`testdata/fixtures/openprinttag/` holds the standard's own test tags, which
`src/lib/openPrintTag.test.ts` reads; one of them is written back byte for
byte.
