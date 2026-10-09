# Commit summary: iteration 4, the storage layer of the app-api

## Scope

Workset 5 of iteration 4: the app-api writes one model to HealthyData in one atomic request and reads it back.

- Before writing, it checks the capacity and the request size.
- The WebArchi stacks raise HealthyData's request body limit, so that one model fits in one request.
- The store is tested against a fake HealthyData and, by hand, against HealthyData `main` on the smoke stack.
- The import route that uses the store follows in workset 6.

That last check found a limit of HealthyData that blocks images and long texts. It waits for the user's decision.

## Main changes

- **HealthyData client** (`apps/app-api/src/healthydata/client.ts`, still generic):
  - `capabilities` reads the profile, the triple limit, and the mutation time limit.
  - `insertAll` writes `POST /triples/batch` in `all-or-nothing` mode with `includeItems: false`. It refuses, without sending it, a request body above a given limit, and takes a timeout of its own for the write and its validation.
  - `triplesOfSubject` and `subjectGraphsWith` read any predicate and object pattern, without RDF metadata; `subjectGraphsOfType` now uses `subjectGraphsWith`.
  - `HealthyDataError` carries HealthyData's message (`detail`) and the SHACL violations of a refused write.
- **Model store** (`apps/app-api/src/models/model-store.ts`):
  - `write` checks that the model alone fits within the triple limit and writes it all or nothing.
  - `read` takes the triples of the model resource and of every resource with `mdl:model` set to it.
  - It translates raw values back into exact triples through the object kind of each predicate. Predicates outside the mapping are left out, unless the caller says how to read them, as workset 6 will do for provenance.
  - `ModelStoreError` gives the reason codes `ModelAboveCapacity`, `RequestTooLarge`, `DatasetFull`, `ValidationFailed` (with the violations), `ValidationTimeout`, and `StorageUnavailable`.
  - HealthyData's error payload drops the `code` of a 503, so the triple limit and the time limit are recognised by their message.
- **`packages/model-rdf`**: `objectKindOf` and `storedObject` give the kind of object of each predicate of the mapping (an IRI, or a literal of one datatype) and rebuild an object from a raw value. The generator guarantees one kind per predicate; the module checks it on loading.
- **Configuration and stacks:**
  - The app-api reads `HEALTHYDATA_WRITE_TIMEOUT_MS` (default 120 s, at most 600 s) and `HEALTHYDATA_BODY_LIMIT_BYTES` (default 8 MiB, at most 64 MiB).
  - The preview and smoke stacks set HealthyData's `HTTP_BODY_LIMIT_BYTES` and the app-api's limit to 64 MiB.
  - The app-api depends on `@webarchi/model-rdf`, and its Dockerfile copies the package. `@webarchi/archimate-io` is a devDependency for the tests.
- **Tests:**
  - Client tests: the batch request, the body limit, the violations of a refused write, the capabilities, and the two new reads.
  - Model-store tests: Archisurance and the kitchen sink are written and read back through a fake HealthyData as the same model with the same images; extra predicates; datatype tokens; and every HealthyData failure mapped to its reason code.
  - `packages/model-rdf/test/object-kinds.test.ts`: every object of every reference model is rebuilt from its raw value.
  - The fake HealthyData now stores writes and answers the new reads.
  - Config tests cover the two new settings.
- **Documentation:**
  - ADR-0007: the write route and why it was chosen, the checks before writing, reading without metadata, the measurements, and the value size limit.
  - Development agreements §3: the import route and the value size limit.
  - `docs/todo.md`: workset 5 is done, the HealthyData decision waits for the user, and the next step is workset 6.

## Findings on HealthyData `main` `e4bbfa1`

These were measured on the smoke stack, by hand with a scratch script; the probe data was removed with a clean rebuild.

- **Archisurance**, 7,082 triples: written in 1.9 s and read back in 0.13–0.22 s, canonically equal (`compareModels`). The dataset audit stays valid (0.5–0.7 s).
- **An empty string** is stored and returned unchanged. Text that looks like an IRI stays a literal: HealthyData stores a term annotation for it.
- **Without RDF metadata**, HealthyData returns IRIs and text from the same table (`dtString`). The kind of object therefore comes from the mapping.
- **Value size limit:**
  - Every OneDB value table has a `UNIQUE ("value")` constraint, and PostgreSQL limits a btree index entry to 2,704 bytes.
  - Random text of 2,000 bytes and binary data of 2,600 bytes are stored; 2,700 and 3,000 bytes fail with HTTP 500 (`index row size … exceeds btree version 4 maximum 2704`). Prose compresses, so 10,000 characters pass, but 100,000 fail.
  - This blocks the kitchen sink (an image of 21,302 bytes) and `model_zipped` (images of 26,511 and 6,546 bytes). The text of all reference models is short; the longest is 138 bytes.
  - The proposed generic fix in HealthyData waits for the user's approval (`docs/todo.md`).
- **Error codes:** HealthyData's exception filter passes on `errors` and `appliedShapeIds`, but not the `code` of a 503.

## Validation

- `pnpm check`: exit 0, with all unit tests and the performance tests.
- **Smoke stack**, rebuilt clean at HealthyData `main` `e4bbfa1` with the new body limit:
  - `pnpm smoke:integration` passes all 11 steps.
  - The app-api image builds with `model-rdf`.
  - HealthyData and the app-api report 67108864 as their body limit.
- **Preview:** `pnpm stack:preview:update` with the new body limit; the preview data is kept.
- No smoke test covers the store yet. The import route of workset 6 makes it reachable, and workset 8 adds the smoke test of import and export.

## Limitations and follow-up

- The capacity check before writing knows only the model, because HealthyData does not count the stored triples. A dataset filled by other models is reported by HealthyData's refusal, after the attempt. Workset 10 measures what such an attempt costs.
- Models with images or text above about 2.7 KB cannot be stored until HealthyData changes.
