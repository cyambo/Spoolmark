# Spoolmark

## Keep the help screen up to date

The in-app help screen lives in `src/components/HelpDialog.tsx` (opened by the Help button at the top of the left column, or `?`).

Every new feature or change to existing behaviour must add to or update the help in the same change:

- New features, controls, modes or export options: add them to the right topic, or add a new topic to `TOPICS` if none fits.
- Changed or removed behaviour: update or remove the help text that describes it.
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

## Bug report diagnostics

The footer's **Report a bug** link opens a GitHub issue with a Diagnostics
section built by `bugReportDiagnostics` in `src/lib/bugReport.ts` (called from
`src/components/Sidebar.tsx`).

When you add a new option, mode, setting, export target, input type or
feature that could change how the app behaves, add it to the diagnostics
when it would help someone reproduce a bug:

- Add a field to `BugReportInfo`, a line in `bugReportDiagnostics`, and pass
  the value from `Sidebar.tsx`.
- Show settings that apply to one mode only when that mode is on, as
  the slicer target is.
- Report settings and counts, never user content: no file names, image data,
  text sticker contents or model data.
- Update `src/lib/bugReport.test.ts` to cover the new line.
- Keep it short: the whole issue link should stay well under about 8 KB.
