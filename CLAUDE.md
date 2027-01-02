# Spoolmark

Spoolmark puts image and text stickers on 3D-print models (STL / OBJ / 3MF)
and exports them: a multi-filament 3MF for Orca Slicer, Bambu Studio or
PrusaSlicer, with colors matched to the user's filaments, or a full-color
GLB. The README explains each feature as a user sees it, and its Notes
section explains how projection, wrap, stacking and export work. Read it
before changing behavior.

## Ground rules

- **Everything runs in the browser.** There is no backend, account or
  analytics, and models and images are never uploaded. The README promises
  this. The only call to an outside service is a Google Font the user
  chooses to load (`src/lib/textFonts.ts`), and **Allow Google Fonts** in
  Preferences (`src/lib/preferences.ts`) turns even that off. Don't add calls to outside
  services, telemetry, or anything that sends user files off the machine.
- **Preview and export must agree.** The viewer, the print check, the
  sticker thumbnails and the 3MF / GLB exports all read the same projection
  cells (`stickerProjection.ts`) and the same resolved filament stack
  (`stickerStack.ts`, cached by `cachedStickerLayer` in
  `hooks/usePosterizedImage.ts`). Change sampling or matching in that shared
  code, never in one path only, and pass any new input (as the layer limit's
  `print` setting is) to every caller and into the cache keys.
- **Desktop screens only.** Phones, tablets and low-resolution screens (a
  window under 1280 × 600) aren't supported: the visitor gets a warning
  (`lib/mobileDevice.ts`, shown by `AlphaNotice.tsx`) and no layout work is
  done for them. Don't add or fix layouts for smaller screens.
- **License:** AGPL-3.0-or-later. A new runtime dependency must have a
  compatible license, and `npm run licenses` must be run so
  `THIRD_PARTY_NOTICES.md` (root and `public/`) is regenerated. `npm test`
  runs `licenses:check` first.

## Commands

```bash
npm ci                 # install
npm run dev            # Vite dev server
npm run build          # tsc -b + vite build (type errors fail the build)
npm test               # license check + every src/**/*.test.ts
npm run lint           # oxlint
npx tsx src/lib/<name>.test.ts      # one unit test file
npm run test:e2e -- --trace off     # Playwright, in Chromium
npm run test:slicer -- --trace off  # exports sliced by the PrusaSlicer CLI
```

`scripts/run-tests.mjs` finds every `src/**/*.test.ts` itself: a new test
file needs no registering. The slicer specs need `prusa-slicer` on the PATH
(CI installs it in its `slicer` job) and skip without it.

CI (`.github/workflows/ci.yml`) runs build, test, lint, the e2e smoke specs and the
slicer specs on every branch and PR. Pushing to `main` deploys to GitHub
Pages (spoolmark.com) through `pages.yml`, so `main` must always build.

**Before the first public release (0.1.0):** the GitHub repo is private on
purpose and GitHub Pages is not set up yet. Until then, the `deploy` job in
`pages.yml` fails on every push to `main`, and links to the repo (Source
code and Report a bug in the Help menu, the PR links in `CHANGELOG.md`) don't
work for anyone else. That is expected: don't treat it as a bug or try to fix
it in code. When 0.1.0 is released (the repo goes public and Pages is turned
on), delete this paragraph in the same change.

`stranded-branches.yml` runs `scripts/check-stranded-branches.mjs` every
Monday. It lists commits that never reached `main`: pushed after the
branch's PR merged, on a PR closed unmerged, or on a branch with no PR. It
keeps them in one open issue labeled `stranded-branches`. Don't push to a
branch after its PR has merged: start a new PR for further work. Delete a branch once its work is
in `main`, or list it in `.github/stranded-branches-ignore`.

**Branch names** say what the branch does, in short lower-case words
joined by hyphens, for example `wrap-to-thin-rims` or
`fix-prusa-slot-colors`. Agent branches keep their required prefix and
put the description after it (`claude/fix-prusa-slot-colors`), not a
random or generated name. Name a branch for one piece of work; when the
work changes, start a new branch with a new name.

## Layout

