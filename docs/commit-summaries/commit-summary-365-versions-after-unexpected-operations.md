# Commit summary: an edit right after an operation that carries no expected version meets no conflict with the user's own change (#365)

## Scope

Issue #365, found by the review of pull request #362 (#304). The client follows the versions that its own edits make (`OwnVersions` in `packages/editing`), so that an edit sent before the panel has read the object again does not meet the user's own earlier change as a conflict. It followed only the objects whose versions an operation expects. An operation that changes an object without expecting its version left nothing to follow, and the next edit of that object, built on the read before the operation, answered `409` on the user's own change.

What each operation type that carries no `expected` changes of the objects that exist was established from the app-api's code and by running each on a stored copy of Archisurance, comparing the version of every object before and after (the runs are now the contract test below):

- **No object that exists changes:** `restore`, `createElement`, `createFolder`, `createView`, `createRelationship`, `duplicate`, `addComponents`, `paste` (both forms), `generateView`, `addImage`, and `deleteImage`. A new object takes its place by triples of its own (`mdl:container` and `mdl:position` on the new object), and a place that another object has sends it to the end of its list (`ListPlaces`), so the folder, view, or component that receives it keeps its version, and so do the objects beside it. An image has no version, and a new specialization of a paste has an Archi ID of its own. The issue's premise that `createElement` changes its folder, `addComponents` its view, and a paste what it pastes into does not hold.
- **Objects that exist change:** `changePropertyKeys` (every object with a renamed or deleted key; its answer named them, without the version before), `importModel` with an update and `importCsv` (every object that they update, the model included with `updateAll`; their answers named none), and `replaceModel`, the inverse of both (its answer named none, so an undo of an import left the own changes of the objects it set back unforgotten).

The comparable places, the types that carry an `expected` and change objects beyond the ones they expect, were looked for in the builders and by the same runs: `deleteProfile` changes the concepts that had the specialization, `invertRelationships` the connections of the relationships, and `reconnect` the relationship of the connection and its connections in other views. Their answers named those objects without the version before. They are the same defect and are fixed here with the same means. No other type changes an object that it neither expects nor answers: the round trip of every type of the contract now holds that (below).

## Changes

- **The answer gives the version before** (`apps/app-api/src/models/operations-contract.ts`, ADR-0014). An item of an operation's `versions` has an optional `previous`: the version that the object had, given for an object that the operation changed without expecting its version. The app-api client and its OpenAPI snapshot are generated again (`packages/app-api-client`).
  - `changePropertyKeys` gives it for every object whose keys it changes, and `deleteProfile` for the concepts that lose the specialization (`rewriteConcepts`, only for a concept whose version the operation does not expect; `createProfile` expects all of its concepts).
  - `invertRelationships` and `reconnect` give it for the connections and the relationship that they change through their inner `setConnectionEnds`, from the versions that the app-api read and expected itself (`withPrevious`); not for the reconnected connection, which the client expects.
  - `importModel`, `importCsv`, and `replaceModel` answer every object that the model held before and after them whose version they changed, with `previous` (`changedObjects` in `model-import.ts`, one pass over the triples before and one over those after, as `objectVersions` computes versions). An object that they add or take away is not named, so the answer follows the model and not the file.
  - A compound keeps, for an object that an earlier operation of it changed, what that operation gave of its version before: none for an object that it expected or made.
- **The table decides what these operations change** (`packages/editing/src/own-versions.ts`). A type without an `expected` that changes objects is an `AnsweredVersionsDecision`, and a type with one may name `answered` beside `changes`. `OwnVersions.record` follows every answered object with a `previous` whose version the operation does not expect, from that version, with the changes that the table names, exactly as from an expected one:
  - `changePropertyKeys`: the values of the properties when it only renames keys, as the properties stay in their places, so that only a whole list built from the read (`setProperties`, `setPropertyLists`) is not moved on; also the list when it deletes keys, which moves the places, so that a property addressed by its place is not moved on either.
  - `importModel` and `importCsv`: everything, as an update may change any of an object, the model's ARM settings and appearance defaults included; only an edit that depends on nothing that was read, such as a rename, is moved on.
  - `deleteProfile`: the specialization of the concepts, a field. `invertRelationships` and `reconnect`: the ends of the connections and of the relationship (`other`).
  - The eleven types that change no object that exists stay `NO_OBJECT_VERSIONS`, with the reason in the table's comment.
  - An object that one operation of a compound expects and another changes without expecting it is followed from the expected version with both changes.
- **ADR-0014** names `previous` in the answer and says which objects get it and why a new object changes no object that exists.
- **`docs/testing.md`** names the new runs of the contract test and the new GUI step.

