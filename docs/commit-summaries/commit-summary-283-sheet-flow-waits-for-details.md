# Commit summary: the GUI flows wait for the details sheet's reads before they touch its head (#283)

## Scope

Issue #283. The GUI flow `touch-shell-sheet.spec.ts` ("follows a swipe on its head below 1024 pixels, and not beside the view", #229) failed once in CI on touch-phone, on pull request #281 at `4df9a5f`, whose change does not touch the details sheet. A re-run of the same commit passed.

The cause, from the run's trace and its screencast:
- The flow tapped `Show the details`, and the sheet expanded with "Reading…" while the details of Client were read.
- 3 ms after `Hide the details` showed, the flow tapped it.
- The details arrived between the tap's touch and its click, and the sheet grew from its short height to its full expanded height.
- The click landed where the head's button had been, which was now the Documentation field. The field took the focus, the sheet stayed expanded, and the flow waited 20 s for `Show the details`.

The app does as it should: the sheet grows as its details arrive, and a person does not tap its head within milliseconds of opening it. The fix is in the flows. The branch is `test/283-sheet-flow-waits-for-details` from `main` at `b50d8b0`.

## Changes

- **`tests/gui/support.ts`:** `detailsRead(sheet)` waits until the details sheet shows no "Reading…".
  - Every part of the sheet whose read adds to its height says so while it reads: the object's details, which show nothing else until the object, its relations, and its views are read, the properties, the view's details, and About this type. The properties' suggestions for keys and values read without it, as they add nothing to the sheet's height, and the Style tab reads nothing of its own.
  - The sheet's body is in the page while it is folded too, hidden, and begins its reads at the selection, so a sheet just shown says "Reading…" from its first render until they arrive.
  - A part that begins to read once another is shown shows its "Reading…" in the same render, so no gap lets the wait end early.
- **The flows wait with it before they touch the head of a sheet just shown,** or a control whose place the sheet's growth can move:
  - `touch-shell-sheet.spec.ts`: before `Hide the details` after `Show the details`, the failed step, and the same later in the flow; and before the swipe on the panel's head beside the view.
  - `touch-shell.spec.ts`, `touch-shell-edits.spec.ts`, `touch-shell-views.spec.ts`, and `touch-shell-style.spec.ts`: before `Hide the details`.
  - `touch-shell-tools.spec.ts`: before `About this type`, which is in the sheet's body and moves as it grows, and before `Hide the details`.
- **The comparable places checked and left as they are,** as they touch nothing that the sheet's growth moves:
  - `touch-shell-back.spec.ts` fills the Name field once it shows Client, which does not depend on its place, and taps the bar's `Models` link, which the sheet does not move.
  - The sheet flow's later swipes and taps follow reads that are already held.

No app code changes, and no Archi source is involved.

## Validation

- `pnpm check` passed: 3290 unit tests, with 1 skipped, and the 20 performance tests (no app code changed).
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - `pnpm test:gui --trace off` for the flows changed, `touch-shell-sheet`, `touch-shell.spec`, `touch-shell-edits`, `touch-shell-tools`, `touch-shell-views`, and `touch-shell-style`, in the three touch projects: 44 passed and 4 skipped;
  - the sheet flow five times more on touch-phone (`--repeat-each 5`): 5 passed.

## Known limitations

- The race cannot be forced in a test: the read would have to arrive between a tap's touch and its click. The flows are proven by repeated runs instead.
