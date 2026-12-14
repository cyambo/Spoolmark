# Spoolmark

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
  `Slicer target` is in filament mode.
- Report settings and counts, never user content: no file names, image data,
  text sticker contents or model data.
- Update `src/lib/bugReport.test.ts` to cover the new line.
- Keep it short: the whole issue link should stay well under about 8 KB.
