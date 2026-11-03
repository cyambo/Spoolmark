# Stick-STL

**Fully client-side** browser SPA — no backend, no API server. All STL parsing, stickers, TD-1S reads, and GLB export run in the browser. Host the built `dist/` folder on any static host.

1. Upload an STL
2. Rotate the **model** (camera stays fixed)
3. Build a **localStorage filament library** (manual or **TD-1S** via Web Serial; import/export JSON)
4. Place multiple image stickers (color / raise / recess / combined)
5. Export a **multi-mesh GLB** (base + one mesh per filament) for slicers that auto-split materials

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

## v1 notes

- Color stickers quantize to nearest **active** library filaments (no HueForge-style TD stacking yet).
- Filament library lives in `localStorage` (`stick-stl-filament-library-v1`) and can be exported/imported as JSON.
- Raise/recess are solid shells along the surface normal; recess does not boolean-cut the base mesh yet.
- Stickers are multiple independent objects per model.
