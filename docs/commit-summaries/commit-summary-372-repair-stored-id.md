# Commit summary: an object stored with an ID that the import refuses can be given a new ID (#372)

## Scope

Issue #372, found by the review of pull request #371 (#326). Since #326 the import and the operations refuse an object ID with white space, `.`, `..`, or more than 200 characters. A model stored before that can hold one: its export is not imported into WebArchi again (`ModelCheckFailed`), an object with a long ID is named by no route, and a model with white space in an ID answers `500` `StoredModelInvalid` at its export. The only way out was a new model from a template, which gives every object a new ID.

This workset adds the repair: the validation of a model names such objects, and the operation `changeId` gives one a new ID in place, with every reference following and an inverse. The rule at the import is unchanged.

The branch is `feat/372-repair-stored-id` from `main` at `fef01e8`.

## Changes

- **`packages/model-rdf/src/rename.ts`:** `idChangeOf(model, { kind, from, to })`, the triples of a model with one object under a new ID: the IRI of the object and of every object without an ID that it owns (`<object IRI>/<list>/<index>`), every reference to them, and the literal of the Archi ID. Every other triple is returned as it is.
- **`apps/app-api/src/models/change-id.ts`:** the builder of `changeId`. It reads the model's triples whole, as an import into a model does, refuses what is listed below, renames with `idChangeOf`, and writes the difference with the last change of the model. The answer gives the object under its new ID with its version, and every object that refers to it with the version it had (`previous`); the inverse is a `changeId` back with `restore`.
- **`apps/app-api/src/models/operations-contract.ts`:** `ChangeIdOperation`, in a section of its own after `replaceModel`, with a target of a folder, concept, view, component, or profile whose ID is not bounded by the 200 characters of `ArchiId`, since a stored one can be longer. `apps/app-api/src/models/operations.ts` dispatches it (three lines) and lists it among the types that are no text edit.
- **Refusals:** an object whose ID a new object may have, unless the operation restores, `400` `NotApplicable`; a new ID that no new object may have, `400` `InvalidObject` (the existing check of every operation on the `mdl:archiId` that it adds); one that a file cannot hold, `400` `InvalidText`; an ID that an object of the model has, the model's own included, `409` `ObjectExists`; an object that the model lacks, `404` `ObjectNotFound`; another version, `409` `ConflictingChange` with the conflict.
- **`apps/app-api/src/models/catalog.ts` and `read-contract.ts`:** the validation answers `invalidIds` beside the issues, whatever checks are asked: each object whose ID no new object may have, with its kind, ID, class, name, problem, and version. The version is there because no address names an object with a long ID. The export of a model with white space in an ID still answers `500` `StoredModelInvalid`; its message now names those IDs (five at most) and the repair.
- **`packages/core`:** `ARCHI_ID_PROBLEMS`, the list of the problems for the contract (`ids.ts`); `withIdsRenamed(model, map)`, the renaming by ID that `withNewIds` did inline, now shared with the test of `idChangeOf` (`new-ids.ts`).
- **`packages/editing`:** the tables of every operation type decide `changeId`. `reads-of.ts`: everything but the images is read again. `own-versions.ts`: the target's version is expected, and the objects that refer to it are followed as changed in something that no edit depends on (`other`).
- **The generated client:** `pnpm generate:app-api-client`.
- **`apps/web/test/fixtures/validation.ts`:** the recorded validation of the demo model gains `invalidIds: []`, which a new recording gives, as the demo model holds no such ID. This fixture is changed by hand on purpose, not recorded again.
- **Documents:** ADR-0007, "The repair of such an ID", with choices 5 to 7; ADR-0014, "A new ID for a stored object"; the row of `docs/adr/README.md` for the IDs; a row of the smoke suite in `docs/testing.md`.

No Archi source was ported. Archi has no command that changes an ID. `withIdsRenamed` is part of the port of `UUIDFactory.generateNewIDs` that `new-ids.ts` already holds, split out without a change.

## Choices

