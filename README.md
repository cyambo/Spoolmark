# Stick-STL

**Fully client-side** browser SPA — no backend, no API server. All STL parsing, stickers, TD-1S reads, and GLB export run in the browser. Host the built `dist/` folder on any static host.

1. Upload an STL
2. Rotate the **model** (camera stays fixed)
3. Build a **localStorage filament library** (manual or **TD-1S** via Web Serial; import/export JSON)
4. Place multiple image stickers (color / raise / recess / combined)
5. Match sticker colors with **nearest solid** or **TD stack** layers
6. Export a **multi-mesh GLB** (base + one mesh per filament) for slicers that auto-split materials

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

## v2 notes

- **TD stack** (default for new stickers) builds a short layer recipe from each filament’s transmission distance so mixed colors can print from the palette you own.
- Front-lit mode scales TD by ~10× (HueForge-style). Backlit uses the raw TD-1S value.
- Filaments without a TD fall back to 4 mm.
- Export still emits **one mesh per filament**; stack layers are extra shells of those same materials.
- Nearest-solid matching from v1 is still available per sticker.

## v1 notes

- Filament library lives in `localStorage` (`stick-stl-filament-library-v1`) and can be exported/imported as JSON.
- Raise/recess are solid shells along the surface normal; recess does not boolean-cut the base mesh yet.
- Stickers are multiple independent objects per model.
