# Commit summary: iteration 9, review fixes

## Scope

The fixes of the Claude review of pull request [#13](https://github.com/SynArch-NL/WebArchi/pull/13), the complete diff of iteration 9 against `main` (code review skill, extra-high effort), on the branch `iteration09`. Nine findings; seven are fixed, two are not, with their reasons below.

## Findings fixed

1. **Correctness, high: a move with several destinations could create a cycle of folders.**
   - **The defect:** the subtree check of `buildMove` used the chains of the destinations as read before any move. One operation that moved folder X into Y and Y into X passed both checks, and left the two folders inside each other, detached from their top-level folder.
   - **The fix:** each folder move is now checked against the folders above its destination after the earlier moves of the same operation. A move into a folder below a folder moved before it in the same operation is refused too.
   - **Where else:** a compound checks against its overlay, which already holds the earlier moves; checked in the existing compound tests. No other operation changes the container of a folder.
2. **Correctness, medium: the restore skipped the XML 1.0 text check.**
   - **The defect:** a restore stored the client's objects as they came, so a control character in a name or documentation made the model unexportable.
   - **The fix:** every text of a restored object, and of what it contains, is checked as the other operations check theirs (`400 InvalidText`).
   - **Where else:** every other write already checks its texts. The texts of a duplicate come from stored texts plus " (copy)". The model name of `POST /api/models` is checked in the importer.
3. **Correctness, medium: the first edits of a model without a last change were not serialised.**
   - **The defect:** the lock of ADR-0014 is that every write deletes triples of the model that it read. A write built on an earlier read then meets a missing triple and is built again. An imported or installed model has no last change yet, so its first write deleted no triple of the model. A write that committed between the reads and the dry run of another was then not detected: in memory both elements got place 0 and the model two last changes; on HealthyData the shapes refuse two last changes, so the second write answered `400 ValidationFailed` instead of being retried.
   - **The fix:** such a write also replaces the model's class triple, which every model has.
   - **Where else:** every operation writes its last change through the same function, the compound included. The delete of a model writes no last change and deletes everything it read.
4. **Test coverage: moves with several destinations.** New tests cover two folders moved into each other, and a folder moved below a folder that moved before it.
5. **Reuse: mapping helpers duplicated by this pull request.** `CLASS_BY_IRI`, `predicateOf`, and `chunked` are now in `apps/app-api/src/models/mapping.ts`, used by `operations.ts` and `deletion.ts`. The older copies in `reader.ts` and `catalog.ts` predate iteration 9 and stay, to keep the read models out of this fix.
6. **Simplification: the read smoke imported the app-api's reader for one constant.** It now states the two calls of the check as its own constant.
7. **Docs: the audit row of `docs/testing.md`** names the audit after the deletes of the cleanup.

## Findings not fixed

- **Efficiency, low: finding a free place in a folder reads every child of the folder.**
  - HealthyData has no search that answers only the positions, or their maximum.
  - A stored next position on each container would change the mapping and every write of a list.
  - Measured: a new relationship in the Relations folder of the largest model takes 0.68 s, within the budget.
  - Kept as a candidate if a budget is missed.
- **Efficiency, low: the model route reads the model's own triples three times.**
  - Sharing one read between the check and the route would make the check a part of each route instead of a wrapper around it.
  - The extra call costs about 10 ms.

## Main changes

- **`apps/app-api/src/models/operations.ts`:**
  - the folder check of `buildMove` uses the containers after the earlier moves;
  - `assertXmlTexts` checks the texts of a restore;
  - `lastChange` replaces the model's class triple when the model has no last change yet.
- **`apps/app-api/src/models/mapping.ts` (new):** the shared mapping helpers.
- **`tests/integration/read-smoke.mjs`, `docs/testing.md`:** as above.

## Tests

- **`apps/app-api/test/moves.test.ts`:** the two cases of nested moves answer `400 IntoOwnSubtree`. This fails without the fix.
- **`apps/app-api/test/deletion.test.ts`:** a restore with `\u0007` in a documentation answers `400 InvalidText`. This fails without the fix.
- **`apps/app-api/test/compound.test.ts`:** a create that commits between the reads and the dry run of another, on a model without a last change. Both go through, at different places, with one last change and one class triple of the model. Without the fix, both elements took place 0.
- **`apps/app-api/test/memory-healthydata.ts`:** a `beforeDryRun` hook, so that a test can put a write between the reads and the dry run of another.

## Validation

- **`pnpm check`:** passed with 1161 tests and the 6 performance budgets.
- **Integration smoke:** 65/65 steps on a smoke stack rebuilt from clean.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a323979`.
