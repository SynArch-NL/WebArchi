# Commit summary: the review fixes of the timing tests (#460)

## Scope

The fixes of the agent's own review of the pull request for #460 ("Claude review"): reviewers by angle (correctness; security and tests; documentation and the rules of the repository) raised nine candidate findings, and a second reviewer that tried to refute each left eight, all P3; one was refuted (the nested-folders archive, now bounded by the budget of a reading instead of a clock of 2 s: the regression of its test, no depth limit, still fails it). Only tests, a test helper's comment, and commit summaries change.

## Findings and what changed

- **The archive of 10,000 entries lost its only guard against a slow read other than an inflater per entry** (`packages/archimate-io/test/archive-work.test.ts`). The read of that archive is bounded again, by the processor time of the test's process around the read alone (`process.cpuUsage`), not the clock: other processes on a loaded machine barely stretch it. Measured at some 0.29 s (the garbage collector's threads count in it; the clock showed 0.13 s), 0.33 to 0.36 s beside sixteen processes that spin on sixteen processors, where the clock showed 0.34 to 0.44 s; the bound is 1.5 s. The test also checks that no more compressed bytes are inflated than the archive holds.
- **A hold of the request thread before the hand-off was no longer noticed unless it lasted the whole reading** (`apps/app-api/test/upload-reading.test.ts`, the reading off the thread of the requests). Each route's import is bounded by the processor time of the test's process from the request to its answer, below the budget of the reading (1 s): the reading runs in another process, so what this process spends is the work on the thread of the requests. Measured at 8 to 31 ms, also under the load above. A refused file on every route first starts the reading process and loads the routes' modules, which cost this process most of a second of its own. The order of the answers stays, and so does the bound of 10 s for the start of the process around the refusal at the budget.
- **The comment on `BUDGET_MS` claimed more for the budget than it shows.** It now says that the budget catches a refusal that comes only after seconds of work, and that a smaller excess, such as the first entry inflated to its end before its size is checked, stays within it and is caught by the reader's test by the bytes it inflates.
- **Timeouts in `upload-reading.test.ts` lacked their reason, and a test moved to the app with the app-api's own budget kept the default of 5 s.** "answers the first problems and warnings of a file, and how many more there are" has the timeout of 60 s of its describe's other tests; a comment above that describe says what those timeouts guard and why their value, and the timeout of 30 s of `beforeAll` says why too.
- **The list of remaining time bounds missed some.** The first commit summary now lists the bound of `packages/exchange/test/validate.test.ts` (equal to the default timeout, so the timeout is the guard), the longest delay of a timer in `file-reading.test.ts` and `layout.test.ts`, and the polling deadlines of `session-limits.test.ts` and `model-events-held.test.ts`, each with its margin.
- **Two counts were wrong.** The forged archives' tests make five and four readings, not five each; the tests of "what label expressions add" read every folder, concept, and view with labels and every concept and view and the top-level folders again without, not each twice. Corrected in the first commit summary and in the comment of `apps/app-api/test/read-bounds.test.ts`.
- **The JSDoc of `eslintDirectives` still said every text is parsed** (`scripts/lib/eslint-directives.mjs`). It now says that a text without `eslint` holds no directive and is not parsed, so it has none also when it would not parse, and that the file is named in the error only for a text that holds `eslint`.
- **The validation left `pnpm check` to the pull request, and a known gap linked no issue.** The first commit summary records that `pnpm check` passed. The explicit test timeouts of the app-api's slow suites are said to be no measured time of the code but a bound against a test that never ends, set well above the default of 5 s, and so not the pattern of the issue nor work that the list leaves. The part of this finding about counting the calls in flight was refuted: that note names an alternative not chosen, not work.

The first commit summary (`commit-summary-460-timing-tests.md`) was changed where these findings showed it wrong or incomplete: the two counts, the record of `pnpm check`, and the list of the bounds that stay.

### Each new guard fails on its regression

Temporary changes to the code, each reverted:

- `packages/archimate-io/src/zip.ts`, every entry unpacked from a copy of the archive (`unpackEntry(bytes.slice(), entry)`): the archive of 10,000 entries fails with 2,755 ms of processor time where less than 1,500 are allowed. The old time bound of 2 s passed this change (1.2 s on the clock).
- `apps/app-api/src/models/file-reading.ts`, a busy wait of 1.5 s before `readings.run` in `readTemplateFile`: the test of the reading off the thread of the requests fails for the import of a template with 1,519 ms where less than 1,000 are allowed. No test caught this before.
- `apps/app-api/src/models/import.ts`, the route of the import of a model, the same busy wait before `readModelFile`: the same test fails for the import of a model with 1,518 ms.

## Not fixed

None: all eight findings that held are fixed.

## Validation

- `apps/app-api/test/upload-reading.test.ts` (6 tests), `packages/archimate-io/test/archive-work.test.ts` (12 tests), `scripts/lib/architecture-rules.test.mjs` and `scripts/lib/lint-listing.test.mjs` (39 tests): pass, also beside sixteen processes that spin on sixteen processors (three runs of each of the first two).
- `pnpm check`: passed.
- Prettier and `git diff --check` on the changed files: clean.
- **Not run:** the smoke suite, which runs in the pull request's CI; only tests, a comment, and summaries change, no route, contract, GUI flow, or stack, so no HealthyData commit applies.

## Known limitations

- Processor time is not wholly independent of the machine: a processor shared with another thread of its core, or a cold cache, makes the same work take somewhat more of it. Under the load above it rose by a fifth at most; the bounds leave four times and thirty times that.
