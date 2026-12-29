# Commit summary: the third round of review fixes of two quick changes to parts of one stored value (#570)

The own review of [the second round](commit-summary-570-parts-of-a-value-review-fixes-2.md) had two findings (1 P1, 1 P3), none refuted, both fixed here.

## Findings

1. **A default colour or figure that was set back to Archi's and came back by an Undo came at the end of the model's features** (P1), after the second round had let each default keep its place. The version of the model goes by the places, so it was another one than before, and every Undo of the model before that one was refused as a conflict. A default that comes takes its place in the fixed order among the defaults that stay (`withAppearanceDefaults` in `packages/core/src/appearance-defaults.ts`), so the model gets the version that it had. The same defaults again still change nothing.
2. **OK in the image gallery still took an image of a list that is gone** (P3), as when the other model of the gallery is deleted meanwhile: the message stood in place of the thumbnails, and OK and Delete went by the list from before. A list that failed holds no image now (`ImageGalleryDialog.tsx`).

## Tests

- `packages/core/test/appearance-defaults.test.ts`: a default that left comes back to its place, first, in the middle, last, and alone.
- `apps/app-api/test/format-operations.test.ts`: three edits of the default figures, of which the last sets one back, taken back one after the other with the version from before each time.
- `apps/web/test/keptPlaces.test.tsx`: OK, Enter, and Delete in the gallery once its list is gone.
- Three one-line changes of the source each fail a test: a default that comes at the end, one that comes after the last instead of before the next, and the images of a list that failed.

## Archi

Nothing ported.

## Validation

- `pnpm check` passes: 8,585 unit and component tests (2 skipped) and the 32 of the performance suite.
- Not run on this commit: the smoke suite and the GUI specs of [the second round](commit-summary-570-parts-of-a-value-review-fixes-2.md), which the pull request's CI runs.

## Known limitations and follow-up

- The same happens on `main` to the ARM settings, to the formats of a figure, and to a default colour that is set back after an ARM setting was stored: issue [#645](https://github.com/SynArch-NL/WebArchi/issues/645).