1. **The form of the repair.** **Chosen:** an operation of the operations route with its inverse, one object per operation, the new ID given by the client as for a create. **Not chosen:** a step of the validation that repairs, because a GET writes nothing (`AGENTS.md`). **Not chosen:** new IDs for all such objects at once, because one per object keeps the inverse and the client's choice of the ID.
2. **Which objects.** **Chosen:** only an object whose stored ID no new object may have, but any in the form that restores. **Not chosen:** any object. An ID is how an import that updates, and every other copy of the model, finds the object. A new ID for a good one would separate them without a word.
3. **How the change is made.** **Chosen:** the stored triples are renamed. **Not chosen:** the way of `replaceModel` (the whole model in memory, checked, and mapped again). Mapping again renumbers the positions that deletes and moves left with gaps, which changes the versions of objects that do not refer to the renamed one. The checker and the mapping also refuse white space in the ID of any other stored object, so a model with two such objects could not be repaired one at a time.
4. **Where the validation names them.** **Chosen:** a list `invalidIds` beside the issues. **Not chosen:** a ninth check of the Validator. The checks are those of Archi's Validator, each with its preference and texts in the web; a check of WebArchi's own would change the web's Validator panel, which this issue does not ask for (below).
5. **The export of a model with white space in an ID.** **Chosen:** it stays `500` `StoredModelInvalid`, with a message that names the IDs and the repair. A file writes references as IDs separated by white space, so it cannot hold the model, which is what the code says. **Not chosen:** a new code or a `4xx` status, which would change the contract of the export for a state that the validation now names. **Not chosen:** a file with broken references.
6. **What the answer names.** **Chosen:** the object under its new ID as a new target, and the objects that refer to it with their earlier versions. An object with an ID longer than a target of the contract takes is left out, because the contract's `VersionedTarget` refuses it and no other route or operation names it; the inverse carries the version that a `changeId` of it expects.
7. **The web.** **Chosen:** not in this issue. Its acceptance criteria are the operation and the validation's naming, tested through the routes. Showing `invalidIds` in the Validator panel with a repair action is follow-up work (#459).

## Tests

- `packages/model-rdf/test/rename.test.ts`: for an object of every class with an ID in each of the 14 reference models, the triples that `idChangeOf` gives equal the mapping of the model renamed by `withIdsRenamed`, and nothing names the old IRI. For the IDs `.`, `..`, 201 characters, `a b`, `a/b`, and `%2E`, the renamed triples read as the renamed model, and renaming back gives the triples that were stored. Mutations: without the renaming of the owned IRIs, 6 tests fail; without the renaming of the literal of the ID, 20 fail.
- `apps/app-api/test/repair-stored-id.test.ts`: route tests over a stored model seeded with each of the four kinds of ID on an actor that has a property, a specialization, a folder, a relationship, and an object in a view with a connection. For each kind: the validation names the object (also when only one check is asked); after the repair the object is read by its address with its property, the view shows the new ID, the validation names nothing, and the export answers `200` and imports again with `201`; the inverse gives the ID back, and the export is the same file or the same refusal as before. A model with a folder, a view, a diagram object, and a profile with such IDs is repaired object by object, with the versions that the answers give, and undone as one compound. The refusals above, and the export message. Mutations: without the check that the new ID is unused, 3 tests fail; without the check that the object needs a new ID, 1 fails; without the renaming of references, 6 fail.
- `apps/app-api/test/own-versions.test.ts` (a run of `changeId`, the form that restores, on Archisurance's actor), `round-trip.test.ts` (a step for the role), `request-limits.test.ts`, `packages/editing/test/reads-of-table.test.ts`: the counts of the operation types go from 49 to 50.
- `apps/app-api/test/unreadable-file.test.ts`: a comment on the limitation, now that it has a repair.
- `tests/integration/smoke-suite.mjs`: a step through HealthyData. An actor is given `a b` by the form that restores, the validation names it, the export answers `500`, the repair gives it a new ID that its view shows, the export imports again, and the undo gives the ID back. Both models are left to the suite's last step, which deletes every model that the suite imported.

## Validation

- Targeted: the tests of `packages/model-rdf`, `packages/editing`, and the app-api's operation, validation, and ID tests, as above; typecheck of the app-api, the editing package, and the web.
- `pnpm check`: passed (376 test files, 5,488 tests, 2 skipped; the performance suite 24 of 24). Two earlier runs failed on one test only, `scripts/lib/architecture-rules.test.mjs` ("is switched off by no comment in any of them"), which ran past its 5 s timeout under the machine's load; alone it passes in about 2 s on this branch and 3 s on `main`, and the third run passed whole.
- The smoke suite on a fresh smoke stack with HealthyData `main` at `7befee5`: 169 of 169 steps, the new step of the repair among them. Its first run failed at the last step, which deletes the models that the suite imported: the new step deleted its two models itself, so the last one's delete answered `404`; the step now leaves them to it.

## Known limitations and follow-up

- The web does not show `invalidIds` yet and offers no repair; a client that is not the web can send `changeId` (#459).
- A model holding objects with white space in their IDs still answers `500` at its export until each object is repaired.
- The form of `changeId` that restores takes any ID, as every restore does (ADR-0007, choice 4), so an editor can still store such an ID in their own model that way.
