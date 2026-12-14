# Spoolmark

## Keep the help screen up to date

The in-app help screen lives in `src/components/HelpDialog.tsx` (opened by the Help button at the top of the left column, or `?`).

Every new feature or change to existing behaviour must add to or update the help in the same change:

- New features, controls, modes or export options: add them to the right topic, or add a new topic to `TOPICS` if none fits.
- Changed or removed behaviour: update or remove the help text that describes it.
- New, changed or removed keyboard shortcuts: update `SHORTCUTS`.
- Use the button and panel labels exactly as they appear in the UI.
