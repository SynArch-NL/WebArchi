# Commit summary: a restore without targets answers 400, not 500 (#361)

## Scope

Issue #361, found while working #294 (pull request #356), in the milestone "Quality review 2026-12". A `restore` took an empty `targets`, but its inverse is a `delete` of those targets, and a delete takes one target at least. The route checks the inverse against the operations contract before it writes anything (ADR-0014, "No edit is stored without an inverse that the answer can carry"), so such a restore passed the request's check, failed its inverse's, and answered 500 `StoredModelInvalid` where the contract should have refused the request.

The branch is `fix/361-restore-without-targets` from `main` at `28b2faa`.

## The finding, reproduced

A new case in `apps/app-api/test/deletion.test.ts` deletes a concept, empties the `targets` of the restore that the delete answers, and sends it, alone and inside a compound: on `main` the answer was 500 `StoredModelInvalid` ("The delete that would undo this edit does not fit the operations contract").

## Changes

- **`apps/app-api/src/models/operations-contract.ts`:** `RestoreOperation.targets` takes one item at least (`minItems: 1`), as `DeleteOperation.targets` does; its description says why. A restore without targets is now refused by the contract, 400 `InvalidRequest`, before any read.
- **`apps/app-api/test/deletion.test.ts`:** the case above now expects 400 `InvalidRequest` and an unchanged store, for the restore alone and in a compound.
- **`apps/app-api/test/inverse-minimums.test.ts`** (new): a table names, for every list of every operation (the compound included), the lists of its inverse that the builders fill from it. The test fails for a list that the table does not name, or that the contract does not have; for a list that takes fewer items than an inverse's list that it fills; and for a guard (below) where none is needed.
- **`packages/app-api-client/openapi/app-api.openapi.json`, `packages/app-api-client/src/generated/types.gen.ts`:** regenerated (`pnpm generate:app-api-client`): the `minItems` and the description.
- **`docs/adr/0014-operations-api.md`:** the rule that an operation takes no fewer items in a list than the lists of its inverse that it fills, or its builder keeps them from being short, with the test.

Comparable places, every list of every operation against its inverse (the table of the new test):

- Lists whose inverse fills the same list (`setProperties`, `move`, `setBounds`, `reparentComponents`, `reorderComponents`, `setBendpoints`, `setConnectionEnds`, `setArmSettings`, `setPropertyLists`, `replaceModel`, `compound`) have the same minimum on both sides.
- `delete`, `duplicate`, `addComponents`, and `invertRelationships` take one item at least and fill lists that take as many or fewer.
- Two operations fill a stricter list from lists that may be empty, and their builders keep it from being short, so the contract cannot say it: `paste`, whose snapshot lists may each be empty; and `changePropertyKeys`, whose `renames` and `deletes` may be empty, answers a `changePropertyKeys` without either as its inverse when no list changes, not a `setPropertyLists` without lists. The table records both as guards. (Corrected by the review fixes, `commit-summary-361-review-fixes.md`: this commit said that `canPaste` kept the paste's inverse from being short, but a paste that `canPaste` took could add nothing, and the empty `delete.targets` of its inverse answered 500; the review fixes refuse it.)
- The restores that the app-api builds itself always name one target at least, so the stricter contract refuses none of them: the inverse of a delete names the delete's own targets, which take one at least (its objects may be more, with what was deleted with them); `addComponents`, `paste`, and `generateView` name what they add (each component, each copied concept, the new view), and add one at least. (Corrected by the review fixes: this said that every one of them named a target for each restored object, which the inverse of a delete does not.)
- `restore.objects`, `generateView.elements`, and the lists of `createProfile` fill no list of their inverse.

No other list of an operation took fewer items than the inverse that it fills, but for the paste that adds nothing, which the review found (above).

## Validation

- `pnpm exec vitest run` in `apps/app-api` of `inverse-minimums`, `deletion`, `operations-undo.property`, `operations.property`, `compound`, `own-versions`, `request-limits`, `components`, and `restore-places`: 200 tests pass.
- Mutation: without `minItems: 1` on `RestoreOperation.targets`, the new case of `deletion.test.ts` fails (500) and so does the new contract test ("restore.targets takes 0, delete.targets 1").
- `pnpm check` (with `pnpm generate:check`): passes; 349 test files, 5112 tests passed and 2 skipped, and the 20 performance tests.
- Smoke: `pnpm smoke:integration` on a fresh smoke stack with HealthyData at `main` `f6071c6`: 163 of 163 steps pass. No GUI flow changed, so no GUI spec was run.

## Known limitations and follow-up

- The table of the new test is kept by hand from the builders: it says which inverse list an operation fills, which the contract cannot say. A new list in an operation fails the test until the table names it, so its author decides.
