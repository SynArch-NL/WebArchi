# Commit summary: the review fixes of the replaceModel budget (#470)

## Scope

The fixes of the agent's own review of pull request #486 (issue #470), a full review by reviewer agents per angle (correctness, regressions, and edge cases; security; tests; documentation), whose findings a second agent tried to refute. Five findings held after the refutation, three P2 and two P3; the candidates that the refutation dropped are not listed here. Every finding is handled in this workset: two are fixed in the documents alone, with their follow-up in issues, and three in the tests. No behaviour of the app-api or the web changes.

## Findings and what changed

- **correctness-1 (P2): an undo or redo that finds the reading process busy is now refused with `503` `FileReadBusy`, and the web loses the step.** Before #470 a `replaceModel` never waited for a reading. The web's command stack (`packages/editing/src/command-stack.ts`) takes a step from its history before it sends it and does not put it back on a refusal, so the step is lost in the web. Not fixed in the web here, as that is outside this issue: issue #487 keeps a step that is refused as busy. ADR-0010 records the limit, and the first commit summary's choice, which said that a conflicting undo "sent again gets its `409`", now says that this holds of the API but that the web cannot send it again.
- **security-docs-1 (P2): ADR-0010 said that "the model's size is guarded where it grew".** That was not true: the app-api cannot tell an undo from any other `replaceModel` (ADR-0014, issue #386), and its write, like that of every operation, is held only to HealthyData's own limit, so any editor can set a content far above the capacity budget with one `replaceModel`. ADR-0010 and its row in `docs/adr/README.md` now say so, with the bounds that remain (the limit on a request, the 100,000 items of an operation, the time and memory of a reading), and that whether an operation may grow a model past the capacity budget is open in issue #488. No behaviour changes for it.
- **tests-1 (P2): the test that writes a content above the capacity budget depended on the wall clock.** Its 40,000 actors took 2.5 s of the 5 s budget of a reading at a load of about 10, so a machine twice as slow would fail it (#460). The test's app now has a capacity budget of 20,000 triples (a new `tripleBudget` option of `operationsApp`, 200,000 by default), and the content is 4,000 actors, still above that budget: the reading took 0.22 s and the undo 0.16 s at a load of 9, more than twenty times within the budget. The test file states that margin.
- **tests-2 (P3): what travels back from the reading process was partly tested.** A new test in `replace-model-budget.test.ts` renames an object that existed before and adds an image with one `replaceModel`: its answer names the object with its version after the change and the one before (`versions`, which the web follows its own change by, #448), the inverse removes the image (`images.remove`), and the undo answers the versions back and takes the image away. Another test checks that the reading process runs a `replaceModel` with the limits of the capacity budget: under a budget of four million triples its heap is 2,048 MiB, after a reading under the default budget set it to 1,024.
- **security-docs-2 (P3): `docs/testing.md` said that the arrays inside the objects that an operation carries are bounded by the limit on the body alone.** Since issue #359 they count together against the 100,000 items of an operation, and no record of an operation has more than 100,000 keys (`operation-size.ts`); the sentence now says so.

## Tests

Mutations, each run against `replace-model-budget.test.ts`, which fails under each:

- `versions: []` in the result of `replaceContent` (`model-replacement.ts`): the versions test fails.
- `remove: []` in `inversePartsOf`: the versions test fails on the inverse's images.
- `{}` in place of `{ tripleBudget }` for the limits in `buildReplaceModel` (`model-import.ts`): the limits test finds a heap of 1,024 MiB.
- The capacity check of option 2 (`ModelAboveCapacity` above the budget) still fails the test above the capacity budget, as its content stays above the app's budget, which the test asserts of the stored triples.

## Validation

- Targeted: `apps/app-api/test/replace-model-budget.test.ts` (5 tests) passed, with each mutation above failing it.
- `pnpm check`: passed (381 test files, 5,592 tests passed and 2 skipped; the scripts' 7 files, 31 tests; lint, formatting, types, dependency-cruiser, `pnpm docs:check`, and `pnpm generate:check`).
- No smoke run in this round: no flow changes, only tests and documents; the pull request's CI runs the smoke suite. The HealthyData commit of the first workset's smoke run was `7befee5649575969492edeeb7a3d47a11d9b09bf`.

## Known limitations and follow-up

- A step refused as busy leaves the web's history: issue #487.
- Whether an operation may grow a model past the capacity budget: issue #488, waiting for the owner.
