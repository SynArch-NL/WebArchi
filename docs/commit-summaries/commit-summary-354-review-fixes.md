# Commit summary: the review fixes of the documentation preview bound (#354)

## Scope

The fixes of the agent's own review of pull request #468 (issue #354). The review had reviewers for correctness, security and tests, and documentation and the rules of this repository; a second agent tried to refute every finding. Eleven candidates went to the refutation: seven hold, three were refuted (the app-api's unbounded filling of Markdown tables, pre-existing and now issue #475; nested `q` elements missing from the measured shapes, within the measured second; the deviation from Archi not repeated in the ADR's deviation bullet, which the commit summary records as AGENTS.md asks), and one was merged into another as its duplicate. All seven are fixed.

## Changes

- **A cut text's reference links** (correctness-1): ADR-0022 choice 10 and its Consequences now say that a reference link in the shown start whose definition lies beyond the cut shows as its text, and why collecting the definitions of the whole text was not chosen (it parses the whole text, which the bound avoids, and an unclosed title of a definition is the input of one of markdown-it's advisories).
- **A row whose cells are all empty** (correctness-2): beyond the bound on empty cells, such a row lost every cell and rendered as an empty `tr`, which a browser draws without height. The rule in `apps/web/src/markdown.ts` now keeps its first cell, so the row still shows; that is one cell more per such row, which the length of the text bounds. A new test in `apps/web/test/markdown.test.ts` spends the bound and renders a table with an empty row; it fails without the change.
- **The note's count of characters** (correctness-3): the note below a cut preview counted UTF-16 code units and called them characters. `characterCount` in `apps/web/src/model/markdownPreview.ts` counts code points (a pair as one, half of a pair as one), and `PreviewCut` uses it for both numbers, computed once per text. The bound itself stays in code units. A new test in `apps/web/test/documentationPreview.test.tsx` checks the count and the note for a text of 6,000 characters outside the basic plane; it fails with the counts in code units.
- **The performance cases** (security-tests-2): the seven cases of `apps/web/test/markdown.performance.ts` decided by a wall-clock bound of 2 s, which the filled tables reached on a loaded machine with correct code, while three cases passed without the cut they guard. They now measure the work instead of the time: the output's text, white space aside, is at most 10,000 characters, and its elements are at most 20,000 (the preview's bound and `EMPTY_END_CELLS`, now exported). Without the cut, every case fails: the text is 19,000 to 125,000 characters, and the filled tables exhaust the test worker's memory. Without the bound on empty cells, the filled tables make 331,551 elements and fail. The timed cases of markdown-it's advisories are unchanged.
- **The follow-up issues** (docs-rules-1): ADR-0022 choice 10 links issue #474 (`wrapText`) and issue #475 (the app-api's `markdown-text.ts`) and says why this decision leaves them. The first commit summary of this pull request, `commit-summary-354-documentation-preview-bound.md`, named them as "reported for issues of their own" without a link, which AGENTS.md requires: it now links them.
- **The times of the table with spans** (docs-rules-2): choice 10 now says that its times were measured again for this choice with one script for every shape, that choice 1's came from an earlier measurement whose share of the first row and whose machine were not recorded, that either measurement rules out 50,000 characters, and that the bound of 10,000 rests on the Markdown tables that markdown-it fills up.
- **The ADR index** (docs-rules-4): the row of ADR-0022 in `docs/adr/README.md` names the preview's bound (issue #354).

No Archi source is ported. No deviation from Archi beyond the one the first commit summary records.

## Validation

- `apps/web/test/markdown.test.ts`, `apps/web/test/documentationPreview.test.tsx`: the new tests pass, and fail under the mutations named above.
- `apps/web/test/markdown.performance.ts`: 12 of 12 pass alone; all seven new cases fail with `previewedText` returning the whole text, and the filled tables' case fails with no bound on empty cells.
- `pnpm check`: passed, 5526 unit tests with 2 skipped, and 31 performance tests.
- No smoke run in this round: the change touches no app-api route, contract, or GUI flow that a smoke step exercises, and the pull request's CI runs the smoke suite and the GUI suite. No stack test was run, so no HealthyData commit was used in this round; the smoke run of the first commit used HealthyData `main` `7befee5`.

## Known limitations and follow-up

- Those of the first commit summary, unchanged; issues #474 and #475 hold the two places that this issue does not bound.
