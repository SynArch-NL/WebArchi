# Commit summary: the review fixes of the connection prefixes in labels (#501)

## Scope

The fixes of the agent's own review of the pull request of #501. After the refutation one finding held (P2); the other three candidates were refuted: that keeping the first relationship of each class could choose another relationship than a walk of them (it cannot: the first relationship whose class holds the kind is the first of its class), that the reader gives relationships in ID order and not model order (as before this change, and recorded as a known limitation), and that building the index of a read's relationships is not counted (it runs once per read, linear in the relationships that the read fetched, as the read's other maps).

## Finding

**c-1 (P2): the connection prefixes still cost some five times their count, so a read that spends the budget took 4 to 8 s, where ADR-0022 choice 10 and the comment of `LABEL_READ_WORK` said one to three seconds and no longer named the gap.** It holds, and it is wider than the prefixes: every short label took far more time than it counted. Each pass of a label runs a dozen scans whatever its text, and each scan copied the renderer's regular expression (`matchAll`); a prefix's lookup took about a microsecond and counted as one match (`MATCH_WORK`, 128 characters). Measured before this fix with one harness (core's `renderLabelExpression` and one `labelBudget()` per read, three runs after a warm-up, time per character counted):

| Labels | Before | After |
| --- | --- | --- |
| 10,000 of a name and a documentation of 2,000 characters | 0.8 ns | 0.5 ns |
| 2,000 of `${wordwrap:20:${documentation}}`, 2,000 characters | 1.8 ns | 1.5 to 1.6 ns |
| 20,000 of 24 distinct matches (`$model`, `$view`, the folders, `$parent`, properties) | 3.0 to 3.1 ns | 1.2 ns |
| 20,000 of `${properties}`, four properties | 6.9 to 7.0 ns | 1.0 to 1.1 ns |
| 20,000 of `$model{properties}`, `$view{properties:…}`, and `${property:…}` | 4.3 to 4.5 ns | 1.1 ns |
| 50,000 of `${name}` | 31 ns | 1.2 ns |
| 20,000 of `$flow:target{name}` on a chain of relationships | 41 to 42 ns | 1.3 to 1.4 ns |
| 20,000 of every connection prefix on that chain | 4.0 ns | 1.0 ns |
| 20,000 of every connection prefix, concepts without relationships | 6.9 to 7.1 ns | 1.0 ns |
| 50,000 of `$flow:source{name}`, concepts without relationships | 91 to 94 ns | 1.6 to 1.7 ns |
| 20,000 tree labels of `${name}: ${documentation}`, 300 characters, render length 4,096 | 2.7 ns | 0.9 ns |

So a read that spends the billion characters of the budget takes 0.5 to 1.7 s, whatever its labels hold. Spending it: 200,000 figures with every connection prefix on the chain took 4.2 s before and 1.0 s after; 400,000 figures of the 24 matches 3.1 s before and 1.2 s after. The time is that of one machine under load, so the figures vary by some 20% between runs; the ratios between the kinds are what the counts follow.

Changes in `packages/core/src/label-expressions.ts`:

- `replaceMatches` finds the matches with the renderer's own expression (`exec` from its start) instead of `matchAll`, which copies the expression for each scan. Nothing else scans with that expression until the matches are found, and a scan that ends leaves it at its start. This took two thirds of the time of a short label.
- `PASS_WORK` (new, 1,024 characters): each pass of the renderers over a label counts against the read's budget, for the scans and the setup that a pass takes whatever its text.
- `PREFIX_WORK` (new, 512 characters): each prefix whose object a label looks up counts against the read's budget, once per prefix and label (`targetOf`), besides the relationships that a connection prefix looks at (`RELATIONSHIP_WORK`).
- Both count against the read's budget only, as the properties and the relationships do, not against the label's own bound, which follows its render length: a tree label of a short render length still renders.
- `LabelWork.passes` and `LabelWork.prefixes` (new, optional) count them for tests and measurements.
- The comment of `LABEL_READ_WORK` gives the measured figures: 0.5 to 1.7 ns per character counted for every kind measured, what it was before, and the margins of the large legitimate reads.

`MATCH_WORK` stays at 128: with the scan's copy gone and the passes and prefixes counted, the labels of many matches take 1.2 ns per character counted.

`docs/adr/0022-rendered-documentation.md`, choice 10: the cause that the review found, the two new counts and the scan, the time per character counted of each kind and of the budget (0.5 to 1.7 s), and the large legitimate reads with their new counts and margins.

## Large legitimate reads

Counted by the core test that keeps them within the budget (`keeps a large legitimate read well within the work of one read`) and with the same expressions in the harness:

- 10,000 labels of a name and a documentation of 2,000 characters: 453 million (427 million before), 0.3 s, a margin of two; the test keeps it below half the budget.
- 20,000 tree labels with a documentation of 300 characters, at the tree's render length: 193 million (142 million before), 0.2 s, a margin of five; the test now keeps it below a fifth of the budget (a sixth before).
- 10,000 labels of a name, its type, a property, and the documentation shown once under `${if:…}`: some 26 million more than before (829 million against 803 million with the test's documentation), no error text.
- 10,000 tree labels that show the documentation three times: some 26 million more, and all render.

## Tests

`packages/core/test/label-expressions.test.ts`, a new block (issue #501's review), by counts:

- A text without a match takes one pass and one with a match two; each pass counts at least `PASS_WORK` against the read's budget, which equals the work counted.
- A label of six matches with three prefixes looks up each of the three once; one of four connection prefixes on a concept without relationships looks up four, and each counts `PREFIX_WORK` against the read.
- A label at a render length of 7, whose own bound of 2,240 characters is less than its passes and its prefix count, still renders: they count against the read only.

Mutations, each failing a test of the block: the passes not spent against the budget (three tests); the prefixes not spent (two tests); the passes spent against the label's own bound (the render length test).

## Validation

- `packages/core`: `test/label-expressions.test.ts` (69 tests) and `test/label-patterns.test.ts` pass; `apps/app-api`: `test/reader-connection-prefixes.test.ts` and `test/reader.test.ts` (50 tests) pass. ESLint, Prettier, the type check of core, and `pnpm docs:check` passed on the changed files.
- `pnpm check` (after the last change to code): 5,741 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- No smoke run in this round: the reader is unchanged, and the change is to the count and to how a scan finds its matches, which the unit tests of the renderers cover; the pull request's CI runs the smoke suite and the GUI suite. No stack test, so no HealthyData commit for this round (the first workset's smoke used `main` at `b023406`).

## Known limitations and follow-up

- The weights are calibrated on one machine; the count follows the time per kind of label within a factor of about three (0.5 to 1.7 ns per character counted), not exactly.
