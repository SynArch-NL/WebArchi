# Commit summary: iteration 15, property keys in the app-api

## Scope

Workset 5 of iteration 15 (specializations, the Properties Manager, and images), on the branch `iteration15`. The app-api reads and changes the keys of a model's user properties as Archi's Properties Manager does:

- the keys of the user properties with their usage, for the manager's table;
- `changePropertyKeys`: renames and deletes of keys across the model, as one edit;
- its inverse `setPropertyLists`, which sets the earlier lists of properties of several objects back, each at the version it expects.

## Archi sources

Archi's own code, MIT; only behaviour is taken over, with the rules of `core` (workset 2).

- **`propertysections/UserPropertiesManagerDialog`** (`com.archimatetool.editor`): the keys and their usage (`getAllUniquePropertyKeysForModel`, every `IProperty` of the model by its exact key), their order (`compareToIgnoreCase`), and `okPressed` with `checkRenames` and `checkDeletions` (`RenamePropertyKeyCommand`, `DeletePropertyKeyCommand`): each property decided by the key it had, renames before deletes, no validation, so a rename onto an existing key merges them.

## Main changes

- **The contract:**
  - `PropertyKeyUsageResponse` and `GET /api/models/:modelId/property-key-usage`: every key of the user properties once, with its count, sorted without case and then exactly; the empty key, which is not stored, counts the properties without one;
  - `ChangePropertyKeysOperation` (`renames` with `key` and `newKey`, and `deletes`) and `SetPropertyListsOperation` (`lists` of a target, its properties, and the version it expects).
- **`apps/app-api/src/models/operations.ts`:**
  - `buildChangePropertyKeys`: refuses a key renamed or deleted twice (400 `NotApplicable`) and a new key that XML cannot hold (400 `InvalidText`); finds the properties with the keys in one search per chunk of keys (all of the model's properties when the empty key is among them), leaves out the model's metadata entries, and writes the changed list of each owner with `withChangedKeys` of `core`; answers the new versions of the owners, and nothing changes when no property has the keys;
  - `buildSetPropertyLists`: checks every version first and answers 409 `ConflictingChange` with every object that changed, and refuses an object without properties of its own, such as a diagram object that shows a concept (400 `NotApplicable`);
  - `propertyOwners` and `propertyListChange`, which read the objects with their properties in a few searches (their own triples by their Archi IDs, and what they own by their IRIs) and write a list as the partial mapping writes properties.
- **`apps/app-api/src/models/reader.ts`:** the read of the keys with their usage.
- **The generated client:** regenerated.

## Deviations from Archi

- **The model's metadata entries are no user properties:** Archi counts them in its manager too, and fails when one of them is deleted, as its container holds no user properties.
- **A property without a key** counts under the empty key: WebArchi stores an empty key as no key, so it does not tell an empty key from a missing one, which Archi leaves out of its manager.
- **The change expects no versions,** as Archi's manager changes what has the keys when OK is pressed; its inverse expects the versions it produced, so an undo after someone else's change of one of those objects conflicts.

## Tests

- **`apps/app-api/test/property-key-operations.test.ts` (new):** the keys with their usage, the empty key, keys that differ in case, the metadata left out, and 404 for a model that is not stored; a rename across the model, its owners and versions, the metadata kept, and the inverse back to the earlier versions; deletes, the empty key renamed, two keys swapped, a merge, and a delete undone; no change for keys that no property has, a key changed twice, and a new key that XML cannot hold; an undo that meets a rename of one of the objects; a diagram object that takes its properties from its concept.
- **`round-trip.test.ts`:** the two operations among the operations of every type. **`health.test.ts`:** the new route.
- **`tests/integration/read-smoke.mjs`:** the keys with their usage of the demo model and the kitchen sink, against `propertyKeyUsage` of their files.
- **`tests/integration/operations-smoke.mjs`:** properties added to two actors and a role, their keys renamed and deleted as one edit, set back by the inverse, and taken away again.
- **`tests/integration/measure-mutations.mjs`:** the rename of a key of forty properties, and of the busiest key (in the large model `Key 0`), each with its inverse.

## Validation

- **`pnpm check`:** passed in full: the generators, typecheck, lint, format, dependency rules, `pnpm test` (1926 tests in 159 files), and `pnpm test:performance` (6 tests). A first run stopped on a finding of lint, and a run before it on a failure of Windows to start a process (0xC0000142) while the machine was short of memory.
- **Smoke tests:** `pnpm smoke:integration` passed 89 of 89 steps on a smoke stack rebuilt with this workset, among them the keys with their usage of the demo model (none, in 4 calls) and of the kitchen sink (6 keys in 3 calls; the search's list of keys has 7, as it counts the metadata entry as Archi's search does), and the new operations step: the compound of three new properties 233 ms, `changePropertyKeys` 282 ms, its inverse `setPropertyLists` 223 ms. A first run failed in the new step itself, which added two properties to one object in one compound with versions read before it; the step now gives each object one.
- **Mutation budget:** the operations of the smoke step are within it; the change of the key of the large model's busiest key is measured in workset 9.
- **Preview:** rolled out with `pnpm stack:preview:update`, its data and install profile `demo` kept.
- **HealthyData:** `main` `a7c0f3a`, which the smoke stack confirmed as `origin/main`.

## Known limitations and follow-up

- **Next:** workset 6, images in the GUI.
