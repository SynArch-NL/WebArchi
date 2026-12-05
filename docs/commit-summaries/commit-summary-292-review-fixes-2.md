# Commit summary: the second review fixes of the documents' status and their check (#292)

## Scope

The own review of pull request #342 (issue #292), round 2, at head `73d2448`: reviewers per angle (correctness and scope, tests, the documents' truth, the agreements), then a refutation of every finding. 8 findings survived, one medium and seven low (three of them lowered from medium by the refutation); 0 candidates were refuted. All 8 are fixed in this commit; of finding 2 a name without a slash stays unchecked, as before, and of finding 7 the date of HealthyData's #37 stays.

## Findings

1. **Agreements §9 said the view of 500 objects gets its own settle time with phase D** (medium, `docs/development-agreements.md`). Held: phase D is carried out (#210 to #214, #73 closed) and set no such time; only the dated measurement of phase C promised it. §9 now says that the time is set for a view of Archisurance, that the view of 500 objects has none of its own, what phase D measured (shown again 0.59 s after the release, 2026-11-27), and that whether it gets one is **#347**. #347 is new (labels `finding`, `waiting-for-user`, `performance`, milestone "Performance plan"), with the options and the advice. The performance plan's section 4.5 and its status line name it as well. `docs/measurements/performance-phase-c.md` stays as the record of its day.
2. **The check never checked a path relative to its document's folder** (low, `scripts/lib/doc-paths.mjs`). Held. In a document below the root, a span whose first part is no top-level entry but an entry of the document's own folder is now read relative to that folder: `pki/wait-for-files.sh` in `infra/docker/README.md` is `infra/docker/pki/wait-for-files.sh`. On this tree that adds 30 spans (23 under `infra/docker/pki/`, 3 under `docs/commit-summaries/`, 4 under `tests/gui/fixtures/`), all of which exist; with `infra/docker/pki/wait-for-files.sh` taken away, the check reports its three mentions. A top-level entry comes first. The report names such a path as it was read (`` `pki/gone.sh` (infra/docker/pki/gone.sh) ``). Stays: a name without a slash, such as `web-config.sh` in the Docker README, is no path for the check, as `docs/testing.md` says, for the reason that round 1 gave for root-level files; and a span relative to a folder that was removed altogether is not checked, as its first part is then no entry.
3. **A span that names only a top-level folder was never checked** (low, `scripts/lib/doc-paths.mjs`). Held for the code comments, which promised every reference to a removed top-level folder. A top-level folder alone with its slash (`archi-master/`, `tests/`) is now a path; a folder of the tree exists by definition, so only one of `TOP_LEVEL_FOLDERS` that is gone is reported. The comments and the test that held `docs/` as no path are corrected.
4. **The answers to questions 2 and 3 of #333 were in no row of the ADR index** (low, the commit summary of the change). Held: the pull request settles an open decision, and AGENTS.md has the pull request that settles one record the outcome in the index. The index's "Other decisions" has the row "The status of work in the documents": no status of open work in the README and the plans, a dated status line for a plan with open work, a plan whose work is done closed as a record, with links to the development plan §8, the agreements §13, and the commit summary. Not held for the CI change, which `docs/testing.md` ("CI") documents and the index's row "When CI runs on a pull request" links.
5. **The touch shell plan said that the measurement closed T11** (low, `docs/touch-shell-plan.md`). Held: #179 closed with T11's first pull request, #209, on 2026-11-25, before #73 closed and before the measurement (#255). The sentence now says that the measurement, the last part of T11's list, came after #73, when #179 had already closed with #209.
6. **The layout lists put every measurement in `tests/integration/`** (low, `README.md` and agreements §5). Held: the view, drag, and touch measurements are in `tests/gui/measure/`. The lists now say that `integration/` holds the measurements of storage and the app-api's routes, and `gui/` the measurements in the browser (`measure/`).
7. **The development plan dated the merge of #20 one day after the refinement of iteration 17 that was made from it** (low, `docs/development-plan.md`). Held: #20 was merged on 2026-10-17 at 22:06 UTC; the plan took the local date. It now says 2026-10-17, which agrees with the refinement and, as the other merge dates of the "Afterwards" lines do, with UTC. Stays: HealthyData's #37 "(2026-10-24)" in `infra/docker/README.md`, the local date of its merge commit, which no document contradicts (the refutation did not uphold that part).
8. **No test covered the error path of `scripts/check-docs.mjs`** (low). Held: `scripts/lib/check-docs.test.mjs` runs the script in a folder where Git finds no repository (`GIT_CEILING_DIRECTORIES` stops it at the test's own folder) and expects exit 1 with Git's error, and nothing on standard output.

## Changes

- `scripts/lib/doc-paths.mjs`: `folderEntries` (the entries of every folder that holds a file); `repositoryPath` takes the document's folder and its entries, reads a path relative to it, and takes a top-level folder alone with its slash; `missingPaths` takes the entries; the module's header and the comment of `TOP_LEVEL_FOLDERS`.
- `scripts/check-docs.mjs`: the top-level entries from `folderEntries`, the entries given to `missingPaths`, and a relative path reported as it was read.
- `scripts/lib/doc-paths.test.mjs`: a top-level folder alone; a span relative to its document's folder (a top-level folder first, a name that is no entry, `..`, a placeholder, the root); `folderEntries`; the report of a relative path and of a top-level folder alone. `scripts/lib/check-docs.test.mjs`: a removed top-level folder named alone, a relative path that does not exist, and a folder where Git finds no repository; the helper takes the folder without `git init`.
- `docs/testing.md`: the check's rules (a top-level folder alone, the relative path, a name without a slash) and the test of the script's error.
- `docs/development-agreements.md` §5 and §9, `README.md`, `docs/performance-plan.md` (status line and section 4.5), `docs/touch-shell-plan.md`, `docs/development-plan.md`, and `docs/adr/README.md` as the findings say.
- On GitHub: #347 opened.

## Tests

Shown to fail without the fix, then restored (`git diff` equal before and after): with a top-level folder alone not taken (the condition `slash === path.length - 1` back), 4 of the 29 tests of `doc-paths.test.mjs` and `check-docs.test.mjs` fail; without the relative path, 3 fail; without `process.exitCode = 1` in the script's catch, the new test of Git's error fails.

## Validation

- `pnpm check` passed: the generator checks, typecheck, lint, formatting, `pnpm docs:check` (61 Markdown files, two layout lists), the architecture rules, 3421 unit tests with 2 skipped, and the 20 performance tests.
- The targeted tests `pnpm vitest run scripts/lib/doc-paths.test.mjs scripts/lib/check-docs.test.mjs scripts/lib/repository-layout.test.mjs scripts/lib/ci-workflow.test.mjs`: 53 passed.
- `node scripts/check-docs.mjs` on the tree: exit 0. With `infra/docker/pki/wait-for-files.sh` or `docs/commit-summaries/commit-summary-iteration20-plan-review-fixes.md` taken as absent (in a script over the tree's documents, nothing removed), the check reports their mentions in `infra/docker/README.md` and `docs/end-user-authentication-plan.md`.
- The dates and closings were read from GitHub: #20 merged 2026-10-17T22:06Z; #179 closed by #209 on 2026-11-25; #73 closed 2026-11-27; #255 closed 2026-11-30.
- Prettier and ESLint on the changed scripts; `git diff --check` clean.
- No smoke run, so no HealthyData commit applies: the fixes change documents, the check of the documents, and its tests; no route, stored data, fixture, or runtime contract changes.

## Known limitations and follow-up

- The check still sees a span on one line only, neither reference-style links nor the targets of Markdown links, and no name without a slash. A span relative to a folder that was removed altogether is not checked.
- Whether the view of 500 objects gets a settle time of its own is #347, the user's decision.
- The rewrite of the development plan is #346; §11 of the agreements is #309.
