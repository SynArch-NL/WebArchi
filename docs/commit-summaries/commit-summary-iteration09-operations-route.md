# Commit summary: iteration 9, the operations route

## Scope

Workset 4 of iteration 9 (the model edits API), on the branch `iteration09`.

- **The operations route** `POST /api/models/:modelId/operations` (ADR-0014), with a dry run.
- **Versions:** every read model that carries an object's details answers its version.
- **The last change** of the model, replaced by every edit.
- **The first operations:** renaming and documenting concepts, folders, and views; renaming the model and changing its purpose.
- **Each operation** answers its inverse, and gets 409 for an outdated version.

## Archi sources

Archi's own code, MIT; only behaviour, no code, is taken over.

- **`views/tree/commands/RenameCommandHandler`:** what can be renamed: concepts, views, user folders, and the model, never a top-level folder. Empty names are allowed.
- **`model/commands/EObjectFeatureCommand`:** an unchanged value is no change. The operation writes nothing, and the last change stays.
- **`propertysections/AbstractECorePropertySection`** (name and documentation) and **`ArchimateModelSection`** (purpose).
- **Deviation:** Archi's text fields strip line breaks from a name and characters that XML 1.0 cannot hold.
  - The route keeps line breaks, which Archi's model allows, and leaves the stripping of input to the editing GUI of iteration 10.
  - It refuses characters that XML 1.0 cannot hold with 400 `InvalidText`, so that every model stays exportable.

## Main changes

**The vocabulary** (generated, `scripts/lib/rdf-mapping.mjs`, `modelling-turtle.mjs`, `rdf-mapping-typescript.mjs`):

- `mdl:lastChangedBy` (an IRI), `mdl:lastChangedAt` (`xsd:dateTime`), and `mdl:lastOperation` (a string), on the model;
- the shape of `mdl:Model` allows at most one of each;
- `RDF_TERMS` in `core` names them.

The semantic installation installs the new assets on the next start of a stack.

**Versions:**

- **`apps/app-api/src/models/versions.ts`:**
  - `objectVersion` hashes the triples of the mapping of an object's own resource and of what it owns (`isOwnedBy`, new in `model-rdf`: properties, features, bendpoints, and the metadata of the model with its entries);
  - `storedVersion` does the same from stored triples.
  - The hash is over the content, not over HealthyData's IDs. ADR-0014 now says so, and why: an operation knows the new version from what it wrote, and an undo gives the earlier version back.
- **`read-contract.ts` and `reader.ts`:**
  - `version` in `ModelDetails`, `FolderResponse`, `ConceptDetails`, and `ViewContent`;
  - `lastChange` in `ModelDetails`;
  - the read models compute them from the triples they already read, without another call.

**The operations:**

- **`operations-contract.ts`:**
  - the target: the model, or a folder, concept, or view by its Archi ID;
  - the operations `rename`, `setDocumentation`, and `setPurpose`;
  - `OperationRequest` with `dryRun`, and `OperationResult` with `changed`, `valid`, the violations, the versions, the inverse, and the last change;
  - `OperationErrorResponse` with the conflicts and violations.
- **`operations.ts`, the editor:**
  - It reads the target, what it owns, and the model resource, in parallel, and checks the kind and the version.
  - It changes the object, and writes it with `objectsToTriples`.
  - `tripleChange` gives the deletes and inserts, with the replaced last change in the same transaction.
  - A collision with another write builds the change again (ADR-0014).
  - Error codes: `ModelNotFound`, `ObjectNotFound`, `FixedFolder`, `InvalidText`, `ConflictingChange`, and those of the model store.
- **`routes/operations.ts`:** the route, and the status per code.
- **`model-store.ts`:** a change may answer that nothing is left to write.
- **`contract.ts`, `read-contract.ts`:** `Violation` and `ArchiId` are exported for the operations.

**Generated and recorded:**

- the client of the app-api (`packages/app-api-client`);
- the web fixtures, recorded again from the smoke stack. Only the versions were added.

## Tests

**`apps/app-api/test/operations.test.ts` (new)**, through Fastify, over HealthyData in memory with Archisurance:

- a rename: the new version, the inverse, and the last change;
- the inverse undoes it and gives the earlier version back;
- the second of two edits of one concept gets 409 with its conflict, and nothing is written;
- two clients edit different concepts;
- a dry run writes nothing;
- an unchanged value writes nothing;
- a user folder is renamed, a top-level folder is not;
- documentation of a view and a folder; the model's name and purpose;
- `InvalidText`;
- 404 for a model, an object, and an object of another kind;
- an unknown operation answers 400;
- `WritesDisabled` without a token;
- `ValidationFailed` with the violations;
- a collision is built again;
- the export after an edit.

**Other tests:**

- **`reader.test.ts`:** the version of every concept equals the hash of its own triples and its properties' in the stored model. The test got a time limit of 20 seconds, since it reads all 296 concepts.
- **`health.test.ts`:** the OpenAPI paths include the operations.
- **`models.test.ts`:** the model details carry a version.
- **`unused-editor.ts`:** an editor for app tests that make no edits.

**Test robustness:**

- **`apps/web/test/render.tsx`:** Testing Library waits up to 5 seconds instead of 1 for `waitFor` and `findBy`.
  - Under the load of the full check, the first render of the workbench took longer than a second now and then, and a test failed each time in another place.
  - With this workset, that happened three times: in `search.test.tsx` and `properties.test.tsx`.
  - A wait that succeeds ends as soon as it does, so only a failing test takes longer.
- **`operations.test.ts`:** 20 seconds per test, since each builds an app over Archisurance.
- **`packages/app-api-client/test/client.test.ts`:** its folder answer has a version.

**`tests/integration/operations-smoke.mjs` (new)**, in the smoke suite after the read smoke, on the imported Archisurance:

- a rename, 409, a dry run, and the undo;
- a top-level folder and an unknown object;
- the export after an edit.

The audit of the dataset after it covers the edits.

## Validation

- **`pnpm check`:** passed with 1064 tests and the 6 performance budgets.
  - Of the earlier runs, one failed the budgets of the large model (an import of 11.7 s against 5 s, and a read back of 3.3 s against 3 s), and another the read back alone.
  - Timed on their own, the mapping takes 0.7 to 0.8 seconds (budget 2) and the read back 1.5 to 1.9 seconds (budget 3).
  - This workset changes neither path. The failures came with the load of the machine.
- **Integration smoke:** 51/51 steps, on a smoke stack rebuilt from clean.
  - Real HealthyData validated the new shapes and the edits.
  - The first rename took 786 ms, of which the operation reads its object, runs the dry run, and commits.
  - The mutation budget of 1 second is measured in workset 14.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept. Until workset 5, an update still restores the demo model.
- **HealthyData:** `main` `a323979`.

## Known limitations and follow-up

- **A read that changed while it ran:** ADR-0014 and ADR-0011 decide a check of a multi-call read against the model's last change. It follows in workset 14, with the concurrency scenarios.
- **The nodes of a folder listing have no version,** because the listing does not read their properties. The client takes the version from the object's details.
