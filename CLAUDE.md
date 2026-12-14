# Spoolmark

Spoolmark puts image and text stickers on 3D-print models (STL / OBJ / 3MF)
and exports them: a full-colour GLB in **Standard** mode, or a multi-filament
3MF for OrcaSlicer, Bambu Studio or PrusaSlicer in **Filament** mode. The
README explains each feature as a user sees it, and its Notes section explains
how projection, wrap, stacking and export work. Read it before changing
behaviour.

## Ground rules

- **Everything runs in the browser.** There is no backend, account or
  analytics, and models and images are never uploaded. The README promises
  this. The only network call is a Google Font the user chooses to load
  (`src/lib/textFonts.ts`). Don't add calls to outside services, telemetry,
  or anything that sends user files off the machine.
- **Preview and export must agree.** The viewer, the print check and the
  GLB / 3MF exports all use the same projection cells
  (`stickerProjection.ts`, `projectionPolicy.ts`). If you change how
  stickers are sampled, change it in the shared code rather than in just one
  of those paths, and check the preview still looks like what gets exported.
- **License:** AGPL-3.0-or-later. A new runtime dependency must have a
  compatible license, and `npm run licenses` must be run so
  `THIRD_PARTY_NOTICES.md` (root and `public/`) is regenerated. CI runs
  `licenses:check` as part of `npm test`.

## Commands

```bash
npm ci              # install
npm run dev         # Vite dev server
npm run build       # tsc -b + vite build (type errors fail the build)
npm test            # license check + every src/lib/*.test.ts via tsx
npm run lint        # oxlint
npx tsx src/lib/<name>.test.ts   # run one test file
```

CI (`.github/workflows/ci.yml`) runs build, test and lint on every branch and
PR. Pushing to `main` deploys to GitHub Pages (spoolmark.com) through
`pages.yml`, so `main` must always build.

## Layout

- `src/App.tsx`: page shell, viewer and the two sidebars.
- `src/hooks/useAppStore.ts`: all app state in a single hook (no Redux or
  Zustand). It holds stickers with undo history, filaments, mode, slicer
  target, the model and the settings saved in `localStorage` (keys
  `spoolmark-*`). The UI receives it as `store`.
- `src/components/`:
  - `Sidebar.tsx`: the panels and controls.
  - `Viewer.tsx`, `ModelMesh.tsx`: the react-three-fiber scene.
  - `ViewCube.tsx`, `ModelRotator.tsx`: view orientation controls.
  - `FilamentLibraryPicker.tsx`: the FilamentColors browser.
- `src/lib/`: pure logic, kept free of React so it can be tested in Node.
  - Loading the model: `loadModelGeometry.ts`, `load3mf.ts`, `meshRepair.ts`.
  - Placing stickers: `stickerProjection.ts` (project mode and the shared
    cell field), `stickerWrap.ts` (wrap mode, geodesics), `surfaceGraph.ts`,
    `stickerFrame.ts`, `stickerSilhouette.ts`.
  - Overlapping stickers: `stickerStack.ts` handles stacking and lift.
    `projectedStickers.ts` builds the preview patches.
  - Colour matching: `color.ts` matches filament mixes in CIE Lab with TD.
    `colorPins.ts` handles pinned colours. `printCheck.ts` flags detail too
    thin to print.
  - Export: `export3mf.ts` (Orca/Bambu mixed slots, Prusa solid slots),
    `exportGlb.ts`, `manifold.ts` (Manifold WASM makes exported meshes
    watertight).
  - Editing: `stickerHistory.ts` (undo), `stickerGroups.ts`, `stickerBrush.ts`
    (stamp mode), `stickerSize.ts`, `stickerImageOps.ts`, `textFonts.ts`.
  - Other: `projectFile.ts` (`.spoolmark.json`), `td1s.ts` (TD-1 over Web
    Serial), `filamentColors.ts` (bundled swatch snapshot in `public/data/`),
    `bugReport.ts`.
- `src/types.ts`: `Sticker`, `Filament`, `FilamentMix`, modes. Fields have
  doc comments, so read them before adding new ones.
- `public/fixtures/`: STL and image fixtures used by the projection tests.
- `docs/projections/`: before/after images of projection work.

## Conventions

- **Tests** are plain `node:assert` scripts, one per lib module
  (`src/lib/foo.ts` → `src/lib/foo.test.ts`). They print a line when they
  pass, and there is no test framework. Add a new test file to the `test`
  script in `package.json`, which lists every file explicitly. Put logic in
  `src/lib/` so it can be tested there, and add a regression test when you
  fix a bug.
- **Units:** model coordinates are millimetres. STL and 3MF are Z-up, OBJ is
  Y-up (`modelUpAxis`). The camera never moves, and changing the view rotates
  the model group (`viewOrientation.ts`).
- **New sticker fields** need four things:
  - make the field optional in `Sticker`
  - default it in `parseProject` (`projectFile.ts`) so older projects still
    open
  - if it is an array or object, deep-copy it in `cloneStickers`
    (`useAppStore.ts`) so undo snapshots don't share it
  - keep it when a sticker is duplicated or stamped
  
  Bump `PROJECT_VERSION` only if the old format can no longer be read
  correctly.
- **Undo:** each discrete edit records one undo step. Live slider drags pass
  `{ record: false }` after the first step, so a whole drag undoes in one
  go.
- **Slow work** (posterize, stack resolve, print check) waits for input to
  settle (`inputSettle.ts`) so it doesn't block the page mid-drag.
- **Comments** explain *why* in plain sentences, as the existing code does.
  UI text is short and plain; the codebase uses "colour" in prose and UI.
- **Commits:** short imperative sentence-case subjects that describe the
  behaviour change (for example "Run wrapped stickers right to the rim of
  thin parts"), with no `feat:` prefixes.
- **README:** update it when a user-visible feature, shortcut or export
  format changes. It doubles as the user manual.

## Bug report diagnostics

The footer's **Report a bug** link opens a GitHub issue with a Diagnostics
section built by `bugReportDiagnostics` in `src/lib/bugReport.ts` (called from
`src/components/Sidebar.tsx`). The form is
`.github/ISSUE_TEMPLATE/bug_report.yml`.

When you add a new option, mode, setting, export target, input type or
feature that could change how the app behaves, add it to the diagnostics
when it would help someone reproduce a bug:

- Add a field to `BugReportInfo`, a line in `bugReportDiagnostics`, and pass
  the value from `Sidebar.tsx`.
- Show settings that apply to one mode only when that mode is on, as
  `Slicer target` is in filament mode.
- Report settings and counts, never user content: no file names, image data,
  text sticker contents or model data.
- Update `src/lib/bugReport.test.ts` to cover the new line.
- Keep it short: the whole issue link should stay well under about 8 KB.
