# Commit summary: the measure scripts share one module (#322)

Closes #322: the last part of the plan in the issue. It builds on `docs/commit-summaries/commit-summary-322-read-and-operations-smoke-review-fixes.md`.

## Scope

- The eight measure scripts, `make-formatting-model.mjs`, and `scripts/record-web-fixtures.mjs` take from one module what each wrote for itself.
- Nothing patches the global `fetch` any more, and no measurement, no module of the smoke suite, and no shared helper calls through it by itself.
- The read measurements report how many matches a search found, not how many its page holds.
- Nothing of the app-api, the web, or the steps of the smoke suite changes.

## Changes

- **`tests/integration/measuring.mjs`** (new) holds:
  - the callers: `admin`, the first admin of the smoke stack, and `trilibre`, which makes the caller of the storage measurements with the test scripts' certificate. Both go through `createClient` of the smoke suite, so a credential goes to its own address only;
  - a timed request with Trilibre's part of it (`Server-Timing`), and what fails on another status than that of success: `read`, `operate`, `importFile`, `importModel`, and `deleteModel`;
  - the numbers (`summaryOf`, `timesOf`, `readsOf`), the log line, the file with the results, the check of the Trilibre that runs, and the large model;
  - `inventory`, which the mutation and the restore measurements had each: the elements, the views, and the element with the most relationships.
- **The ten scripts** hold what they measure, how often, and in which order. All ten are type-checked.
- **`scripts/lib/app-api-session.mjs`:** `installSession`, `anonymous`, and the header that marked a call are gone, with their tests. It is type-checked, and so is its test.
- **`eslint.config.mjs`:** the rule on the global `fetch` holds for all of `tests/integration/`, for `scripts/record-web-fixtures.mjs`, and for all of `scripts/lib/` but its tests. `smoke-suite.mjs` and `measuring.mjs` each switch it off for one line, where they hand it to their clients.
- **`scripts/typecheck-pending.json`** loses eleven files (43 to 32).
- **Tests:** `scripts/lib/measuring.test.mjs` (new), and in `scripts/lib/smoke-context.test.mjs` the wider lint rule and the two lines that switch it off.
- **`docs/testing.md`:** "How the measurements are built", and what the numbers of a search are.

## The number of matches

A search answers a page of 1,000 matches when it asks for no other number, and says in `total` how many there are. `measure-reads.mjs` reported the length of the page: 1,000 for both searches of the large model by text. `matches` is the total now, 3,646 and 2,134, and `answered` the length of the page. No other script reports the length of a page: the list of models, the issues of a validation, and the usage of property keys are answered whole.

## What differs in what a script reports

- **The sign-in is in no duration.** It was in the first one of each script, about 0.3 s: the read of the demo model, which `reads.json` reports by itself, took 324 ms before and 17 ms after.
- **The parsing of a JSON answer is in no duration.** It was in those of the reads, the restore, the images, the key rename, and the imports and templates of the exchange measurements. It is little: about 12 ms for an answer with 8 MiB of image data.
- **The median of an even number of runs in `restore.json`** is the upper of the two in the middle, as in the other scripts; it was the lower one. That is one rank of the thirty runs on Archisurance, and of the ten on the large model. The 95th percentile is one rank higher for some numbers of runs, such as 20, 40, and 60 (`WEBARCHI_RESTORE_TIMES`), and the same for thirty and ten.
- **A set-up call that fails ends the mutation measurements.** Eleven of them were not looked at. None failed in the run before.
- **An error of a clean-up** no longer takes the place of the error before it (`withCleanUp`), and a model that is not deleted ends the script everywhere; six scripts only logged the status or did not look.
- **The copy of Archisurance that `record-web-fixtures.mjs` imports is deleted.** Its `DELETE` named a JSON body and had none, which the app-api answers with `400`, and nothing looked at the answer: each recording left a model on the smoke stack.
- **The time limits** are 30 s for a `GET` and 330 s for anything else. Before, they were 30, 120, 180, or 330 s by script, and `record-web-fixtures.mjs`, two calls of `measure-key-rename.mjs`, and one of `measure-exchange.mjs` had none. The longest `GET` of the runs took 6 s.
- **The log** names an import of a model and the delete of one in the same words everywhere.
- **The two refusals that `record-web-fixtures.mjs` records** have to have their status, `409` and `400`.
- **The header `accept`** is `application/json` on every call. The app-api does not look at it for a file.

## Archi

Nothing ported.

## Validation

- **Every script before and after,** in two sessions of the stack lock, each on a fresh smoke stack with Trilibre at `337f3a1` (`origin/main`): the storage measurements in both scenarios, the restore with the large model, the mutations with their fixed ten and five rounds, and the others with one round. A recorder outside the repository noted every call with its method, address, body, caller, certificate, time limit, status, and number of Trilibre calls.
  - The 2,747 calls are the same, in the same order, with the same caller, body, and status, but for the one `DELETE` named above.
  - 83 of them reported another number of Trilibre calls, 81 of these by one or two, a search by three, and that `DELETE`. The same operation, repeated within one run, varies by one or two as well.
  - The files with the results have the same fields, and `answered` besides. What differs in them is the durations, the numbers of Trilibre calls, the IDs of the models, the commit of the app-api, and the number of matches.
  - `formatting.archimate` came out as it is in the repository, in both runs. Of the five fixture files of `record-web-fixtures.mjs`, three did too; `operations.ts` and `validation.ts` are the same before and after but for versions, times, and IDs. None of them is part of this change.
- **One difference in time that the scripts do not explain:** on the large model, the reads of the run after took the same time as before up to one moment, and from there on two to seven times as long (the search by name 6.0 s against 0.9 s, both with 48 Trilibre calls). The requests are the same, one at a time, so it lies behind the app-api or in the load of the machine; it was not looked into.
- **31 mutations,** each found by a unit test or by the lint rule in one. Among them: the sign-in inside the first duration, a sign-in at every call, a file sent as JSON, a read or a delete that passes with another status, a limit of a read on a write, the median of the lower half, a page's length as the matches, a certificate taken once, a sketch among the views, the lint rule off for the measurements or the recorder of fixtures, and a third place that switches it off.
- `pnpm check` with `CI=true` passes: 7,609 unit tests in 435 files (2 skipped) and 32 performance tests.
- Not run: the smoke suite and the GUI tests here. Of the suite, only the two lines change that hand the global `fetch` to its clients; it runs in the pull request's CI.

## Known limitations and follow-up

- `record-web-fixtures.mjs` records one field more than the committed fixture of a dry run of a delete has, before and after this change alike: the fixtures are from 2026-10-31, and the app-api has answered it since. They stay as they are.
- The measurements in the browser (`tests/gui/measure/`) have their own helpers. They are no part of #322.
