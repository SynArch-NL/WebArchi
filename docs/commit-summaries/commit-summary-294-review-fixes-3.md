# Commit summary: the third review's fixes of the entry-point limits (#294)

## Scope

The agent's third review of pull request #356, of its two newest commits: the merge of `main` (`d423103`) and the second round of review fixes (`b96ccac`), which added the refusal `LayoutTooDeep` and a bound on the start of the layout process. A light, focused review, as the pull request had two full ones: one reviewer read the merge's resolution and those fixes, ran the real layout module and its process, and tried to refute its own candidates. Six of eight were refuted (the merge lost or doubled nothing, and the request log of `main` meets no line of this branch with an address; only a stack overflow is taken for a graph that is too deep, the process is replaced without cost to the next layout; `503` is consistent with the other refusals of the layout and recorded; a slow start does not cycle; the OpenAPI document matches the contract; the mocked layout still proves the route's mapping), and two findings held, both low.

## The findings and what changed

1. **(P3) The documented depth that the layout still takes did not hold at the head.** The comment on `LayoutTooDeep`, ADR-0014 (the table of limits and the paragraph on the depth of a graph), and a comment in the test said that a chain of 7,000 objects is laid out and one of 8,000 is not, as the second review measured; at the head the third review found the boundary between 6,300 and 6,400. The number follows the engine's version and its stack. **Changed, the texts:** they say "some thousands", give both measurements as measurements, and say that the number is none of this decision. The same sentence in the summary of the second round's fixes stands as that review's measurement. Behaviour and tests were right: the test lays out a chain of 20,000, and the contract says "some thousands".
2. **(P3) The test of a graph that is too deep depended on the test before it.** It asked for the running layout process without making sure that one runs, so it failed when run alone, and where the test before it is skipped it no longer showed that the process is replaced. **Changed:** the test lays out a small view first and requires a running process before the deep graph. It passes alone and in the file.

No runtime code changed. No Archi source is involved.

## Validation

- `apps/app-api/test/layout.test.ts`: the test alone (1 passed, 13 skipped, where it failed alone before) and the file (14 passed).
- `pnpm check`: passed, 3626 unit tests with 2 skipped and the 20 performance tests.
- Not run again: the smoke suite, which passed on `b96ccac` (161 of 161 steps and the GUI flows `generate-view`, `import-model`, `import-results`, `templates`, and `library` with HealthyData `main` `f6071c6`); this commit changes a test, comments, and ADR-0014.
- The depth was not measured under the Node of the container image, whose minor version may differ: one more reason for no number in the record.

## Known limitations and follow-up

- As in the summaries before: the cost of reading an uploaded archive (#358), the cost of an operation per object (#359), the depth that operations leave in a stored model (#360), and a restore without targets (#361).
