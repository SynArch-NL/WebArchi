# Commit summary: the second review fixes of the repair of a stored ID (#372)

## Scope

The fixes of the agent's second own review of pull request #458 (issue #372), at its commit of the first review fixes. Reviewers for correctness, for security and tests, and for the documents and the rules of the repository gave 6 candidates; a separate reviewer then tried to refute each. 2 findings held (both P3) and 4 were refuted: taking U+000B and U+000C when restoring (the export refuses such a model through Archi's model checker before its writer could drop a character, and a template gives new IDs), a generated client out of date with the contract (the generator leaves no difference), the contract of `invalidIds` on the name of a diagram object (Archi's name of a diagram object is its concept's), and an issue for the limitation of long IDs (a way out exists; its description is the first finding). Both findings are fixed.

## Changes per finding

- **An ID over 10,000 characters is not only from an old import (P3).** A `restore` carries its objects as open model objects whose IDs no contract bounds, and `replaceModel` does not ask the ID rule, as every restore takes any ID (ADR-0007, choice 4); so an editor can store an object with a longer ID, such as a relationship that the inverse of a delete brings back under another ID. The scope stays as decided: no bound on the IDs of a restore or a `replaceModel`. `docs/adr/0014-operations-api.md`, "A new ID for a stored object", and the comment of `MAX_STORED_ARCHI_ID_LENGTH` in `apps/app-api/src/models/operations-contract.ts` now say how such an object can arise, that the validation names it while `changeId` and `delete` cannot take it, and that the way out is to delete or replace what holds it (the object that contains it or a concept that it relates, the model, or a new model from a template). It stays a recorded limitation.
- **No test that the restoring form still refuses other characters that a file cannot hold (P3).** `apps/app-api/test/repair-stored-id.test.ts`: a `changeId` with `restore` and the ID `a` U+0001, `a` with an unpaired surrogate and `b`, or `a` U+000B `b` U+0001 is refused with `400` `InvalidText`, with no call to HealthyData, and leaves the object's version as it was.

Mutations: U+0001 added to the characters that the restoring form takes (`NON_XML_WHITE_SPACE` in `change-id.ts`), and the XML check skipped when the operation restores: each fails the new test, which passed with neither before.

## Validation

- Targeted: `apps/app-api/test/repair-stored-id.test.ts`, 13 tests; `pnpm docs:check`; `pnpm generate:check`; Prettier on the changed files.
- `pnpm check`: passed (376 test files, 5,491 tests, 2 skipped; the performance suite 24 of 24).
- The smoke suite is not run in this round: it runs in the pull request's CI, with HealthyData at the current `main` (`7befee5` at the time of this round). Nothing in the smoke step changed.

## Known limitations and follow-up

- An object stored with an ID of more than 10,000 characters, by an import before issue #326, a `restore`, or a `replaceModel`, is named by the validation but cannot be given a new ID by `changeId`; deleting or replacing what holds it removes it. A recorded limitation, not further work.
- The web does not show `invalidIds` yet (#459).