- `src/App.tsx`: page shell, the viewer and the sidebars.
- `src/hooks/`:
  - `useAppStore.ts`: all app state in one hook (no Redux or Zustand):
    stickers with undo history, filaments, slicer, printer, print
    orientation and the model. The UI gets it as `store`. Settings kept in
    `localStorage` (keys `spoolmark-*`; one-off flags are `spoolmark.*`)
    and their loaders are in `appSettingsStorage.ts`; new-sticker defaults
    and copies in `lib/stickerDefaults.ts`.
  - `usePosterizedImage.ts` (thumbnails, the shared layer cache),
    `useStickerCheck.ts` (print check, build direction),
    `useAutosave.ts` (the project in IndexedDB), `useExampleSession.ts`.
- `src/components/`: `Sidebar.tsx` and its panels in `sidebar/`;
  `Viewer.tsx` and `ModelMesh.tsx` (the react-three-fiber scene);
  `HelpDialog.tsx`, `Tour.tsx`, `AlphaNotice.tsx`; `ExampleGallery.tsx`.
- `src/lib/`: pure logic, free of React so it is tested in Node.
  - Models: `loadModelGeometry.ts`, `load3mf.ts`, `meshRepair.ts`,
    `modelScale.ts`, `printOrientation.ts` (print up, Auto orient).
  - Placing: `stickerProjection.ts` (Project, and the shared cell field),
    `stickerWrap.ts` and `surfaceGraph.ts` (Wrap, by geodesics),
    `projectionPolicy.ts`, `stickerFrame.ts` (On top / Flush heights).
  - Stacking and shells: `stickerStack.ts` (overlaps, lift, the resolved
    filament stack), `projectedStickers.ts` (shell meshes), `cellSplits.ts`,
    `stickerRelief.ts` (Relief: heights from brightness or a grayscale map;
    they drive the same per-vertex top drops as the chamfer).
  - Color: `color.ts` (mix palette, OKLab matching with TD),
    `cellColors.ts` (Smoothing, Remove specks), `colorPins.ts`,
    `mixLayers.ts` (which mixes a shell's layers can print),
    `colourPreview.ts` (Choose colors), `suggestFilaments.ts` (Suggest
    filaments), `filamentColors.ts` and
    `materials.ts` (bundled library, TD estimates).
  - Checks and export: `printCheck.ts`, `export3mf.ts` (Orca/Bambu mixed
    slots, Prusa solid slots), `exportGlb.ts`, `manifold.ts` (Manifold WASM
    makes exported meshes watertight).
  - Projects: `projectArchive.ts` (the `.spoolmark` zip: `project.json`,
    `model/`, `images/`), `projectFile.ts` (parsing, defaults for older
    files), `autosave.ts`. The file format is described in
    `docs/project-format.md`.
  - Settings backups: `settingsBackup.ts` (File › Back up all settings and
    Restore settings…, one file holding every setting in `localStorage`),
    described in `docs/settings-backup.md` with its schema. The layout and
    notice keys components keep are in `layoutKeys.ts`.
  - Filament files: `myFilaments.ts` (My filaments in the browser),
    `filamentLibrary.ts` (its Export / Import file) and `openPrintTag.ts`
    with `cbor.ts` (one spool as an OpenPrintTag NFC tag file). Both formats
    are described in `docs/filament-library.md`.
  - Spool tags: **Scan tag (USB)** (beside the TD-1 buttons, shared through
    `useTagScan` in `sidebar/tagScanActions.ts`) reads a spool's NFC tag
    with a PN532 reader or a Flipper Zero over Web Serial. `flipperScanner.ts`
    (the Flipper's command line), `flipperNfc.ts` (its `.nfc` files, also
    read by Import…), `tagScanner.ts` (the port), `pn532.ts` (the chip's
    frames and commands), `tagReader.ts` (reading a tag into a `TagDump`),
    `spoolTags.ts` (which format it holds, as a filament) with `ndef.ts`,
    `tigerTag.ts` and `bambuTag.ts`. Tests run against the simulated reader
    in `testTags.ts`; there is no hardware in CI.
  - Shared numbers: `limits.ts` (filament and mix counts, the print alpha
    cutoff). Use them rather than repeating the values.
- `src/types.ts`: `Sticker`, `Filament`, `FilamentMix`. Fields have doc
  comments: read them before adding new ones.
- `e2e/`: Playwright specs and `helpers.ts`. `testdata/fixtures/`: models
  and images for tests (see its README).

## Conventions

- **Tests** are plain `node:assert` scripts next to their module
  (`src/lib/foo.ts` → `src/lib/foo.test.ts`), printing a line when they
  pass. Put logic in `src/lib/` so it can be tested there, and add a
  regression test with every bug fix. `projectionRegression.test.ts`
  compares projection output with a snapshot: when a change to it is
  intended, check the reported cases make sense, then rewrite it with
  `UPDATE_SNAPSHOT=1 npx tsx src/lib/projectionRegression.test.ts`.
- **Units:** model coordinates are millimeters. STL and 3MF are Z-up, OBJ
  is Y-up (`modelUpAxis`). The 3MF prints file +Z up unless a print
  orientation is set (`effectivePrintUp`). The camera never moves: changing
  the view rotates the model group (`viewOrientation.ts`).
- **Anything kept in `localStorage` that is added, changed or removed** goes
  through the settings backup (File › Back up all settings and Restore
  settings…). This covers a new key, a renamed or removed key, a new, removed
  or renamed value inside a key, a new default, and a change to what a value
  means, and also any other setting, preference, saved list or layout choice
  a user would expect to move to a new browser. For each:
  - add or update its key in a group in `settingsBackup.ts` (read, write to
    file, parse with defaults, describe for the Restore box, restore) and in
    `docs/settings-backup.md` and its schema (`docs/settings-backup.schema.json`)
  - raise the backup's `SETTINGS_VERSION` as the project format's is raised: a
    new optional field raises the minor, a rename, removal or change of meaning
    raises the major and needs a migration; older backups must still restore
  - a restore must leave the app consistent: anything that refers to restored
    data (stickers that name a filament, the object filament, the selected
    printer) still has to resolve
  - update `settingsBackup.test.ts` (a round trip, and a backup from the
    version before) and the help text for File › Back up all settings /
    Restore settings…
  `settingsBackup.test.ts` fails on a `spoolmark-*` / `spoolmark.*` key that
  no group holds. A setting kept elsewhere (the project, IndexedDB) is not in
  the backup: say so in `docs/settings-backup.md` when it could be mistaken for
  one.
- **New settings** that change matching or export go into the project
  (`buildProject` / `openProject` in `useAppStore.ts`, written by
  `projectToJson` and parsed with defaults in `projectFile.ts`), and into the
  bug report diagnostics (below).
- **New sticker fields** need four things:
  - make the field optional in `Sticker`
  - write it in `stickerToJson` and default it in `parseProjectValue`
    (`projectFile.ts`), so it is saved and older projects open
  - if it is an array or object, deep-copy it in `cloneStickers`
    (`lib/stickerDefaults.ts`) so undo snapshots don't share it
  - keep it when a sticker is duplicated or stamped, and add it to
    `stackRequestKey` if matching reads it. The exception is `area`, the
    painted area: it is a fixed spot on the model, so a copy placed elsewhere
    would print nothing. Duplicates and stamps start without it

- **Project file format:** `docs/project-format.md` is the spec of the
  `.spoolmark` file, written for other tools to implement. Any change to what
  a project file holds or how it is read (a new, renamed or removed field, a
  new default, a change to the zip layout or to how stickers are placed)
  updates that page in the same change, and with it the JSON Schema
  (`docs/project-format.schema.json`, whose field lists close a file to the
  fields of its version) and the samples in `docs/project-format-samples/`
  (add one for a new field, and rewrite their `expected.json` as their README
  says). `projectSchema.test.ts` fails when the three disagree with the code.
  `FORMAT_VERSION` in `projectFile.ts`
  is `"<major>.<minor>"`: a new optional field with a default raises the
  minor; renaming, removing or changing the meaning of a field raises the
  major, and needs a migration from every released major version.
- **Undo:** each discrete edit records one undo step. Live slider drags pass
  `{ record: false }` after the first step, so a whole drag undoes at once.
- **Slow work** (posterize, stack resolve, print check) waits for input to
  settle (`inputSettle.ts`) so it doesn't block the page mid-drag.
- **Comments** explain *why* in plain sentences, as the existing code does.
  UI text is short and plain. Prose, UI and docs use US spelling ("color",
  "center", "gray", "canceled"); code names that already use British
  spelling (`colourPreview.ts`, the `colour-pick` CSS classes) stay as they are.
- **Commits:** short imperative sentence-case subjects that describe the
  behavior change (for example "Run wrapped stickers right to the rim of
  thin parts"), with no `feat:` prefixes.
- **README:** update it when a user-visible feature, shortcut or export
  format changes. It doubles as the user manual, and `CHANGELOG.md` lists
  each change under its release.

## Keep the privacy policy up to date

The privacy policy is `public/privacy.html` (**Help › Privacy policy**, and
spoolmark.com/privacy.html). It promises what leaves the user's computer, so
any change that could make it wrong or incomplete updates it in the same
change, with a new **Last updated** date:

- a new request to an outside service, or a new outside host for anything
  (fonts, data, images, scripts, updates, dictionaries, crash reports),
  including ones Electron or a dependency makes by itself
- analytics, telemetry, error reporting, cookies, accounts or a server
- something new kept in the browser or on disk that is about the user, or new
  data put in the bug report link or its attachments
- a new device or permission the app reads from (serial, fonts, camera,
  location, clipboard)
- a change of host or CDN for spoolmark.com, or a new way of distributing the
  app that has logs of its own
- a new outside site the app links to that receives user data in the link
- a change to the contact for privacy questions

Keep the **Privacy & files** help topic and the Preferences **Privacy** hint in
agreement with it. The ground rules above still apply: the policy is not
permission to add outside calls.

## Buttons are pills with one text size

Every button is a pill (`border-radius: 999px`), and its text is
`font-size: var(--button-font)` (0.82rem, set in `src/App.css`). A new button
takes `btn` or `chip`, which do both; don't give a button its own corner radius
or font size. An icon-only button with equal width and height comes out as a
circle.

Not buttons in this sense, so they keep their own shape and size: the sidebar
edge tabs (`.sidebar-toggle`), section headers that fold (`.panel-toggle`,
`.editor-section-toggle`, `.more-toggle`, the open 3D view **Controls**
header), table column headings, and picture buttons (the Choose colors cards
and the print photo preview). Glyph-only buttons (`?`, `×`) may size the glyph
to fit.

## Give new menus and options keys

Every new menu, and every new menu option people are likely to use often, gets a
key command in the same change, without being asked. Leave destructive commands
(Clear all, Reset Spoolmark…) without one.

- **A new menu:** add its letter to `MENU_LETTERS` in `src/lib/shortcuts.ts`
  (Alt, or ⌥ on a Mac, plus the letter; each letter used once). Add the same
  letter to `accessKey` in `desktop/menuTemplate.js`, so the desktop app's menu
  bar opens with it too.
- **A new option:** add it to `MenuCommand` and `COMMAND_KEYS` in
  `shortcuts.ts`, and give its item in `AppMenu.tsx` both
  `shortcut: shortcut(id)` and `command: id`. `useMenuKeys` runs it, and the menu
  shows the key.
- **Picking a key:** check the key isn't already used (menu commands, the
  sticker keys in `App.tsx`, and `SHORTCUTS` in `HelpDialog.tsx`). Don't use one
  the browser keeps for itself, such as ⌘/Ctrl+N, T or W; the desktop app may
  use it, as New project does.
- **Show it for the platform:** labels come from `shortcutLabel` and
  `menuKeyLabel` (⌘, ⌥ and ⇧ on a Mac, Ctrl+, Alt+ and Shift+ elsewhere). Don't
  write a key into UI text by hand.
- **Both apps:** check the key shows and works in the browser and in the desktop
  app's native menus.
- Add the key to `SHORTCUTS` (menu letters are listed automatically), the README
  and `shortcuts.test.ts`.

## Keep the help screen up to date

The in-app help screen lives in `src/components/HelpDialog.tsx` (opened by the Help button at the top of the left column, or `?`).

Every new feature or change to existing behavior must add to or update the help in the same change:

- New features, controls, modes or export options: add them to the right topic, or add a new topic to `TOPICS` if none fits.
- Changed or removed behavior: update or remove the help text that describes it.
- New, changed or removed keyboard shortcuts: update `SHORTCUTS`.
- Use the button and panel labels exactly as they appear in the UI.

## Keep the tour up to date

The first-visit tour lives in `STEPS` in `src/components/Tour.tsx` (shown once after the welcome notice, and again from **Take the tour** in the Help screen).

Every change that affects what the tour shows must update the tour in the same change:

- New major features or panels: add a step, or mention them in the step for the panel they live in. Keep the tour to the basics; details belong in the help screen.
- Renamed, moved or removed panels, buttons or controls: update the step's text and its `target` selector (steps find sidebar panels by `[data-panel="<title in lower case>"]`).
- Use the button and panel labels exactly as they appear in the UI.
- Click through the whole tour afterwards to check every step still highlights the right thing.

## Tell users what's new after a release

When a new version is released (the `version` in `package.json` goes up and the release gets its section in `CHANGELOG.md`), people who used an earlier version must see a "What's new" message the first time they open the new one:

- Show it once per version, to returning users only: remember the last version seen in `localStorage`, and skip it on a first visit, where the welcome notice and the tour already run.
- List the main changes since their last version in plain words, taken from that release's `CHANGELOG.md` section. Keep it short and link to the full changelog for the rest.
- Ask if they want to see the tour again, with a **Take the tour** button that starts `Tour.tsx` and a button to close the message.
- Every release must update the message's text in the same change as the version bump, and the tour and help screen must already match the release (see above), so the tour they are offered shows what changed.

## Desktop apps follow each tagged release

`desktop/` wraps the built web app in Electron. Pushing a `v<version>` tag
runs `.github/workflows/desktop.yml`, which builds the Mac, Windows and
Linux (AppImage) installers at the version in the root `package.json` and adds them to that
tag's GitHub release (as a draft if there is no release yet). So for every
release:

- Tag the commit that bumps `version`, with the matching `v<version>`.
- Check the workflow passed and the release has all four installers (Mac
  Intel, Mac Apple silicon, Windows, Linux AppImage) before publishing it.
- A change to the menus, downloads, file pickers or serial access must still
  work in the desktop app (`desktop/main.js`), not only in a browser.
- A new file type the app opens goes in `desktop/openFiles.js` and is
  registered for each system: `mac`, `win` and `linux` in
  `desktop/package.json`, and `desktop/build/installer.nsh` for Windows types
  Spoolmark shouldn't take over.

The installed apps don't update themselves yet: people download the new
installer.

The installers workflow only runs when `desktop/` or the workflow changes, or
on a tag. A change to the web build that the app depends on (`vite.config.ts`,
where `dist/` files are or how they are loaded, `localStorage` or IndexedDB
origins) needs a run of its own: start **Desktop installers** by hand on the
branch. `desktop/` has its own `package.json` and lock file, so update Electron
and run `npm audit` there as well as at the root.

## Container image (Docker and Apple's `container`)

`Dockerfile` builds the web app and serves `dist/` with nginx
(`docker/nginx.conf`); Docker and Apple's `container` run the same image.
Pushing a `v<version>` tag publishes it (`.github/workflows/docker.yml`).
Change these in the same change as whatever needs it:

- A new local `file:` dependency, or a folder the build reads before `npm ci`:
  `COPY` it in `Dockerfile`.
- A new top-level folder the build doesn't need: add it to `.dockerignore`. One
  it does need must not be listed there.
- A new file type to serve, or a new path with its own caching:
  `docker/nginx.conf`.
- A new build-time variable or Node version: `Dockerfile` build arguments and
  base image, and the workflow's `build-args`.
- A changed port or way to run it: `compose.yaml` and the README.

On a pull request the image is only built when those files change. After a
change to the build that they don't include, start **Publish container image**
by hand on the branch (it publishes nothing without a tag), or a broken image
shows up only at release time.

## Bug report diagnostics

**Report a bug** in the **Help** menu opens a GitHub issue with a Diagnostics
section built by `bugReportDiagnostics` in `src/lib/bugReport.ts` (called from
`src/components/useBugReportHref.ts`).

When you add a new option, mode, setting, export target, input type or
feature that could change how the app behaves, add it to the diagnostics
when it would help someone reproduce a bug:

- Add a field to `BugReportInfo`, a line in `bugReportDiagnostics`, and pass
  the value from `useBugReportHref.ts`.
- Show settings that apply to one mode only when that mode is on, as
  the slicer target is.
- Report settings and counts, never user content: no file names, image data,
  text sticker contents or model data.
- Update `src/lib/bugReport.test.ts` to cover the new line.
- Keep it short: the whole issue link should stay well under about 8 KB.
