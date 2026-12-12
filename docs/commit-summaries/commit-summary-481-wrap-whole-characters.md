# Commit summary: wrapping a long word never splits a character (#481)

## Scope

Issue #481: `wrapText` in `packages/notation/src/text.ts` broke a word wider than its line at UTF-16 code units, so a break could fall between the two halves of a surrogate pair (an emoji drew as two replacement characters) or between a letter and its combining mark. Every label of a figure, note, or group wraps through it, in both shells, the previews and thumbnails, and the image export. #474 kept that behaviour and named it as a known limitation.

## Changes

- **`packages/notation/src/text.ts`:** a word that has to be broken is first split into grapheme clusters with `Intl.Segmenter` (`characterEnds`), and the search of #474 counts characters in clusters instead of code units. A break inside a word now falls only between clusters, so an emoji, an emoji sequence joined by zero-width joiners, a flag, and a letter with its marks stay whole. The doubling and halving search (`longestFitting`) is unchanged; `longestFittingPiece` tries the clusters past the first count that does not fit, counts their letters by code point as before, and stops at `WIDENING_LETTERS` letters or where a cluster would end beyond `WIDENING_UNITS` code units past that count. For a word of single-unit characters the pieces, and the measurements, are the same as before.
- **A character wider than the line** takes a line of its own, whole, and is clipped by the box, as a single letter wider than the line already was. A cluster of 10,000 combining marks, or of 10,000 zero-width non-joiners (which join the cluster before them), is one character: it is measured a few times, never broken, so its work stays linear.
- **`packages/notation/test/text.test.ts`:**
  - a new block "breaking a word between whole characters (#481)": an emoji and a letter with a combining mark at a line of three units, which ended inside them; an emoji sequence joined by zero-width joiners and a flag at several widths; a word mixing all of them at every width from 0 to 59 with the monospace and the estimated measures, checking that the lines rejoin into the word, that their clusters are the word's clusters, and that no line starts with a mark or a second half or ends with a first half; and a character of 10,000 marks wider than the line, which takes a line of its own within a budget of measured characters.
  - the budget tests of #474 for words of 10,000 marks or zero-width non-joiners now expect one line (one cluster), and a word of 10,000 word joiners, each a cluster of its own, keeps the bound of `WIDENING_UNITS` under test.

Choices:

- **Chosen: grapheme clusters (`Intl.Segmenter`).** A reader sees a cluster as one character, and only clusters keep a letter with its marks, an emoji sequence joined by zero-width joiners, and a flag whole. `Intl.Segmenter` is in every engine that draws views (the browsers the web supports and Node for the image export) and in the TypeScript library the repository targets (ES2024); segmenting is linear in the word's length and runs only for a word that has to be broken.
- **Not chosen: code points.** It keeps surrogate pairs whole, but still separates a mark from its letter and splits joined emoji sequences and flags, which the issue names as a defect too.
- **Chosen: a cluster wider than the line takes a line of its own, whole.** It extends the rule that a piece holds at least one character, and costs one search per cluster.
- **Not chosen: breaking an over-wide cluster between code points.** It would detach the marks the change sets out to keep, for a case that only an unusual text reaches; the clipped line shows as much as the box allows either way.

The comparable places that cut text at a length or width, checked:

- Every wrapped label goes through `layoutLabel` and `wrapText` (`packages/notation/src/scene.ts`), so the classic workbench, the touch shell, the figure previews, the template thumbnails, and the image export of a view are all covered by this change. A connection's label, a group's tab, and the legend measure their text without breaking it (`connection-labels.ts`, `figures.ts`, `legend.ts`). No other place in `packages/notation` slices text.
- `apps/app-api/src/models/reader.ts` cuts the rendered text of a model tree node at 256 code units (`MAX_RENDERED_TEXT`), which can split a surrogate pair at its end. That is outside this issue's scope (the app-api, not the wrapping) and is reported as other work.
- The error messages of `packages/healthydata-client/src/api.ts` cut HealthyData's answers at 80 and 500 code units, and `apps/app-api/src/work-process.ts` keeps the last 4,000 of a process's errors: diagnostics, not drawn text, left as they are.

No Archi code is ported: the word wrapping stays rebuilt from the behaviour of draw2d's `TextFlow` (EPL-2.0), not copied.

## Validation

- The new tests fail on the wrapping of `main` (all five of the new block). With characters taken as code points instead of clusters, four of them fail (all but the emoji). With the bound of `WIDENING_UNITS` disabled, the word of 10,000 word joiners goes over its budget.
- The notation's tests, the frozen drawings among them, pass unchanged: no frozen drawing holds a word broken inside a pair or a cluster.
- `pnpm check` passed (383 test files, 5,669 tests passed and 2 skipped; the performance tests 7 files, 32 tests).
- `pnpm compare:archi` was not run: no frozen drawing or demo view changes.
- No smoke run: the change is internal to `packages/notation`; the pull request's CI runs the smoke and GUI suites. No stack test ran; HealthyData `main` at the time: 7befee5.

## Known limitations

- The model tree's rendered text is still cut at 256 code units in the app-api (above): issue #493.
- Grapheme clusters follow the engine's Unicode version, so a cluster formed by characters newer than the engine may still break between its parts there.
