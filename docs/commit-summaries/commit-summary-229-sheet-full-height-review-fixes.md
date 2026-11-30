# Commit summary: the review fixes of the details sheet's full height (#229)

## Scope

The fixes for the agent's own review of pull request #278 (issue #229) at `a3befea`. It was a full review at high effort, and each finding was checked against the code before posting. Eight findings held and are fixed; one was refuted.

## Findings and changes

- **From full, a short body's expanded height was lost.** The full sheet's `height: 100%` made the drawn height the dragged one, so the short body's check never held. A swipe from full then compared with the most expanded height, not with what a short body gives.
  - At the release the sheet is now laid out once with its own height and the most expanded height as its cap (`expandedOf`), before the frame shows it. That gives the expanded height a short body makes, from any height.
  - `heightsOf` is gone.
- **The finger and the sheet parted during a swipe.** Only `max-height` followed the finger, so with a short body the sheet stopped while the release settled on the dragged height. The swipe now sets the sheet's `height` too, so what the finger shows is what the release settles on.
- **A flick from folded could skip expanded.** A flick now goes one height from the one the swipe began at (`settles`, with `began`): from folded to expanded, from expanded up to full or down to folded, and from full to expanded. With two heights that is #226's rule.
- **The full sheet lay under the selection's banner.** `.sheetFull` takes `z-index` 7, as a swiping sheet does, over the banner of selecting several (4) at the stage's top. A test of the styles holds the order.
- **The check of `height` matched `max-height`.** The test's expression now takes a declaration of `height` itself, preceded by a space, `{`, or `;`.
- **Full came back after a wide screen.** The sheet forgets full when it folds or when it becomes a panel beside the view, while rendering, so a screen that narrows again does not fill unasked.
- **State copied by an effect.** That reset replaces the `useEffect`.
- **One clamp in two places:** gone with `heightsOf`. The swipe keeps full at least expanded where it measures them.
- **Refuted, and it stays: full only by a drag.** No function depends on full. The expanded sheet shows all the details and scrolls, and the button shows and hides them for a keyboard or a switch. Full only sets how much of the screen the sheet takes, which decision 18 leaves to a swipe, as on a phone's bottom sheets.

No Archi source is involved.

## Validation

- `pnpm check` passed: 3280 unit tests, with 1 skipped, and the 20 performance tests.
- `apps/web/test/sheetSwipe.test.ts`: 7 passed, among them:
  - the flicks from each height;
  - a short body's expanded from full;
  - the full sheet over the banner;
  - the declaration of `height`.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`: `pnpm test:gui --trace off touch-shell`, 103 passed and 5 skipped in the projects of a phone, a tablet, and a PC with touch.
