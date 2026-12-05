# Commit summary: the details sheet reaches a full height on a phone (#229)

## Scope

Issue #229, found while building #226. The touch shell plan (§2.2) gives the details sheet three heights below 1024 px: the name and type, half, and full. As built it had two, folded and expanded, at most 60 % of the screen or 520 px. The branch is `feat/229-sheet-full-height` from `main` at `52e95cd`.

## Changes

- **`apps/web/src/touch/sheetSwipe.ts`, three heights:**
  - The sheet has the heights `SheetHeight`: folded, expanded, and full.
  - A swipe on the head drags the sheet from folded up to its container's height. The release settles on the nearest height, or on the next one above or below the dragged height in a flick's direction (`settles`). With two heights that is #226's rule.
  - `heightsOf` gives the heights to compare with. The one the swipe began at is the sheet's own height then. Expanded is its most, or a short body's height. Full is the container's, whatever the body.
  - The release compares the height the finger dragged the sheet to, which a short body may have stopped the sheet below, so that a swipe past a short body still reaches full.
  - `settlesOpen` and `openHeightOf` are gone.
- **`apps/web/src/touch/DetailsSheet.tsx`:**
  - Whether the open sheet is full is the sheet's own state, beside the open state that its owner keeps. So back (#220), the menus' `Details`, and the controls that give way to the open sheet follow it unchanged.
  - Folding ends full, by the button, back, or anything else that closes the sheet. A panel beside the view, from 1024 px, is never full.
  - The sheet carries `data-height` (`folded`, `expanded`, `full`) for the tests.
- **`apps/web/src/touch/Touch.module.css`:** `.sheetFull` is the screen under the bar, its container's whole height (`height` and `max-height` 100 %), also with a short body.
- **The head's button, which the issue left to decide:** it folds the sheet from expanded or full, and expands a folded one to expanded. Full is reached by a swipe up from expanded, as on a phone's bottom sheets, so that the button keeps its one meaning of showing and hiding the details. This is decision 18 of `docs/touch-shell-plan.md`, the agent's choice, and the index of decisions (`docs/adr/README.md`) names it.
- **Tests:**
  - `apps/web/test/sheetSwipe.test.ts`: the rule over three heights, the flicks up and down from each height, the heights compared with a short body and from full, and `.sheetFull`'s height in the styles.
  - `tests/gui/specs/touch-shell-sheet.spec.ts`, in the phone's and the tablet's projects:
    - a swipe up from expanded makes the sheet full, its top at the bar's bottom, and the action bar gives way;
    - a swipe down returns it to expanded, and another folds it;
    - back folds it from full;
    - the button expands a folded sheet to expanded.
- **Documents:** `docs/touch-shell-plan.md` §2.2, decision 18, and the index of decisions.

No Archi source is involved: the details sheet has no counterpart in Archi.

## Validation

- `pnpm check` passed: 3279 unit tests, with 1 skipped, and the 20 performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`: `pnpm test:gui --trace off touch-shell`, every flow of the touch shell in the projects of a phone, a tablet, and a PC with touch, 103 passed and 5 skipped.
- A first run failed the tablet's check of the full sheet's top. The sheet ended 272 px below the bar, as Client's details are shorter than the tablet's screen and `max-height` let the body decide. The full sheet now takes the screen under the bar whatever its body, and the release compares with the dragged height.
- Not tested: a real phone, which the user tries on the preview.

## Known limitations

- A full sheet with a short body shows an empty area below its body, as a phone's bottom sheets do when they take the screen.
