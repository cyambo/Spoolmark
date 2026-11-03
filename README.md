# Stick-STL

**Fully client-side** browser SPA — no backend, no API server. All STL parsing, stickers, TD-1S reads, and GLB / 3MF export run in the browser. Host the built `dist/` folder on any static host.

1. Upload an STL
2. Rotate the **model** (camera stays fixed)
3. Build a **localStorage filament library** (manual or **TD-1S** via Web Serial; import/export JSON)
4. Place multiple image stickers (color / raise / recess / combined)
5. Match sticker colors with **nearest solid** or **HueForge-style TD stacks**
6. Export a **multi-mesh GLB** or **multi-material 3MF** (base + one body per filament) for slicers that auto-split materials

## Run

```bash
npm install
npm run dev
```

Production static build:

```bash
npm run build
npm run preview   # or serve the dist/ folder anywhere
```

TD-1S scanning requires **Chrome or Edge on desktop** (Web Serial).

## Color model

- Each filament stores one **HueForge-style TD**: the thickness that blocks ~95% of transmitted light.
- Transmission is `T = 0.05^(thickness / TD)`. Mixing happens in **linear sRGB**; the solver matches **CIE76 Lab**.
- **Front-lit** uses a round-trip (`T²`) so the same TD still describes a print you look at. **Backlit** uses a single pass (`T`).
- Filaments without a TD fall back to 4 mm.
- **TD stack** (default) builds a short layer recipe from the active palette. **Nearest** still maps each pixel to one solid swatch.

## Export

- **GLB** — one mesh per filament body, MakerWorld-style auto-split.
- **3MF** — ZIP (`[Content_Types].xml`, `_rels/.rels`, `3D/3dmodel.model`) in millimeters, with `basematerials` colors. Open in Bambu Studio, PrusaSlicer, or Cura.
- Stack layers are extra shells of those same materials, not new filaments.

## Library

- Filament library lives in `localStorage` (`stick-stl-filament-library-v1`) and can be exported/imported as JSON.
- Raise/recess are solid shells along the surface normal; recess does not boolean-cut the base mesh yet.
- Stickers are multiple independent objects per model.
