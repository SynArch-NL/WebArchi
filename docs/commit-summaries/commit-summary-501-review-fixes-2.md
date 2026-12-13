# Commit summary: the second review fixes of the connection prefixes in labels (#501)

## Scope

The fixes of the second round of the agent's own review of the pull request of #501. After the refutation one finding held (P3, all-4, in the review text); the refutation notes of the other candidates are with the review.

## Finding

**all-4 (P3): ADR-0022 choice 10 kept the figures of before the first review fixes for the read that shows a documentation three times, and did not say that its model tree variant was within about 2% of the budget.** It holds. With the work of the passes and prefixes counted (`PASS_WORK`, `PREFIX_WORK`), 10,000 view labels of a name, its type, a property, and a documentation of 2,000 characters shown three times gave 2,245 error texts (2,088 on `main`), not "some 2,100", and the same labels in the model tree took 979 million of the billion (953 million on `main`), not "some 890 million": a model of more than some 10,200 such concepts, instead of some 10,490, would give error texts in the tree.

As a read that spends the budget now takes about 0.5 to 1.7 s, where it took 4 to 8 s before the first review fixes, the budget is raised:

- `LABEL_READ_WORK` (`packages/core/src/label-expressions.ts`) is 1.5 billion characters, where it was a billion. Its comment gives the time of a spent budget (1.5 to 2.6 s), the time of the review's chain (some 2.5 s), and the margins of the large legitimate reads, the three-times tree read included.
- `docs/adr/0022-rendered-documentation.md`, choice 10: the counts of the three-times read at a billion (2,245 error texts in a view; 979 million in the tree, a margin of 2%), **Chosen:** 1.5 billion, with the time of a spent budget, the chain, and the counts and margins of the large legitimate reads at 1.5 billion; **Not chosen:** keeping a billion (the tree labels of such a model give error texts from some 10,200 concepts on), or two billion (more than 3 s for a read that spends it, at the slowest kind measured). The number of tree labels at their bound that one read holds is now some 17,400.

## Measurements

Two harnesses, both with core's `renderLabelExpression` and one `labelBudget()` per read, three runs after a warm-up (the median time), on a shared machine under load:

| Read | Work | Time | Errors |
| --- | --- | --- | --- |
| 10,000 labels, name and documentation of 2,000 | 410 million | 0.25 s | 0 |
| 20,000 tree labels, documentation of 300 | 178 million | 0.19 s | 0 |
| 10,000 labels, documentation once under `${if:…}` | 751 million | 0.9 s | 0 |
| 10,000 tree labels, documentation three times | 979 million | 0.6 s | 0 |
| 10,000 view labels, documentation three times | 1,290 million | 0.65 s | 0 (2,245 at a billion) |
| spent: 400,000 labels of many matches | 1.5 billion | 2.1 to 2.6 s | |
| spent: 4,000,000 labels of a name | 1.5 billion | 2.2 to 2.5 s | |
| spent: 200,000 labels with every connection prefix | 1.5 billion | 1.5 to 1.6 s | |
| spent: 40,000 labels of `${wordwrap:…}` | 1.5 billion | 2.3 to 3.4 s | |
| spent: 700,000 labels of one prefix, no relationships | 1.5 billion | 2.6 to 4.0 s | |
| the review's chain, 200 labels (52 render) | 1.5 billion | 2.4 to 4.9 s | |

The higher figure of each range came under a load average of 11 to 14 on the machine; the same chain took 2.7 s at a billion under that load, against the 1.7 s recorded before. Without that load a spent budget took 1.5 to 2.6 s (1.0 to 1.8 ns per character counted), which choice 10 records with the loaded figure beside it.

## Tests

`packages/core/test/label-expressions.test.ts`:

- `keeps a large legitimate read well within the work of one read`: its bounds, fractions of the budget, are tightened so that they still guard the same counts (the view below a third, where it was a half; the tree below a seventh, where it was a fifth), and it renders the same 10,000 labels in the model tree with their documentation three times: none gives the error text, and they take less than 0.7 of the budget (some 940 million with the test's documentation). With the budget back at a billion this test fails.
- `bounds a read of the review's chain to the work of a few dozen of its labels`: the budget holds the work of some 53 of its labels, below 60, where it held 35, below 40.

`apps/app-api/test/reader.test.ts`, `shares one bound of work among the labels of a read, and renders the tree short (#484)`: a view of 600 labels of 108 kB of documentation no longer spent the budget, as all 600 rendered, so the view has 800, of which some 710 render and the rest give the error text. The test takes some 5 s on a loaded machine, as the view spends the larger budget and the tree and the search convert each documentation again, so it has a timeout of 20 s, as the other long tests of the file.

## Validation

- `packages/core`: `test/label-expressions.test.ts` (69 tests) passes; the mutation (`LABEL_READ_WORK` back to a billion) fails the large legitimate read test.
- `apps/app-api`: `test/reader.test.ts` (49 tests) passes.
- `pnpm check` (after the last change to code): 5,741 unit tests passed and 2 skipped, and the scripts' 32 tests passed. A first run before the change to the app-api test failed only that test (all 600 labels rendered).
- No smoke run in this round: the change is a constant, its comment, the ADR, and core's tests; the pull request's CI runs the smoke suite and the GUI suite. No stack test, so no HealthyData commit for this round (the first workset's smoke used `main` at `b023406`).

## Known limitations and follow-up

- The times are measured on one shared machine and vary with its load by up to some 60%; the budget bounds work, which the time follows within a factor of about three per kind of label.
