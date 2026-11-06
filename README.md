# Spoolmark

**Fully client-side** browser SPA — no backend, no API server. All STL parsing, stickers, TD-1S reads, and exports run in the browser. Host the built `dist/` folder on any static host.

Production URL: [https://spoolmark.com](https://spoolmark.com) (GitHub Pages + custom domain).

## Modes

### Standard
1. Upload an STL
2. Place any image (full color depth) on the model
3. Export a **textured GLB** with full-color stickers

### Filament
1. Set how many filaments your printer has (2–16)
2. Load that many filaments (manual colors or **TD-1S** via Web Serial)
3. Choose the **object filament** (what the model itself prints in) — sticker matching uses TD + color as they appear over that base
4. Place a sticker — the preview **posterizes** to mixes of those filaments
5. Use the **mix colors** slider (N … 32) to go from pure filaments up to blended mix colors
6. Choose **Orca Slicer** or **Bambu Studio** as the 3MF target
7. Export a **3MF** with physical filament colors and mixed-filament slots (shared bbs format)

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

### Deploy (spoolmark.com)

Pushes to `main` build and publish via GitHub Actions (`.github/workflows/pages.yml`). `public/CNAME` pins the custom domain.

**One-time GitHub setup**

1. Repo → **Settings → Pages**.
2. Source: **GitHub Actions**.
3. Under **Custom domain**, confirm `spoolmark.com` (the CNAME file should already show it).
4. Enable **Enforce HTTPS** after DNS validates (can take a few minutes).

Private repos need GitHub Pro (or make the repo public) for Pages.

**Spaceship DNS** (replace the parking/launch records; keep Spaceship nameservers):

| Type | Host | Value |
| --- | --- | --- |
| A | `@` | `185.199.108.153` |
| A | `@` | `185.199.109.153` |
| A | `@` | `185.199.110.153` |
| A | `@` | `185.199.111.153` |
| AAAA | `@` | `2606:50c0:8000::153` |
| AAAA | `@` | `2606:50c0:8001::153` |
| AAAA | `@` | `2606:50c0:8002::153` |
| AAAA | `@` | `2606:50c0:8003::153` |
| CNAME | `www` | `cyambo.github.io` |

Remove any Spaceship parking / “launch” A or CNAME records that conflict. Propagation can take a few minutes to a few hours.

You do **not** need Spaceship Shared Hosting — this app is a static `dist/` site.

### Apple Container (macOS, Apple silicon)

Run Spoolmark in [Apple’s `container` CLI](https://github.com/apple/container) so it **auto-pulls from GitHub** when `main` moves and keeps the Vite npm server up.

1. Install `container` from the [releases page](https://github.com/apple/container/releases), then:
   ```bash
   container system start
   ```
2. Keep this repo under your home directory (the builder VM only mounts `~`).
3. From the repo root:
   ```bash
   ./apple-container/run.sh
   ```
4. Open [http://localhost:5173](http://localhost:5173).

The container clones `https://github.com/cyambo/Spoolmark.git`, runs `npm ci` + `npm run build` + `npm run preview`, then polls GitHub every 60s. On new commits it hard-resets to the branch tip, reinstalls, rebuilds, and restarts the server.

| Env / var | Default | Meaning |
| --- | --- | --- |
| `REPO_URL` | `https://github.com/cyambo/Spoolmark.git` | Git remote to track |
| `REPO_BRANCH` | `main` | Branch to pull |
| `APP_MODE` | `preview` | `preview` (build + serve) or `dev` |
| `POLL_INTERVAL_SEC` | `60` | Seconds between GitHub checks |
| `HOST_PORT` | `5173` | Port on the Mac |
| `GITHUB_TOKEN` | _(empty)_ | Optional token for private clones |

Examples:

```bash
APP_MODE=dev HOST_PORT=5173 ./apple-container/run.sh
REPO_BRANCH=cursor/my-feature-ed7a POLL_INTERVAL_SEC=30 ./apple-container/run.sh
```

Manual build/run (same image the script uses):

```bash
container build -t spoolmark:latest .
container run -d --name spoolmark -p 5173:5173 spoolmark:latest
container logs spoolmark
```

TD-1 scanning requires **Chrome or Edge on desktop** (Web Serial over **USB** — not Bluetooth). Use a data-capable USB cable and close HueForge if it has the port open. After the port is paired once, **Scan with TD-1 (USB)** reuses it via `getPorts()` — do not fight the chooser when it shows Paired with Connect disabled. Insert filament after the port opens (the device only emits a measurement with filament inserted).

## Notes

- Filament mixes are 2- and 3-component blends. Posterization matches **apparent** colors over the object filament using TD (`e^(-thickness/TD)` over the base). The 3MF writes the shared Orca/Bambu mix-slot keys and tags `Application` as `OrcaSlicer-*` or `BambuStudio-*`, with the base mesh assigned to the selected object filament.
- Mixed-filament prefers ≤ 16 total slots (physical + mixes). Larger palettes still export.
- Stickers use **one** projection entry (`projectFieldForSticker` in `projectedStickers.ts`): parallel rays from the sticker plane onto the mesh via `three-mesh-bvh` (Decal-style orthographic projection). Projector depth is measured from the surface under the sticker so ridges and deep grooves (e.g. brain sulci) are covered without punching through to a far wall. `wrapDeg` caps how far surface normals may tilt; connectivity uses lateral distance so groove floors stay linked to ridges. The viewer builds a surface-locked `DecalGeometry` preview clipped to that measured band (fixed mesh — does not crawl when orbiting); GLB/3MF export still builds shells and mix cell prisms from the UV field. Transparent pixels are omitted; openings are not capped.
- **Raise** embosses a solid shell along those projected normals — it does not boolean-cut the base mesh.
- Exports run each solid through [Manifold](https://github.com/elalish/manifold) (`manifold-3d`) so parts are oriented 2-manifold / watertight before download. Non-repairable meshes fail export with a clear error.

## License

[MIT](LICENSE)