Nothing was ported from Archi.

## Tests

- `packages/editing/test/own-versions.test.ts`: per type that follows objects without an expected version, the own operation, then each of six edits of the changed object built on the earlier read: moved on where it does not depend on the change, kept (the conflict) where it does. A rename, a specialization, a value at a place, a removed property, a property at the end, and a whole list, after `changePropertyKeys` that renames and that deletes, `importModel`, `importCsv`, and `deleteProfile`; the connections and the relationship after `invertRelationships` and `reconnect`; the model's ARM settings kept and its purpose moved on after an import; a version that someone else made and another object left alone; nothing recorded for a type that changes no object that exists, whatever the answer says; the compound of an expected and an unexpected change of one object; and the undo of an import forgetting what it set back.
- `apps/app-api/test/own-versions.test.ts`: every type whose schema carries no `expected`, and every type that the table follows beyond its `expected`, runs on a stored copy of Archisurance with properties and a specialization. Each object whose version the run changed is in the answer with its new version, and with `previous` where the operation does not expect it; the table follows such objects exactly when the run changes some; recorded as the client records it, an edit that depends on nothing, built on the version before, is moved on to the version after, and the app-api takes the moved-on renames of the concepts (`200`); and the undo answers every object that it changes, after which nothing of them is moved on. A new type without an `expected` fails until it has a run here, and a type that the table says changes nothing fails when its run changes an object.
- `apps/app-api/test/round-trip.test.ts`: every operation of the round trip of every type of the contract is held to the same answer: each object whose version it changed is in its answer, with `previous` where it does not expect it (helpers `versionsOfEveryObject` and `unansweredChanges` in `operations-app.ts`).
- `tests/gui/specs/properties-manager.spec.ts`: Client's Properties tab shows its property "Owner"; Manage... renames the key to "Responsible" while the reads after it are held; the value is edited in the table, which still shows the read from before, and "Set Property Value" is done with no message; once the reads arrive, the table and the stored concept show "Responsible" with the new value.

Mutations, each restored afterwards:

- `OwnVersions.record` that ignores `previous`: the editing package's test fails (23 of 108) and the contract test fails (6 of 170: `changePropertyKeys`, `importModel`, `importCsv`, `deleteProfile`, `invertRelationships`, `reconnect`).
- The app-api without the changes to `operations.ts` and `model-import.ts` (no `previous`, imports answering nothing): the contract test fails for the same six, and the round trip fails at `invertRelationships`; with only the operations' answers missing, it also failed at `changePropertyKeys`.
- `changePropertyKeys` decided `NO_OBJECT_VERSIONS` in the table: the contract test fails for it (the run changes two concepts that the table does not follow).
- `createFolder` taken out of the runs: the test that every type without an `expected` has a run fails, naming it.

## Validation

- `pnpm check`: passed (unit tests 5352 passed, 2 skipped, in 366 files; 24 passed in 7 files).
- Smoke stack, fresh, with HealthyData at `7befee5` (`origin/main`, checked by `pnpm healthydata:check`): `pnpm smoke:integration` 166 of 166 steps; the GUI suite's `properties-manager.spec.ts` 2 of 2 in the desktop project, the new step included. The rest of the GUI suite was not run here; the pull request's CI runs it whole.
- The GUI step was not run without the fix: the GUI runs only once, in the smoke run above. What it reproduces, an edit expecting the version from before a change of keys, fails without the fix in the contract test (above).
- `pnpm exec vitest run test/own-versions.test.ts` in `packages/editing`: 108 of 108 (73 before). In `apps/app-api`: `own-versions.test.ts` and `round-trip.test.ts` 171 of 171; the operations' other tests touched by the answers (`property-key-operations`, `profile-operations`, `connection-operations`, `import-into-model`, `csv-routes`, `compound`, `specializations`, `operations-undo.property`, `request-limits`, `operations`, `model-connections`): 108 of 108.
- The type checks of `packages/editing`, `apps/app-api`, `apps/web`, and `tests/gui`; `eslint`, `prettier --check`, and `git diff --check` on the changed files; `generate-app-api-client.mjs --check`; `node scripts/check-docs.mjs`: clean.

## Known limitations and follow-up

- A redo of such an operation forgets the own changes of the objects it changes, as every undo and redo does; an edit after a redo, built on a read before it, still conflicts, as after any redo.
- The answer of an import names every object that existed and that it changed; an import that updates many objects answers as many items. The request carries the whole file, so the answer stays smaller than the request.
- The GUI step holds the reads after the change, so that the edit is certain to come before them; without the hold the read usually arrives first, and the step would pass without the fix.
