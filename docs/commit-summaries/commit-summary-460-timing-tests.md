# Commit summary: tests that decide by what the code does, not by the speed of the machine (#460)

## Scope

Issue #460: three unit tests failed on a loaded machine while the code was correct, because they decided by wall-clock time: the scan for comments that switch off the rule against the browser's storage (`scripts/lib/architecture-rules.test.mjs`), the refusal of forged archives on the upload routes (`apps/app-api/test/upload-reading.test.ts`), and the calls that label expressions add to the views of a concept (`apps/app-api/test/read-bounds.test.ts`). This workset changes those tests, the tests in the same files with the same pattern, and the other test files whose measured time a loaded machine stretched past their bound. Only tests and one test helper change; the code under test does not.

## Changes

- **`scripts/lib/eslint-directives.mjs`** (the helper that reads directive comments as ESLint does): a text without `eslint` is not parsed, as it holds no directive that switches a rule off or configures one. ESLint matches a directive's label as written (checked against ESLint: `/* ESLint-disable */` switches nothing off). Of the 295 source files that the architecture test reads, 15 hold `eslint`; the test went from some 1.9 s to 0.3 s alone. `scripts/lib/lint-listing.test.mjs` uses the same helper and gains the same.
- **`scripts/lib/architecture-rules.test.mjs`:** the test "is switched off by no comment in any of them" has a timeout of 30 s that states its reason: its first file with a directive loads the TypeScript parser, which took seconds on a loaded machine. The list of comments that switch nothing off gains `/* ESLint-disable no-restricted-syntax */`, the case on which the shortcut rests.
- **`apps/app-api/test/read-bounds.test.ts`:** the describe "what label expressions add" has a timeout of 60 s with its reason: each test reads every folder, concept, or view of Archisurance twice through the in-memory HealthyData, whose search walks every subject; the views of the 296 concepts take some 2 s alone and more than 5 s loaded. A count above its bound fails whatever the time. A reader over the two models alone was tried to make it cheaper and saved a fifth (2.3 s to 1.8 s); not kept.
- **`packages/archimate-io/test/archive-work.test.ts`:** the work of reading a forged archive is counted, not timed. A mock of `fflate` passes every call through and counts the compressed bytes that the reader hands the inflater and the inflaters of pieces that it sets up. The forty entries that name one stream of 64 MiB: one inflater, and less than half of the archive's bytes inflated (the stream of one entry is nearly the whole archive). The archive of 10,000 small entries: no inflater of pieces (setting one up per entry was the half second that the time bound guarded). The four billion declared entries: the problem `ArchiveTooLarge` alone shows that the count came before the walk, which would refuse the archive with another problem; the time bound is gone.
- **`apps/app-api/test/upload-reading.test.ts`:** the clock around each request (`REFUSED_WITHIN_MS`, 2 s) is gone. It counted the start of the reading process, which a loaded machine took past 2 s (the failure of the issue, 2,037 ms). What bounds the work of a refusal on the route is the budget of the reading (`BUDGET_MS`, 1 s), which the reading process measures from the moment it is ready: a reading past it is answered `FileReadTimeout`, not the archive's problem, so the status 400 with that problem shows that the refusal came within it. The comment on `BUDGET_MS` says so. Further:
  - the describe of the forged archives has a timeout of 60 s with its reason (the first reading starts the process; each test makes five readings);
  - in the test of the reading off the thread of the requests, the bound "health answered within the budget" is gone: the order of the answers (`importAnswered` still undefined when the other request is answered) says that the other request did not wait for the reading. The bound on the refusal at the budget leaves 10 s instead of 5 s for the start of the process, which the budget does not count; the reading of that file held the thread for 19 s;
  - the files that are read to their end (the models above the capacity, and the warnings and problems of 20,000 unknown elements) go to a second app with the app-api's own limits (5 s): on a loaded machine they crossed the budget of 1 s and were answered `FileReadTimeout` instead of what the reading finds.
- **`apps/app-api/test/models.test.ts`:** the refusal of a hundred thousand nested folders had a clock of 2 s around the request, with the same start of the reading process in it; the budget of the reading (5 s) bounds it, as above, and the clock is gone.
- **`apps/app-api/test/reads-at-once.test.ts`:** "reads the models and the grants at once" now records how each read was answered (once both were asked, or alone after 2 s) instead of timing the request. "reports a failure of the models at once" loses its clock of 1 s: a failure that waited for grants that never answer would never be answered, which the test's timeout catches.

### Each guard still fails on its regression

Temporary changes to the code, each reverted:

- `zip.ts`, the check of an entry's declared size moved after its whole stream is inflated (the message stays the same): `archive-work.test.ts` fails, 65,684 compressed bytes inflated where fewer than 34,096 are allowed. The old time bound passed this, as one stream takes 0.14 s.
- `zip.ts`, the stream inflated to its end without a refusal: `upload-reading.test.ts` fails on the first route with 503 (`FileReadTimeout` at the budget) instead of 400.
- `zip.ts`, the count of entries not checked: three tests of `archive-work.test.ts` fail on their problems.
- `zip.ts`, every entry inflated in pieces, also the small ones: the forged archive and the archive of 10,000 entries fail on the count of inflaters.
- `routes/models.ts`, the grants asked for after the models: "reads the models and the grants at once" fails with `['alone', 'together']`.
- A disable comment for the rule added to a source file of `packages/texts`, which held no `eslint` before: "is switched off by no comment in any of them" fails and names the file.

## Validation

- The changed test files, alone: all pass. Under load (sixteen threads that spin, on as many processors, beside the run of the test files): the three tests of the issue and every test of `upload-reading.test.ts`, `file-reading.test.ts`, `layout.test.ts`, `read-bounds.test.ts`, `reads-at-once.test.ts`, `models.test.ts`, `archive-work.test.ts`, `parse.test.ts`, and the exchange's `import.test.ts` and `template.test.ts` pass. Before the change, the same load failed the three tests of the issue and the capacity test of `upload-reading.test.ts`.
- `pnpm check`: see the pull request.
- **Not run:** the smoke suite. Only unit tests and a test helper change, no route, contract, GUI flow, or stack; no HealthyData commit applies.

## Known limitations and the rest of the pattern

Measured times that stay, each with a margin of at least ten times what it measures, or a bound that a regression needs:

- `apps/app-api/test/file-reading.test.ts` and `apps/app-api/test/layout.test.ts`: the refusal at a budget of 300 or 500 ms within 3 s (the process is started before the clock), and the refusal "at once" of a job beyond the queue within 500 ms, which must stay below the 1 s that the job ahead runs, so that a refusal behind it fails. Both passed under the load above.
- `packages/archimate-io/test/parse.test.ts`, `packages/exchange/test/import.test.ts`, and `packages/exchange/test/template.test.ts`: refusals of nested or forged input within 200 ms or 2 s, measured at 1 to 12 ms, with no process or network in the clock; a regression costs seconds to a minute.
- `apps/app-api/test/healthydata-client.test.ts`: 500 ms around a call whose clock is a fake one; the regression waits the real timeout.
- `apps/app-api/test/reads-at-once.test.ts`: the round trips of a read are told apart by the gaps between the starts of its calls (a new one after more than half of a simulated latency of 200 ms). A pause of more than 100 ms between two calls of one round trip would count one more. It passed under the load above; counting by the calls in flight would need the in-memory HealthyData to report when a call ends, which is more than this issue.
- The test timeouts of the app-api's slow suites (`{ timeout: 30_000 }` and the like) were not reviewed one by one; none failed under the load above.
