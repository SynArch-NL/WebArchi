# Commit summary: the flow that taps a control under the action bar drags beside the bar (#663)

## Scope

One GUI flow of pull request #668 failed in its first run on a smoke stack: "a tap on a control that the action bar comes over presses that control, and not the bar" (`tests/gui/specs/touch-shell-edits.spec.ts`), on the tablet and the PC with touch. The app did what it should.

## Changes

- The flow moves the view until the action bar lies over "Fit". Its drag began at a point where the bar itself lay, so nothing moved. It begins beside the figure and above the bar now.

The review fixes that added the flow had tried its steps over a stand-in for the app-api, with the figure at another place, and not the flow itself; their summary says that the GUI suite was not run after them.

## Archi

Nothing ported.

## Validation

- `touch-shell-edits.spec.ts` and `touch-shell-style.spec.ts` on a clean smoke stack with Trilibre `main` at `fd524bf`, in the three touch projects: 24 flows passed and 3 were skipped, which are for the mouse of the PC or, as this one, not for a phone.
- Formatting and lint of the changed file. No source of the app changed, so `pnpm check` was not run again.
- The rest of the GUI suite passed in the run in which this flow failed (275 flows), and runs again in CI.

## Known limitations

- Those of the third review fixes.
