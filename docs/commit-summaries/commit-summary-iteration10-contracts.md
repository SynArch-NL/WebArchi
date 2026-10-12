# Commit summary: iteration 10, the contracts of the editing GUI

## Scope

Workset 2 of iteration 10, on the branch `iteration10`: the four contracts that the refinement found missing for the editing GUI, data-first before any screen uses them.

- **The versions of a selection:** `GET /api/models/:modelId/versions?ids=…`.
- **The values used with a property key:** `GET /api/models/:modelId/property-values?key=…`.
- **The viewpoint of a view as an operation:** `setViewpoint`.
- **A specialization for a new element:** `createElement` takes a `profile`.

## Archi sources

Archi's own code (MIT), whose behaviour the contracts follow:

- `propertysections/UserPropertiesSection` (`getAllUniquePropertyValuesForKeyForModel`, `MAX_ITEMS_COMBO`): the values offered for a key are the values of every property with exactly that key in the model, each once, without values of only white space, sorted with `compareToIgnoreCase`, and at most 20,000.
- `propertysections/ViewpointSection`: the viewpoint of an ArchiMate view, chosen from every viewpoint or none.
- `views/tree/actions/TreeModelViewActionFactory` (`createNewSpecializationAction`): an element created from a specialization in the New menu is named after the profile and gets it.

Nothing is ported; the behaviour is rebuilt.

## Main changes

**`apps/app-api/src/models/read-contract.ts`, `reader.ts`, `routes/read-models.ts`:**

- `GET .../versions?ids=a&ids=b`:
  - answers the version of each folder, concept, and view in the order of the request, and the IDs that name none of them as `missing`, such as an object deleted since the tree was read;
  - the version is the one of the object's read model and of the operations (ADR-0014): the object's own triples and those of its properties and features;
  - two HealthyData calls, plus pages: the objects by ID, and what they own, in one search each;
  - at most 100 IDs, as a repeated parameter, so that the URL stays below the limits of proxies.
- `GET .../property-values?key=`:
  - the values as Archi offers them, by one search of the properties with the key (one call, plus pages);
  - an empty key, which the mapping does not store, finds the properties without one.

**`apps/app-api/src/models/operations-contract.ts`, `operations.ts`:**

- **`setViewpoint`:**
  - on an ArchiMate view only (`400` `NotApplicable` for a sketch or canvas);
  - the viewpoint is one installed in OneDB, as the relationship rules are (ADR-0006); otherwise `400` `UnknownViewpoint`;
  - none is stored as absent; the inverse sets the earlier viewpoint back.
- **`createElement` with `profile`:**
  - the profile specializes exactly the class (`400` `NotApplicable`), or it is missing (`404` `ObjectNotFound`), as `setSpecialization` checks it;
  - without a name of its own, the element is named after the profile;
  - the check comes after those of the model and the folder, so their errors keep their order.
- The editor takes the installed viewpoints from the metamodel (`viewpoints` beside `rules`); `OWNED_CLASSES` moved to `mapping.ts`, which the reader now shares.

**`packages/app-api-client`:** the contract regenerated; `PropertyValuesResponse`, `VersionsResponse`, and `ObjectVersion` exported.

**Tests:**

- `reader.test.ts`: the values of a key as Archi lists them, also for an empty key and a key in another case.
- `read-routes.test.ts`:
  - the versions of a concept, a view, and a folder equal those of their read models, with a missing ID, a repeated ID answered once, and one ID as a list of one, in 2 calls plus the check;
  - no IDs, or 101, answer `400` without a call;
  - the values of a key in the calls of the property keys, and `404` `ModelNotFound` for both routes.
- `viewpoints.test.ts` (new): set and undo, none stored as absent, no change for the same viewpoint, the refusals (`UnknownViewpoint`, `NotApplicable`, `ObjectNotFound`, `ConflictingChange`), and the export.
- `specializations.test.ts`: an element of a specialization, named after it or by its own name, undone by its inverse; a missing profile and one of another class.
- `round-trip.test.ts`: `setViewpoint` and a `createElement` with a profile, so that every type of the contract is applied again.
- `health.test.ts`: the paths of the OpenAPI document.

**Smoke:**

- `read-smoke.mjs`, on the demo model and the kitchen sink: the values of every property key against the file, and the versions of every folder, concept, and view, in reads of 100, against those that their read models answered, within the bound of 2 calls.
- `operations-smoke.mjs`, on imported models:
  - the specialization step also creates an element of the profile, checks its name and specialization, refuses a profile of another class, and undoes the create;
  - a viewpoint is set and undone, and one that OneDB does not hold is refused;
  - the versions of an actor, a folder, and a view equal their read models', and the values of a key are listed as Archi lists them.

**Docs:** ADR-0011 has the two routes in its route table; `docs/testing.md` describes the new smoke steps; `docs/todo.md` has workset 2 done.

## Validation

- **Generation, typecheck, lint, formatting, and architecture (depcruise):** passed.
- **Unit tests:** 1175 tests in 97 files passed. The default run reported one worker of `apps/web/test/markdown.test.ts` that did not start in time under the load of the full run, as seen before in iteration 9; that file passed on its own (3 tests).
- **Performance tests:** 6 of 6 within their budgets.
- **Integration smoke:** 73/73 steps on a smoke stack rebuilt from clean (`stack:test:down`, `stack:test:up`). The versions of the 124 objects of the kitchen sink took at most 4 calls per read of 100, the check included.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept; the preview answers both new routes.
- **HealthyData:** `main` `a323979` (`pnpm healthydata:check` in the stack scripts).

## Known limitations and follow-up

- The versions route answers objects with an Archi ID that an operation names (folders, concepts, views); the model's version stays with its details.
- The GUI uses these contracts from workset 3 on.
