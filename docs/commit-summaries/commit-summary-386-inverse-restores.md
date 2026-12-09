# Commit summary: the undo of an edit works in a stored model that already breaks a rule (#386)

## Scope

Issue #386, found by the property test of undo of #325 (pull request #378), in the milestone "Quality review 2026-12". A stored model can break a rule that a new edit is asked, as an imported file can: a junction whose relationships the relationship rules do not allow together. In such a model the user could invert or move a relationship at that junction (200), and the undo was refused, because the inverse, a `setConnectionEnds` back to the earlier ends, was asked the relationship rules as a new edit is (400 `InvalidRelationship`). The edit left the history and could not be undone. ADR-0014 decides the case ("An inverse puts back what was stored, not what a new edit may give"); `setConnectionEnds` had no `restore` form. The issue also asks to check every comparable inverse and to give one that is refused the same way the same form.

The branch is `fix/386-undo-restores-connection-ends` from `main` at `606983c`.

## The finding, reproduced

`apps/app-api/test/inverse-restore.test.ts` (new) imports a model file through the import route, so that it shows that the import accepts what the inverses put back, and makes in it an edit, its undo, and its redo, each of which must be accepted, with the stored triples as they were before the edit after the undo and as they were after it after the redo. On `main` every one of its twelve undos was refused:

- `invertRelationships` of the relationship that leaves a junction which an object triggers, `reconnect` of that relationship's connection to another source (its connection in a second view without the new concept is deleted, so the inverse is a compound with a `restore`), and `setConnectionEnds` of the relationship that enters the junction: 400 `InvalidRelationship`.
- `reconnect` of a plain connection between two elements to a note: 400 `InvalidConnection`.
- `setBounds` of a note at a negative place in a group with a width of 0, and `reparentComponents` of it out of the group: 400 `InvalidObject`; `reparentComponents` of a note out of the figure of a junction: 400 `WrongContainer`.
- `setSpecialization` that takes away a profile that is no specialization (`specialization="false"`): 400 `NotApplicable`.
- `setViewpoint` of a view whose viewpoint is not installed: 400 `UnknownViewpoint`.
- `setFormat` that takes an image that the file does not hold off a figure, and `setProfile` that takes it off a specialization, and `deleteProfile` of that specialization (whose inverse already set `restore`): 404 `ObjectNotFound`.

## Changes

- **`apps/app-api/src/models/operations-contract.ts`:** `setConnectionEnds`, `setBounds`, `reparentComponents`, `setSpecialization`, `setViewpoint`, and `setFormat` take `restore`, as `addImage`, `createProfile`, and `setProfile` do; each description says what it skips and what is still asked, and each operation's description says that its inverse sets it. The `restore` of `createProfile` and `setProfile` says that it does not ask whether the model holds the image either.
- **`apps/app-api/src/models/operations.ts`:**
  - `setConnectionEnds` with `restore` asks no relationship rules (the matrix, the junction rules, and a relationship to a relationship at its own end, all of `checkRelationship`) and not the rule of a plain connection (a note, a group, or a view reference at an end). It still asks the versions, that the new ends of a relationship are concepts of the model (`assertConcepts`, one search for all of them, where the rules make five reads and more per relationship), that a relationship is no end of itself, that every connection of a relationship whose ends change is among the connections and shows its ends, that the ends of a connection are components of its view, and the depth of #360. Its inverse always sets `restore`, so the inverses of `invertRelationships`, of `reconnect` (also within the compound that restores the connections it deleted), and of `setConnectionEnds` itself do, and so does the redo.
  - `setBounds` with `restore` skips the check of the bounds (no width or height of 0, no negative place inside a diagram object); `reparentComponents` with `restore` skips it too and takes the figure of a junction as a container (`assertCanHold`); the container is still one that holds diagram objects, in the object's view and not inside it. Their inverses set `restore`.
  - `setSpecialization` with `restore` gives back a profile that is no specialization (`checkProfile`); the profile is still one of the model and of the concept's class, which Archi's model checker asks and the import with it. `setViewpoint` with `restore` takes a viewpoint that is not installed; `setFormat` with `restore` an image that the model does not hold. Their inverses set `restore`.
  - `createProfile` and `setProfile` with `restore` no longer ask whether the model holds the image (`checkImage`), as their descriptions already said of "its image".
