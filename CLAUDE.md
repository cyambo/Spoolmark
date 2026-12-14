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
