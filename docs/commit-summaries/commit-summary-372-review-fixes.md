# Commit summary: the review fixes of the repair of a stored ID (#372)

## Scope

The fixes of the agent's own review of pull request #458 (issue #372), at its first commit. The review had reviewers for correctness, for security and tests, and for the documents and the rules of the repository; a separate reviewer then tried to refute every candidate. Of 12 candidates, 8 findings held (2 of P2, 6 of P3) and 4 were refuted: the restoring form taking white space, `.`, and `..` (twice; a recorded choice of ADR-0007 and ADR-0014, whose length part is the first finding below), the whole read of the model before its target is found (a decided cost, as an import into a model), and the single link of the index row. All 8 are fixed.

## Changes per finding

- **No length bound on the IDs of `changeId` (P2).** An ID of millions of characters made the version of the renamed object longer than a string can be (`500`), and an ID that the rule refuses was refused only after the model was read and renamed. `apps/app-api/src/models/operations-contract.ts`: both IDs of the operation, the target's and the new one, have at most 10,000 characters (`MAX_STORED_ARCHI_ID_LENGTH`), refused by the contract (`400` `InvalidRequest`) before anything is read; the bound is fifty times the 200 of a new ID, so the inverse still gives back a long stored ID. `apps/app-api/src/models/change-id.ts`: a new ID that no new object may have is refused as `400` `InvalidObject` before the model is read, as the build of every operation refuses it again afterwards. ADR-0014, "A new ID for a stored object", records the bound with what was not chosen, and that an object stored with a longer ID cannot be repaired this way.
- **The undo of a repair of an ID with U+000B or U+000C (P3).** Such an ID is white space to the rule, so the validation names it and `changeId` repairs it, but the inverse was refused as `InvalidText`. The form that restores now takes these two characters; every other character that a file cannot hold stays refused, also when restoring. ADR-0014 says so.
- **The name of a diagram object or connection in `invalidIds` (P3).** It was empty, as these classes store no name; `invalidIdsOf` in `apps/app-api/src/models/catalog.ts` now gives the name of the concept that the object shows.
- **The web's follow-up without an issue (P2).** The first commit summary links #459 in its choice 7 and its known limitations.
- **The smoke step said to delete its models (P3).** The first commit summary now says that the suite's last step deletes them, which the code does.
- **ADR-0014's list of the restore forms that a client may send (P3).** It now names `changeId` with `restore`, and why that gives an editor nothing that the role does not.
- **ADR-0011's row of the validation (P3).** It now names `invalidIds`; its bound of HealthyData calls is unchanged, as the versions are computed from the triples read.
- **The choice of `invalidIds` over a ninth Validator check (P3).** ADR-0007 records it as choice 8 of "The repair of such an ID".

The first commit summary was changed for the two findings on it (a missing issue link and a wrong statement about the smoke step), as they ask.

The generated client is regenerated (`pnpm generate:app-api-client`) for the bound and the description of `changeId`.

## Tests

`apps/app-api/test/repair-stored-id.test.ts`:

- a new ID that no new object may have, or that a file cannot hold (U+0001, and U+000B without `restore`), is refused with no call to HealthyData;
- an ID of 10,001 characters, as the new ID with `restore` and as the target, is refused by the contract with no call to HealthyData; an ID of 10,000 characters is given by the form that restores and given back by its inverse;
- an actor stored with `a`, U+000B, `b` is named, repaired, exported, imported again, and undone like the other kinds;
- the model of every kind names the folder, view, diagram object, and profile with their names, the diagram object with that of its actor.

Mutations: without the contract's bound, 3 tests fail; without the early refusal, 1; without taking U+000B and U+000C when restoring, 1; without the concept's name, 1.

## Validation

- Targeted: `apps/app-api/test/repair-stored-id.test.ts`, 12 tests; `pnpm docs:check`; `pnpm generate:check`.
- `pnpm check`: passed (376 test files, 5,490 tests, 2 skipped; the performance suite 24 of 24).
- The smoke suite is not run in this round: it runs in the pull request's CI, with HealthyData at the current `main` (`7befee5` at the time of this round). Nothing in the smoke step changed.

## Known limitations and follow-up

- An object stored with an ID of more than 10,000 characters is named by the validation but cannot be given a new ID by `changeId`; a new model from a template gives it one.
- The web does not show `invalidIds` yet (#459).
