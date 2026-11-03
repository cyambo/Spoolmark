# Stick-STL

**Fully client-side** browser SPA — no backend, no API server. All STL parsing, stickers, TD-1S reads, and exports run in the browser. Host the built `dist/` folder on any static host.

## Modes

### Standard
1. Upload an STL
2. Place any image (full color depth) on the model
3. Export a **textured GLB** with full-color stickers

### Filament
1. Set how many filaments your printer has (2–16)
2. Load that many filaments (manual colors or **TD-1S** via Web Serial)
3. Place a sticker — the preview **posterizes** to mixes of those filaments
4. Use the **mix colors** slider (N … 32) to go from pure filaments up to blended mix colors
5. Choose **Orca Slicer** or **Bambu Studio** as the 3MF target
6. Export a **3MF** with physical filament colors and mixed-filament slots (shared bbs format)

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

## Notes

- Filament mixes are 2- and 3-component blends predicted in RGB. The 3MF writes the shared Orca/Bambu `filament_is_mixed` / `filament_mixed_components` / `filament_mixed_sublayer_ratios` keys and tags `Application` as `OrcaSlicer-*` or `BambuStudio-*` so the chosen slicer loads it as a project.
- Mixed-filament prefers ≤ 16 total slots (physical + mixes). Larger palettes still export.
- Raise/recess are solid shells along the surface normal; recess does not boolean-cut the base mesh yet.
