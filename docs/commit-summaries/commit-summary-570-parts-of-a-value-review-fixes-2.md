# Commit summary: the second round of review fixes of two quick changes to parts of one stored value (#570)

The own review of [the first round](commit-summary-570-parts-of-a-value-review-fixes.md) had three findings (1 P2, 2 P3), none refuted, all fixed here.

## Findings

1. **The same default colours or figures again were stored as an edit once an ARM setting had changed after them** (P2). The app-api took the features of the defaults out of the model and added them again behind its other features, so their order changed while their values did not. Each keeps its place now (`withAppearanceDefaults` in `packages/core/src/appearance-defaults.ts`), as the features of the ARM settings and of objects did already. A default that is new comes at the end.
2. **OK in the image gallery gave an error for an object that names an image which its model lacks** (P3), as after an import without its images. The gallery began with that image as its choice, though no thumbnail showed it. OK and Enter take only a thumbnail of the list now, as in Archi (`ImageGalleryDialog.tsx`, in both shells).
3. **No test held what an Undo without an answer leaves followed** (P3). There is one now.

## Tests

- `packages/core/test/appearance-defaults.test.ts` and `apps/app-api/test/format-operations.test.ts`: each default keeps its place, and the same defaults change nothing, also after a change of the ARM settings.
- `apps/web/test/wholeValues.test.tsx`: two quick changes at each of its places, of which the first is taken back by an Undo that got no answer; and the gallery for an object whose image is missing, in both shells.
- Four one-line changes of the source each fail a test: the defaults put at the end again, the missing image taken by OK and by Enter, and an Undo without an answer that forgets nothing.

## Archi

Nothing ported. What OK takes follows `ImageManagerDialog.java`, whose OK works on the selected thumbnail.

## Validation

With `main` merged in:

- `pnpm check` passes: 8,582 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite passes on a fresh stack with Trilibre `main` at `c20816e`: 174 of 174 steps, and the GUI specs `arm`, `formatting`, `quick-edits`, `touch-shell-model`, `touch-shell-style`, and `touch-shell-views`: 54 passed, 1 skipped.
- Not run: the rest of the GUI suite, which the pull request's CI runs.

## Known limitations and follow-up

- As in [the first round](commit-summary-570-parts-of-a-value-review-fixes.md).