- **`apps/app-api/test/rules-model.ts`:** the model has `into-junction` (object → junction, triggering) beside `from-junction` (junction → process), so its junction breaks a relationship rule; the comment that explained one relationship per junction is gone.
- **`apps/app-api/test/operations-undo.property.test.ts`:** runs over that model, says so, and counts that `from-junction` was turned round and its undo accepted at least once in the run.
- **`apps/app-api/test/inverse-restore.test.ts`** (new): the twelve cases above; a case that a new edit is still refused each value that a restore puts back (a `setConnectionEnds` without `restore` to ends that the rules refuse is 400 `InvalidRelationship`); and a case that a restore is still refused what would leave the model unreadable (an end that the model does not have or that is a diagram object, a relationship at its own end, a connection of the relationship left out or not showing its ends, a move into a note, a specialization of another class).
- **`apps/app-api/test/moved-relationship.test.ts`:** its comment names the new relationship; its cases pass unchanged.
- **`apps/app-api/test/view-operations.test.ts`, `apps/app-api/test/viewpoints.test.ts`:** the exact inverses that they expect set `restore`.
- **`scripts/lib/mutants.mjs`:** the mutant `restore-connection-ends-asks-rules`, which makes the restore form of `setConnectionEnds` ask the rules again; killed by the new test and the property test.
- **`packages/app-api-client/openapi/app-api.openapi.json`, `packages/app-api-client/src/generated/types.gen.ts`:** regenerated (`pnpm generate:app-api-client`).
- **`docs/adr/0014-operations-api.md`:** two items under "An inverse puts back what was stored": the inverses that set `restore` since this issue and what each skips, and what a restore still asks, with the outcome for the other inverses.
- **`docs/testing.md`:** the list of what the mutants cover names this one.

The web needs no change: it sends the inverse that the answer carries (`packages/editing/src/command-stack.ts`), and the table of its own versions copies an operation with every key it has (`packages/editing/src/own-versions.ts`), `restore` included. It decides no rule.

## The comparable inverses, checked

Every inverse that is an ordinary operation, by the operation whose inverse it is:

- **Refused the same way, now with `restore`:** `setConnectionEnds` (of `invertRelationships`, `reconnect`, and `setConnectionEnds`: the relationship rules and the rule of a plain connection), `setBounds` (the bounds), `reparentComponents` (the bounds, the figure of a junction), `setSpecialization` (the flag of a specialization), `setViewpoint` (the installed viewpoints), `setFormat` (an image that the model does not hold), and the `restore` of `createProfile` and `setProfile` (the same image), each shown by a case of the new test.
- **`move`:** not refused. Of the places it asks only that both folders lie under the same top-level folder, which the inverse swaps, and that a folder does not move below itself, which a folder that lay there does not. A concept in a folder that would not take its type is refused by Archi's model checker at the import (`WrongFolder`).
- **`setJunctionType` and `setAccessType`:** not refused; they ask no relationship rule, only the class of the concept. The property test changes the type of the junction that breaks a rule.
- **`reorderComponents`:** not refused; the inverse puts the objects back at the places that they left.
- **`setBendpoints`, `setConnectionRouter`, `setDirected`, `setStrength`, `rename`, `setDocumentation`, `setContent`, `setPurpose`, `setLabelExpression`, the property operations (`addProperty`, `removeProperty`, `setProperty`, `moveProperty`, `setProperties`, `setPropertyLists`, `changePropertyKeys`), `setArmSettings`, and `setAppearanceDefaults`:** not refused; they ask the class of the object, which the inverse keeps, the place of a property in the list that the edit left, and the characters of a text, which a stored text has.
- **The inverses that are `restore` or `delete`** (of a delete, a create, a duplicate, a paste, `addComponents`, `generateView`, `addImage`, `createProfile`) ask no rule of a new edit, and `replaceModel` (of the imports) checks the whole next model as the import does.
- **Kept, not this defect:** the depth of #360 holds a restore and a move back deeper to the limit in a model stored before it (ADR-0014, decided there). And the inverses of `setFormat`, `setConnectionRouter`, `setArmSettings`, and `setAppearanceDefaults` set a stored value that the operation does not take back as its default, as before; that loses the value rather than refusing the undo, and is no part of this issue.

## Validation

- `pnpm exec vitest run` in `apps/app-api` of the 62 test files that use the changed operations or the contract: 878 tests pass after the exact inverses of `view-operations` and `viewpoints` were brought up to date; `packages/editing`: 320 tests pass.
- Without the change to `operations.ts`, all twelve undo cases of the new test fail as listed above, and the property test fails on the inverse of `invertRelationships` of `from-junction` (400 `InvalidRelationship`).
- Mutations: `pnpm mutants restore-connection-ends-asks-rules` is killed; without the existence check of a restore's ends, the case of what a restore still asks fails; with `restore` always on in `setConnectionEnds`, `setBounds`, and `reparentComponents`, and the viewpoint never checked, the case of what a new edit is still refused fails.
- `pnpm generate:check`: the client and the OpenAPI document are current.
- `pnpm check`: passes; 367 test files, 5314 tests passed and 2 skipped, and the 24 performance tests.
- Smoke: `pnpm smoke:integration` on a fresh smoke stack with HealthyData at `main` `7befee5`: 166 of 166 steps pass. The GUI flows that undo the changed operations, `connections.spec.ts` (the undo of a reconnect and of an inverted connection), `diagram-editing.spec.ts` (the undo of alignment and default size), and `formatting.spec.ts` (the undo of formats): 28 tests pass. The rest of the GUI suite was not run here.

## Known limitations and follow-up

- A client may send a `restore` form itself, as it may send a `restore` of deleted objects (ADR-0014): it can then set ends, bounds, a specialization, a viewpoint, or an image that a new edit would be refused, though never one that leaves the model unreadable, and only with the editor's role on the model.
- The property test of undo still draws 28 of the operation types and no reconnect of a relationship; that is #387.
